"""Screening one application against its job's current criteria version.

The material read is what the candidate gave this employer: the résumé sent with the application (or the one on
their record from before résumés were kept per application), the experience they wrote in the application, and
any extra material they submitted that the team accepted (rule 14). For an application made by describing their
experience, also what they said (the frozen submission), read with its structure. A résumé in their private
library is never read, nor a draft, nor a recording. The deterministic evidence engine assesses each criterion (rules 1 to 8, 10); an optional AI pass may
point to passages for criteria the rules couldn't match, and each of its claims is checked against the source
text: a passage that isn't there is dropped and counted as unsupported, and one that is shows only as a
suggestion for a person to check (rule 13). The run records the criteria version, the parser and model
versions and the sources it read (rule 15).
"""

import uuid
from dataclasses import asdict

from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import Workspace
from app.core.enums import ResumePurpose
from app.core.errors import ConflictError, NotFoundError
from app.models import (
    Application,
    ApplicationSubmission,
    CandidateResume,
    EvidenceSubmission,
    Job,
    ScreeningCriteriaVersion,
    ScreeningRun,
)
from app.models.base import utcnow
from app.services import audit
from app.services.ai import structured
from app.services.ai.client import AIProvider
from app.services.ai.untrusted import fence
from app.services.evidence import conflicts, matcher, resume, support, timeline, verify
from app.services.evidence.criteria import Criterion
from app.services.evidence.matcher import Assessment, Evidence
from app.services.screening.criteria import criteria_of, current, settings_of

PARSER_VERSION = "hirvello-evidence-1.0"
NO_CRITERIA = "Approve this job's screening criteria first, so every applicant is screened against the same ones."


async def own_application(session: AsyncSession, application_id: uuid.UUID) -> Application:
    application = await session.get(Application, application_id)
    if application is None:
        raise NotFoundError("Application not found.", code="application_not_found")
    return application


async def resume_for(session: AsyncSession, application: Application) -> CandidateResume | None:
    """The résumé this employer received: sent with the application, else one kept on the person for applications
    (never a library résumé). The session is scoped, so another employer's copy isn't there either."""
    return await session.scalar(
        select(CandidateResume)
        .where(
            CandidateResume.candidate_id == application.candidate_id,
            or_(
                CandidateResume.application_id == application.id,
                (CandidateResume.application_id.is_(None)) & (CandidateResume.purpose == ResumePurpose.APPLICATION),
            ),
        )
        .order_by((CandidateResume.application_id == application.id).desc(), CandidateResume.created_at.desc())
        .limit(1)
    )


async def submission_for(session: AsyncSession, application: Application) -> ApplicationSubmission | None:
    """What the candidate submitted when they applied by describing their experience: the latest frozen version."""
    return await session.scalar(
        select(ApplicationSubmission)
        .where(ApplicationSubmission.application_id == application.id)
        .order_by(ApplicationSubmission.version.desc())
        .limit(1)
    )


class _Claim(BaseModel):
    criterion_id: str
    quote: str


class _Claims(BaseModel):
    claims: list[_Claim]


SYSTEM = structured.system_prompt(
    "You help a recruiter find where a candidate's own material mentions job-related criteria.",
    "- Quote passages exactly as they appear in the material. Never paraphrase, summarise or infer.",
    "- Return only passages that plainly relate to a criterion. If none do, return an empty list.",
    "- Never judge, score, rank or describe the candidate.",
)


