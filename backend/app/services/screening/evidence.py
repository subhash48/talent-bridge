"""Evidence-first review of an application: each of the job's criteria with what kind of support the applicant's
material gives it and the exact excerpts, the work examples they described (who did what, what came of it, what
isn't stated), and where their recording stands. A recruiter can make a shortlist from this without opening a
recording, and can't open one from here at all: that is services/intake/access.py.

Nothing is scored or ordered by merit. In blind review, names, contact details, links and addresses are withheld
from every excerpt by the server, exactly as they are from the résumé (services/screening/redaction.py).

"Independently verified" is a person's record (EvidenceVerification): the reviewer says how they verified the
criterion, apart from the applicant's own account, and their name stays on it. Revoking it takes the level back to
what the material supports.
"""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.dependencies import Workspace
from app.core.errors import BadRequestError, ConflictError, NotFoundError, UnprocessableError
from app.models import (
    Application,
    ApplicationEvidence,
    ApplicationSubmission,
    EvidenceVerification,
    Job,
    ScreeningCriteriaVersion,
    ScreeningRun,
    User,
)
from app.models.base import utcnow
from app.schemas.evidence import (
    CompareApplicant,
    CompareCell,
    CompareCriterion,
    CompareOut,
    CriterionEvidence,
    EvidenceDetail,
    EvidenceRow,
    FieldView,
    FollowUp,
    GuidedOut,
    RecordingAccess,
    SourceView,
    StatementView,
    VerificationIn,
    VerificationOut,
)
from app.services import audit
from app.services.evidence import support
from app.services.intake import access, clarify, drafts, statements, text
from app.services.screening import redaction
from app.services.screening.criteria import criteria_of, current, own_job
from app.services.screening.queue import identity_names
from app.services.screening.runner import NO_CRITERIA, resume_for

SOURCE_LABELS = {
    "transcript": "From the transcript of their recording",
    "typed_answer": "From their written answer",
    "clarification": "From their reply to a follow-up question",
    "candidate_entry": "Typed in by the applicant",
    "resume": "From their résumé",
    "accepted_material": "From material they sent that the team accepted",
    "application_answer": "From their application",
}
FIELD_SOURCES = {
    "answer": "Read from their answer",
    "clarification": "From their reply to a follow-up question",
    "candidate": "Typed in by the applicant",
    "profile": "From their career profile",
}
OWNERSHIP_LABELS = {
    "individual": "They say what they did themselves",
    "team": "Described as a team's work; their own part isn't stated",
    "unknown": "Who did the work isn't stated",
}
MAX_COMPARED = 4


def _clean(value: str | None, names: tuple[str, ...] | None) -> str | None:
    return redaction.redact(value, names) if names and value else value


def _row(found: support.Found | ApplicationEvidence, names: tuple[str, ...] | None) -> EvidenceRow:
    level = found.level if isinstance(found, support.Found) else found.support_level
    action = found.individual_action
    if action:
        ownership = "individual"
    elif found.context or found.outcome or found.metric or found.tools:
        # An example with its details read out: the applicant's own part is the detail that says so, and nothing
        # else. Without it, the example credits a group or no one (and a follow-up question asked which).
        ownership = "team" if text.team_language(f"{found.statement or ''} {found.outcome or ''}") else "unknown"
    else:
        # A passage as it stands (a written answer nobody read the details out of, a résumé line).
        ownership = text.whose(found.excerpt or found.statement or "")
    return EvidenceRow(
        support_level=level,  # type: ignore[arg-type]
        statement=_clean(found.statement, names),
        context=_clean(found.context, names),
        individual_action=_clean(action, names),
        tools=list(found.tools or []),
        outcome=_clean(found.outcome, names),
        metric=_clean(found.metric, names),
        ownership=ownership,  # type: ignore[arg-type]
        source_type=found.source_type or "",
        source_label=SOURCE_LABELS.get(found.source_type or "", "From their material"),
        excerpt=_clean(found.excerpt, names) or "",
        span_start=found.span_start,
        span_end=found.span_end,
        document_location=_clean(found.document_location, names),
        t_start_ms=found.t_start_ms,
        t_end_ms=found.t_end_ms,
        candidate_corrected=bool(found.candidate_corrected),
        unresolved_gaps=[statements.GAP_LABELS.get(gap, gap) for gap in found.unresolved_gaps or []],
        mapped_by=found.mapped_by,  # type: ignore[arg-type]
        match=found.match,
    )


