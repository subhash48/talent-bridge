"""A job's screening criteria, approved and versioned (rule 12).

Every applicant to a job is screened against the same approved set. Changing it creates a new version with the
reason for the change, recorded in the audit trail; earlier versions are never edited, and screening runs keep
the version they used, so no earlier result is silently rewritten. Until the recruiter approves a first version,
the job's own requirement lines are offered as a draft. A criterion about a person rather than the job (age,
gender, nationality, culture fit...) is refused.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import Workspace
from app.core.errors import BadRequestError, NotFoundError, UnprocessableError
from app.models import Job, ScreeningCriteriaVersion, User
from app.schemas.screening import CriteriaState, CriteriaVersionIn, CriteriaVersionOut, CriterionOut, ScreeningSettings
from app.services import audit
from app.services.ai.context import parse_requirements
from app.services.evidence import criteria as evidence_criteria
from app.services.evidence import job_text
from app.services.evidence.criteria import Criterion


async def own_job(session: AsyncSession, job_id: uuid.UUID) -> Job:
    """The job, if it's in this workspace (the session is scoped). 404 otherwise."""
    job = await session.get(Job, job_id)
    if job is None:
        raise NotFoundError("Job not found.", code="job_not_found")
    return job


async def current(session: AsyncSession, job_id: uuid.UUID) -> ScreeningCriteriaVersion | None:
    return await session.scalar(
        select(ScreeningCriteriaVersion)
        .where(ScreeningCriteriaVersion.job_id == job_id)
        .order_by(ScreeningCriteriaVersion.version.desc())
        .limit(1)
    )


def criteria_of(version: ScreeningCriteriaVersion) -> list[Criterion]:
    return [Criterion.from_dict(item) for item in version.criteria]


def settings_of(version: ScreeningCriteriaVersion | None) -> ScreeningSettings:
    return ScreeningSettings.model_validate(version.settings if version else {})


def _out(criterion: Criterion) -> CriterionOut:
    return CriterionOut.model_validate(criterion.to_dict())


async def _names(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not ids:
        return {}
    rows = await session.execute(
        select(User.id, User.full_name).where(User.id.in_(ids)).execution_options(all_workspaces=True)
    )
    return dict(rows.all())  # type: ignore[arg-type]


def version_out(version: ScreeningCriteriaVersion, names: dict[uuid.UUID, str]) -> CriteriaVersionOut:
    return CriteriaVersionOut(
        id=version.id,
        version=version.version,
        criteria=[_out(item) for item in criteria_of(version)],
        settings=settings_of(version),
        reason=version.reason,
        created_by=names.get(version.created_by) if version.created_by else None,
        created_at=version.created_at,
    )


def draft_for(job: Job) -> evidence_criteria.CriteriaDraft:
    parts = job_text.sections(job.description)
    requirements = list(dict.fromkeys([*parse_requirements(job.description), *parts.requirements]))
    draft = evidence_criteria.from_job(requirements, parts.preferred)
    if not draft.criteria and parts.skills:
        draft = evidence_criteria.from_job(parts.skills, [])
    return draft


async def state(session: AsyncSession, job_id: uuid.UUID) -> CriteriaState:
    job = await own_job(session, job_id)
    versions = list(
        await session.scalars(
            select(ScreeningCriteriaVersion)
            .where(ScreeningCriteriaVersion.job_id == job_id)
            .order_by(ScreeningCriteriaVersion.version.desc())
        )
    )
    names = await _names(session, {version.created_by for version in versions if version.created_by})
    draft = draft_for(job)
    return CriteriaState(
        job_id=job.id,
        job_title=job.title,
        blind_review=job.blind_review,
        current=version_out(versions[0], names) if versions else None,
        history=[version_out(version, names) for version in versions[1:]],
        draft=[_out(item) for item in draft.criteria],
        refused=[{"text": text, "reason": reason} for text, reason in draft.refused],
    )


async def approve(
    session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, body: CriteriaVersionIn
) -> CriteriaState:
    """Approve a new version of the job's criteria. 422 criterion_not_job_related for a criterion about a person."""
    job = await own_job(session, job_id)
    approved: list[Criterion] = []
    seen: set[str] = set()
    for item in body.criteria:
        text = " ".join([item.label, *item.terms, item.notes])
        if (problem := evidence_criteria.policy_problem(text)) is not None:
            raise UnprocessableError(problem, code="criterion_not_job_related")
        base = evidence_criteria.from_requirement(item.label, item.importance)
        criterion = Criterion(
            id=item.id or base.id,
            label=item.label,
            importance=item.importance,
            terms=tuple(item.terms) or base.terms,
            min_years=item.min_years if item.min_years is not None else base.min_years,
            category=item.category,
            alternatives=item.alternatives and not item.legal,
            legal=item.legal,
            notes=item.notes,
        )
        if criterion.id in seen:
            raise BadRequestError(f'"{item.label}" is listed twice.', code="duplicate_criterion")
        seen.add(criterion.id)
        approved.append(criterion)
    latest = await session.scalar(
        select(func.max(ScreeningCriteriaVersion.version)).where(ScreeningCriteriaVersion.job_id == job.id)
    )
    version = ScreeningCriteriaVersion(
        id=uuid.uuid4(),
        job_id=job.id,
        version=(latest or 0) + 1,
        criteria=[item.to_dict() for item in approved],
        settings=body.settings.model_dump(),
        reason=body.reason,
        created_by=workspace.user.id,
    )
    session.add(version)
    await audit.record(
        session,
        "screening.criteria_versioned",
        actor=workspace.user,
        entity_type="screening_criteria_version",
        entity_id=version.id,
        company_id=workspace.company.id,
        job_id=job.id,
        details={
            "version": version.version,
            "criteria": [item.id for item in approved],
            "settings": body.settings.model_dump(),
            "reason": body.reason,
        },
    )
    await session.commit()
    return await state(session, job.id)