async def _ai_suggestions(
    session: AsyncSession,
    provider: AIProvider,
    workspace: Workspace,
    assessments: list[Assessment],
    sources: dict[str, str],
) -> tuple[dict[str, list[str]], int, str]:
    """Passages the AI points to for criteria the rules found nothing for, kept only if they're really in the
    source. Returns (criterion id -> passages, unsupported claims, model)."""
    open_items = [
        item
        for item in assessments
        if item.status == "not_evidenced" and item.criterion.category in ("other", "experience")
    ]
    if not open_items or not provider.supports_structured:
        return {}, 0, "rules"
    criteria = {item.criterion.id: item.criterion for item in open_items}
    material = "\n\n".join(fence(name, text, 9000) for name, text in sources.items())
    prompt = (
        f"{material}\n\nCriteria:\n"
        + "\n".join(f"- {item.criterion.id}: {item.criterion.label}" for item in open_items)
        + '\n\nReturn a JSON object: {"claims": [{"criterion_id": one of the ids above, "quote": an exact passage}]}.'
    )
    found: dict[str, list[str]] = {}
    unsupported = 0

    def check(answer: _Claims) -> _Claims:
        nonlocal unsupported
        kept, dropped = verify.verify(
            [verify.Claim(claim.criterion_id, claim.quote, related=True) for claim in answer.claims],
            {key: Criterion(**{**value.__dict__, "terms": ()}) for key, value in criteria.items()},
            sources,
        )
        unsupported = len(dropped)
        found.clear()
        for item in kept:
            found.setdefault(item.claim.criterion_id, []).append(item.claim.quote)
        return answer

    result = await structured.generate(
        provider,
        feature="screening.suggestions",
        system=SYSTEM,
        prompt=prompt,
        schema=_Claims,
        fallback=lambda: _Claims(claims=[]),
        check=check,
        user_id=workspace.user.id,
        session=session,
    )
    if result.source != "ai":
        return {}, unsupported, "rules"
    return found, unsupported, result.model


def _with_suggestions(assessment: Assessment, passages: list[str]) -> Assessment:
    evidence = [
        Evidence(
            quote=passage,
            start=0,
            end=0,
            source="resume",
            section="suggested",
            context="summary",
            term=assessment.criterion.label,
            match="related",
            note="Suggested by AI and found word for word in the candidate's material. A person should judge whether it shows this.",
        )
        for passage in passages[:3]
    ]
    return Assessment(
        assessment.criterion,
        "related",
        evidence,
        "The rules found no direct match. AI pointed to these passages; check whether they show it.",
    )