def _statement(statement: dict[str, Any], snapshot: dict[str, Any], names: tuple[str, ...] | None) -> StatementView:
    quote = statement.get("quote") or {}
    segments = (snapshot.get("source") or {}).get("segments") or []
    began, ended = text.spoken_at(segments, quote["start"], quote["end"]) if quote and segments else (None, None)
    fields = {}
    for name in statements.FIELDS:
        item = (statement.get("fields") or {}).get(name) or {}
        if not item.get("value") and not item.get("original"):
            continue
        fields[name] = FieldView(
            value=_clean(item.get("value"), names),
            source=item.get("source", "answer"),
            source_label=FIELD_SOURCES.get(item.get("source", "answer"), "Read from their answer"),
            corrected=bool(item.get("edited")),
            original=_clean(item.get("original"), names) if item.get("edited") else None,
        )
    outcome, metric = statements.value(statement, "outcome"), statements.value(statement, "metric")
    impact = " · ".join(part for part in (outcome, f"Measured: {metric}" if metric else None) if part)
    ownership = statements.ownership(statement)
    return StatementView(
        id=statement["id"],
        summary=_clean(statements.summary(statement), names) or "",
        origin=statement.get("origin", "extracted"),
        excerpt=_clean(quote.get("text"), names),
        span_start=quote.get("start"),
        span_end=quote.get("end"),
        t_start_ms=began,
        t_end_ms=ended,
        fields=fields,
        tools=statements.tools(statement),
        tools_corrected=bool((statement.get("tools") or {}).get("edited")),
        ownership=ownership,  # type: ignore[arg-type]
        ownership_label=OWNERSHIP_LABELS[ownership],
        claimed_impact=_clean(impact, names) or None,
        gaps=[statements.GAP_LABELS[gap] for gap in statements.gaps(statement)],
        follow_ups=[
            FollowUp(question=item["question"], answer=_clean(item["answer"], names) or "")
            for item in snapshot.get("clarifications", [])
            if item["statement_id"] == statement["id"] and item["status"] == clarify.ANSWERED and item.get("answer")
        ],
    )


async def _application(session: AsyncSession, application_id: uuid.UUID) -> Application:
    application = await session.scalar(
        select(Application).options(selectinload(Application.candidate)).where(Application.id == application_id)
    )
    if application is None:
        raise NotFoundError("Application not found.", code="application_not_found")
    return application


async def _latest_run(session: AsyncSession, application_id: uuid.UUID) -> ScreeningRun | None:
    return await session.scalar(
        select(ScreeningRun)
        .where(ScreeningRun.application_id == application_id)
        .order_by(ScreeningRun.created_at.desc())
        .limit(1)
    )


async def _submission(session: AsyncSession, application_id: uuid.UUID) -> ApplicationSubmission | None:
    return await session.scalar(
        select(ApplicationSubmission)
        .where(ApplicationSubmission.application_id == application_id)
        .order_by(ApplicationSubmission.version.desc())
        .limit(1)
    )


async def _people(session: AsyncSession, ids: set[uuid.UUID | None]) -> dict[uuid.UUID, str]:
    wanted = {item for item in ids if item}
    if not wanted:
        return {}
    found = await session.execute(
        select(User.id, User.full_name).where(User.id.in_(wanted)).execution_options(all_workspaces=True)
    )
    return dict(found.all())  # type: ignore[arg-type]


async def _criteria(
    session: AsyncSession, application: Application, run: ScreeningRun | None, names: tuple[str, ...] | None
) -> list[CriterionEvidence]:
    """Each criterion of the latest screening run with its support, in the criteria's own order."""
    if run is None:
        return []
    kept: dict[str, list[ApplicationEvidence]] = {}
    for row in await session.scalars(
        select(ApplicationEvidence)
        .where(ApplicationEvidence.application_id == application.id, ApplicationEvidence.run_id == run.id)
        .order_by(ApplicationEvidence.position)
    ):
        kept.setdefault(row.criterion_id, []).append(row)
    derived: dict[str, list[support.Found]] = {}
    if not kept:  # a run from before evidence rows were kept: read the same thing from its results
        resume_row = await resume_for(session, application)
        used = await session.get(ScreeningCriteriaVersion, run.criteria_version_id)
        derived = support.derive(
            run.results,
            (resume_row.text or "") if resume_row else "",
            {item.id: item for item in criteria_of(used)} if used else None,
        )
    verifications: dict[str, list[EvidenceVerification]] = {}
    for record in await session.scalars(
        select(EvidenceVerification)
        .where(EvidenceVerification.application_id == application.id)
        .order_by(EvidenceVerification.verified_at.desc())
    ):
        verifications.setdefault(record.criterion_id, []).append(record)
    out = []
    for item in run.results:
        criterion_id = str(item["criterion_id"])
        stored = [row for row in kept.get(criterion_id, []) if row.support_level != support.NO_INFORMATION]
        found: list[Any] = stored if kept else derived.get(criterion_id, [])
        material = support.level_of(found)
        records = verifications.get(criterion_id, [])
        verified = any(record.revoked_at is None for record in records)
        level = support.VERIFIED if verified else material
        out.append(
            CriterionEvidence(
                criterion_id=criterion_id,
                label=item["label"],
                importance=item["importance"],
                support_level=level,  # type: ignore[arg-type]
                support_label=support.LABELS[level],
                material_level=material,  # type: ignore[arg-type]
                rows=[_row(entry, names) for entry in found],
                verifications=[
                    VerificationOut(
                        id=record.id,
                        method=record.method,  # type: ignore[arg-type]
                        note=record.note,
                        verified_by=record.verifier_name,
                        verified_at=record.verified_at,
                        revoked_at=record.revoked_at,
                    )
                    for record in records
                ],
                related=[
                    _clean(str(entry.get("quote")), names) or ""
                    for entry in item.get("evidence", [])
                    if entry.get("match") in ("related", "alternative") and entry.get("section") != "suggested"
                ][:3],
            )
        )
    return out


async def detail(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID) -> EvidenceDetail:
    application = await _application(session, application_id)
    job = await own_job(session, application.job_id)
    names = identity_names(application) if job.blind_review else None
    run = await _latest_run(session, application.id)
    version = await current(session, job.id)
    versions = {
        row.id: row.version
        for row in await session.scalars(
            select(ScreeningCriteriaVersion).where(ScreeningCriteriaVersion.job_id == job.id)
        )
    }
    submitted = await _submission(session, application.id)
    snapshot: dict[str, Any] = submitted.snapshot if submitted and submitted.redacted_at is None else {}
    source = snapshot.get("source") or {}
    people = await _people(session, {application.shortlisted_by})
    read_by = (snapshot.get("extraction") or {}).get("source")
    return EvidenceDetail(
        application_id=application.id,
        job_id=job.id,
        job_title=job.title,
        blind_review=job.blind_review,
        name=redaction.code(application.id) if job.blind_review else application.candidate.full_name,
        method=submitted.method if submitted else "resume",  # type: ignore[arg-type]
        submitted_at=submitted.submitted_at if submitted else application.applied_at,
        submission_version=submitted.version if submitted else None,
        shortlisted=application.shortlisted_at is not None,
        shortlisted_at=application.shortlisted_at,
        shortlisted_by=people.get(application.shortlisted_by) if application.shortlisted_by else None,
        withdrawn=application.withdrawn_at is not None,
        guided_offered=drafts.offered(job),
        screened=run is not None,
        criteria_version=versions.get(run.criteria_version_id) if run else None,
        current_version=version.version if version else None,
        stale=bool(run and version and run.criteria_version_id != version.id),
        criteria=await _criteria(session, application, run, names),
        statements=[_statement(item, snapshot, names) for item in snapshot.get("statements", [])],
        skills=[str(skill) for skill in snapshot.get("skills", [])],
        source=SourceView(
            kind=source.get("kind") or "none",
            text=_clean(source.get("text") or "", names) or "",
            # In blind review the transcript is shown redacted, so its segments (the same words) are left out.
            segments=[]
            if names
            else [
                {"text": item["text"], "start_ms": item["start_ms"], "end_ms": item["end_ms"]}
                for item in source.get("segments") or []
            ],
            duration_ms=source.get("duration_ms"),
        ),
        recording=RecordingAccess.model_validate(await access.state(session, application, job)),
        fixture="fixture" in (read_by, (source.get("read_by") or {}).get("source")),
        read_by=read_by,
        redacted=bool(submitted and submitted.redacted_at),
        levels=support.LABELS,
    )


async def verify(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, criterion_id: str, body: VerificationIn
) -> EvidenceDetail:
    """Record that this reviewer verified a criterion independently: how, and in their words. Their name stays on
    it. It is the only thing that makes a criterion "independently verified"."""
    application = await _application(session, application_id)
    run = await _latest_run(session, application.id)
    if run is None or criterion_id not in {str(item["criterion_id"]) for item in run.results}:
        raise BadRequestError("That criterion isn't in this application's screening.", code="unknown_criterion")
    if application.withdrawn_at is not None:
        raise ConflictError("The candidate withdrew this application.", code="application_inactive")
    record = EvidenceVerification(
        id=uuid.uuid4(),
        application_id=application.id,
        criterion_id=criterion_id,
        method=body.method,
        note=body.note.strip(),
        verified_by=workspace.user.id,
        verifier_name=workspace.user.full_name,
        verified_at=utcnow(),
    )
    session.add(record)
    await audit.record(
        session,
        "evidence.verified",
        actor=workspace.user,
        entity_type="evidence_verification",
        entity_id=record.id,
        company_id=workspace.company.id,
        job_id=application.job_id,
        application_id=application.id,
        details={"criterion_id": criterion_id, "method": body.method},
    )
    await session.commit()
    return await detail(session, workspace, application.id)