async def run(
    session: AsyncSession, workspace: Workspace | None, application_id: uuid.UUID, provider: AIProvider | None
) -> ScreeningRun:
    """Read one application against the job's current criteria. Asked by a recruiter (`workspace`), it may also ask
    a model to point to passages (`provider`), on their account. Asked by nobody (the application was just
    submitted, screen_submission below), it is the rules alone: no model, nobody's credits, recorded as the
    system's."""
    application = await own_application(session, application_id)
    version: ScreeningCriteriaVersion | None = await current(session, application.job_id)
    if version is None:
        raise ConflictError(NO_CRITERIA, code="criteria_not_approved")
    settings = settings_of(version)
    row = await resume_for(session, application)
    text = row.text if row and row.text else ""
    accepted = list(
        await session.scalars(
            select(EvidenceSubmission)
            .where(EvidenceSubmission.application_id == application.id, EvidenceSubmission.status == "accepted")
            .order_by(EvidenceSubmission.created_at)
        )
    )
    submissions: list[tuple[str, str]] = [(support.ACCEPTED_LABEL, item.content) for item in accepted]
    if application.experience_note:
        submissions.append(("The candidate's application answer", application.experience_note))
    submitted = await submission_for(session, application)
    snapshot = submitted.snapshot if submitted is not None and submitted.redacted_at is None else None
    said = ((snapshot or {}).get("source") or {}).get("text") or ""

    parsed = resume.parse(text, utcnow().date())
    built = timeline.build(parsed)
    found_conflicts = conflicts.find(parsed, built)
    rules = matcher.Settings(
        equivalents=settings.equivalents, projects=settings.projects, listed_counts=settings.listed_counts
    )
    total_years = round(built.months / 12, 1)
    assessments = [
        matcher.assess(parsed, criterion, settings=rules, submissions=submissions, total_work_years=total_years)
        for criterion in criteria_of(version)
    ]
    # An application made by describing experience is read with its structure (support.py), not as loose text,
    # and each criterion's status follows what it supports: one reading, whoever looks at it.
    assessments = [
        support.align(item, support.from_submission(item.criterion, snapshot), listed_counts=rules.listed_counts)
        for item in assessments
    ]
    if snapshot is not None:
        assessments = [support.unfound(item, resume=bool(text)) for item in assessments]
    sources = {"resume": text} if text else {}
    for index, content in enumerate([content for _, content in submissions] + ([said] if said else [])):
        sources[f"submission {index + 1}"] = content
    suggestions, unsupported, model = (
        await _ai_suggestions(session, provider, workspace, assessments, sources)
        if sources and workspace is not None and provider is not None
        else ({}, 0, "rules")
    )
    assessments = [
        _with_suggestions(item, suggestions[item.criterion.id]) if item.criterion.id in suggestions else item
        for item in assessments
    ]

    run_row = ScreeningRun(
        id=uuid.uuid4(),
        application_id=application.id,
        criteria_version_id=version.id,
        parser_version=PARSER_VERSION,
        model=model,
        results=[
            {**item.to_dict(), "label": item.criterion.label, "importance": item.criterion.importance}
            for item in assessments
        ],
        timeline={
            "months": built.months,
            "label": built.years_label if built.months else None,
            "uncertain": built.uncertain,
            "overlaps": [asdict(overlap) for overlap in built.overlaps],
            "undated": list(built.undated),
            "gaps_considered": False,
        },
        conflicts=[asdict(conflict) for conflict in found_conflicts],
        sources=(
            ([{"kind": "resume", "id": str(row.id), "file_name": row.file_name}] if row else [])
            + [{"kind": "accepted_submission", "id": str(item.id)} for item in accepted]
            + ([{"kind": "application_answer"}] if application.experience_note else [])
            + (
                [{"kind": "application_submission", "id": str(submitted.id), "version": submitted.version}]
                if submitted is not None and snapshot is not None
                else []
            )
        ),
        unsupported_claims=unsupported,
        created_by=workspace.user.id if workspace else None,
        created_at=utcnow(),
    )
    session.add(run_row)
    await session.flush()
    # What each criterion's support is and exactly where it comes from, kept beside the run (migration 032).
    session.add_all(
        support.rows(
            application_id=application.id,
            run_id=run_row.id,
            version_id=version.id,
            assessments=assessments,
            snapshot=snapshot,
            resume_text=text,
            resume_id=row.id if row else None,
        )
    )
    job = await session.get(Job, application.job_id)
    await audit.record(
        session,
        "screening.run",
        actor=workspace.user if workspace else None,
        actor_role=None if workspace else "system",
        entity_type="screening_run",
        entity_id=run_row.id,
        company_id=workspace.company.id if workspace else (job.company_id if job else None),
        job_id=application.job_id,
        application_id=application.id,
        details={
            "criteria_version": version.version,
            "parser_version": PARSER_VERSION,
            "model": model,
            "unsupported_claims": unsupported,
            "sources": len(run_row.sources),
            "statuses": {item.criterion.id: item.status for item in assessments},
        },
    )
    await session.commit()
    return run_row


async def screen_submission(session: AsyncSession, application_id: uuid.UUID) -> ScreeningRun | None:
    """Right after a candidate submits by describing their experience: read it against the job's approved criteria
    with the rules alone, so the hiring team opens evidence, not an empty page. It decides nothing and moves
    nothing. None when the job has no approved criteria (then a recruiter runs it once they have)."""
    application = await session.get(Application, application_id)
    if application is None or await current(session, application.job_id) is None:
        return None
    return await run(session, None, application_id, None)


async def run_job(session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, provider: AIProvider) -> int:
    """Screen every application to the job that isn't archived. Returns how many."""
    ids = list(
        await session.scalars(
            select(Application.id).where(Application.job_id == job_id, Application.archived_at.is_(None))
        )
    )
    for application_id in ids:
        await run(session, workspace, application_id, provider)
    return len(ids)