async def revoke_verification(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, verification_id: uuid.UUID
) -> EvidenceDetail:
    application = await _application(session, application_id)
    record = await session.get(EvidenceVerification, verification_id)
    if record is None or record.application_id != application.id:
        raise NotFoundError("Verification not found.", code="verification_not_found")
    if record.revoked_at is None:
        record.revoked_at = utcnow()
        record.revoked_by = workspace.user.id
        await audit.record(
            session,
            "evidence.verification_revoked",
            actor=workspace.user,
            entity_type="evidence_verification",
            entity_id=record.id,
            company_id=workspace.company.id,
            job_id=application.job_id,
            application_id=application.id,
            details={"criterion_id": record.criterion_id},
        )
        await session.commit()
    return await detail(session, workspace, application.id)


async def guided(session: AsyncSession, job_id: uuid.UUID) -> GuidedOut:
    job = await own_job(session, job_id)
    return GuidedOut(
        available=settings.guided_applications_on,
        enabled=job.guided_applications,
        offered=drafts.offered(job),
        criteria_approved=await current(session, job.id) is not None,
    )


async def set_guided(session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, enabled: bool) -> GuidedOut:
    """Let applicants to this job describe their experience instead of only sending a résumé. Only once the job's
    criteria are approved, so every applicant's evidence is read against the same ones."""
    job: Job = await own_job(session, job_id)
    if enabled and await current(session, job.id) is None:
        raise ConflictError(NO_CRITERIA, code="criteria_not_approved")
    if job.external_id is not None and enabled:
        raise UnprocessableError("Applications to this job are made in another system.", code="external_job")
    if job.guided_applications != enabled:
        job.guided_applications = enabled
        await audit.record(
            session,
            "application.guided_on" if enabled else "application.guided_off",
            actor=workspace.user,
            entity_type="job",
            entity_id=job.id,
            company_id=workspace.company.id,
            job_id=job.id,
        )
        await session.commit()
    return await guided(session, job.id)


async def compare(
    session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, application_ids: list[uuid.UUID]
) -> CompareOut:
    """Up to four applicants to one job, criterion by criterion, in the order asked for. Nothing is ranked."""
    job = await own_job(session, job_id)
    version = await current(session, job.id)
    if version is None:
        raise ConflictError(NO_CRITERIA, code="criteria_not_approved")
    wanted = list(dict.fromkeys(application_ids))[:MAX_COMPARED]
    if not wanted:
        raise BadRequestError("Choose the applicants to compare.", code="no_applicants")
    applicants = []
    for application_id in wanted:
        application = await _application(session, application_id)
        if application.job_id != job.id:
            raise BadRequestError("Compare applicants to the same job.", code="different_job")
        names = identity_names(application) if job.blind_review else None
        run = await _latest_run(session, application.id)
        submitted = await _submission(session, application.id)
        cells = {}
        for item in await _criteria(session, application, run, names):
            best = item.rows[0] if item.rows else None
            cells[item.criterion_id] = CompareCell(
                support_level=item.support_level,
                support_label=item.support_label,
                excerpt=best.excerpt if best else None,
                # A bare mention describes no work, so there is nobody to say did it.
                ownership=best.ownership if best and best.support_level != support.MENTIONED_ONLY else None,
                gaps=best.unresolved_gaps if best else [],
            )
        applicants.append(
            CompareApplicant(
                application_id=application.id,
                name=redaction.code(application.id) if job.blind_review else application.candidate.full_name,
                method=submitted.method if submitted else "resume",
                shortlisted=application.shortlisted_at is not None,
                stale=bool(run and run.criteria_version_id != version.id),
                cells=cells,
            )
        )
    return CompareOut(
        job_id=job.id,
        job_title=job.title,
        blind_review=job.blind_review,
        criteria=[
            CompareCriterion(criterion_id=item.id, label=item.label, importance=item.importance)
            for item in criteria_of(version)
        ],
        applicants=applicants,
        levels=support.LABELS,
    )
