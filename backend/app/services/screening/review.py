"""One application's screening, and what people do with it: overrides, notes and decisions (rule 15), questions
to the candidate (rule 9), their corrections and extra material (rule 14), assignment, flags, blind review and
identity reveals (rule 11). Every change is recorded in the audit trail with who made it.

A decision is a person's: recording one never moves the application, rejects or shortlists anyone. The
pipeline's own stage change stays a separate, explicit action.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.dependencies import Workspace
from app.core.errors import BadRequestError, NotFoundError, UnprocessableError
from app.models import (
    Application,
    AuditEvent,
    ClarificationRequest,
    EvidenceSubmission,
    ScreeningCriteriaVersion,
    ScreeningReview,
    ScreeningRun,
    User,
)
from app.models.base import utcnow
from app.schemas.screening import (
    AssignmentIn,
    AuditOut,
    ClarificationIn,
    ClarificationOut,
    FlagIn,
    Identity,
    ReviewIn,
    ReviewOut,
    RunOut,
    ScreeningDetail,
    SubmissionOut,
    SubmissionReviewIn,
    Teammate,
)
from app.services import audit
from app.services.evidence.criteria import policy_problem
from app.services.screening import redaction
from app.services.screening.criteria import current, own_job
from app.services.screening.queue import identity_names, results_of
from app.services.screening.runner import own_application, resume_for


async def _application(session: AsyncSession, application_id: uuid.UUID) -> Application:
    application = await session.scalar(
        select(Application).options(selectinload(Application.candidate)).where(Application.id == application_id)
    )
    if application is None:
        raise NotFoundError("Application not found.", code="application_not_found")
    return application


async def _names(session: AsyncSession, ids: set[uuid.UUID | None]) -> dict[uuid.UUID, str]:
    wanted = {item for item in ids if item}
    if not wanted:
        return {}
    rows = await session.execute(
        select(User.id, User.full_name).where(User.id.in_(wanted)).execution_options(all_workspaces=True)
    )
    return dict(rows.all())  # type: ignore[arg-type]


def clarification_out(row: ClarificationRequest, names: dict[uuid.UUID, str] | None = None) -> ClarificationOut:
    return ClarificationOut(
        id=row.id,
        criterion_id=row.criterion_id,
        question=row.question,
        asked_by=(names or {}).get(row.asked_by) if row.asked_by else None,
        asked_at=row.asked_at,
        answer=row.answer,
        answered_at=row.answered_at,
        status=row.status,  # type: ignore[arg-type]
    )


def submission_out(row: EvidenceSubmission) -> SubmissionOut:
    return SubmissionOut(
        id=row.id,
        kind=row.kind,  # type: ignore[arg-type]
        criterion_id=row.criterion_id,
        content=row.content,
        status=row.status,  # type: ignore[arg-type]
        review_note=row.review_note,
        reviewed_at=row.reviewed_at,
        created_at=row.created_at,
    )


async def detail(session: AsyncSession, application_id: uuid.UUID) -> ScreeningDetail:
    application = await _application(session, application_id)
    job = await own_job(session, application.job_id)
    blind = job.blind_review
    names = identity_names(application) if blind else None
    runs = list(
        await session.scalars(
            select(ScreeningRun)
            .where(ScreeningRun.application_id == application.id)
            .order_by(ScreeningRun.created_at.desc())
        )
    )
    versions = {
        version.id: version.version
        for version in await session.scalars(
            select(ScreeningCriteriaVersion).where(ScreeningCriteriaVersion.job_id == job.id)
        )
    }
    latest_version = await current(session, job.id)
    reviews = list(
        await session.scalars(
            select(ScreeningReview)
            .where(ScreeningReview.application_id == application.id)
            .order_by(ScreeningReview.created_at)
        )
    )
    clarifications = list(
        await session.scalars(
            select(ClarificationRequest)
            .where(ClarificationRequest.application_id == application.id)
            .order_by(ClarificationRequest.asked_at)
        )
    )
    submissions = list(
        await session.scalars(
            select(EvidenceSubmission)
            .where(EvidenceSubmission.application_id == application.id)
            .order_by(EvidenceSubmission.created_at)
        )
    )
    events = await audit.events(session, application_id=application.id, limit=100)
    people = await _names(
        session,
        {review.reviewer_id for review in reviews}
        | {item.asked_by for item in clarifications}
        | {event.actor_user_id for event in events},
    )
    overrides = {review.criterion_id: review for review in reviews if review.kind == "override" and review.criterion_id}
    resume_row = await resume_for(session, application)
    candidate = application.candidate
    latest = runs[0] if runs else None
    conflicts = latest.conflicts if latest else []
    if names:
        conflicts = [
            {**item, "message": redaction.redact(item["message"], names), "question": redaction.redact(item["question"], names),
             "quotes": [redaction.redact(quote, names) for quote in item.get("quotes", [])]}
            for item in conflicts
        ]  # fmt: skip
    return ScreeningDetail(
        application_id=application.id,
        job_id=job.id,
        job_title=job.title,
        blind_review=blind,
        name=redaction.code(application.id) if blind else candidate.full_name,
        email=None if blind else candidate.email,
        phone=None if blind else application.phone,
        location=None if blind else candidate.location,
        headline=None if blind else candidate.headline,
        stage=application.stage,
        applied_at=application.applied_at,
        availability=application.availability or [],  # type: ignore[arg-type]
        assigned_to=application.assigned_to,
        review_flag=application.review_flag,
        resume_text=redaction.redact(resume_row.text, names)
        if (resume_row and names)
        else (resume_row.text if resume_row else None),
        experience_note=redaction.redact(application.experience_note, names) if names else application.experience_note,
        criteria_version=versions.get(latest.criteria_version_id) if latest else None,
        current_version=latest_version.version if latest_version else None,
        results=results_of(latest, overrides, names),
        timeline=latest.timeline if latest else {},
        conflicts=conflicts,
        runs=[
            RunOut(
                id=run.id,
                criteria_version=versions.get(run.criteria_version_id, 0),
                parser_version=run.parser_version,
                model=run.model,
                unsupported_claims=run.unsupported_claims,
                created_at=run.created_at,
                sources=run.sources,
            )
            for run in runs
        ],
        reviews=[
            ReviewOut(
                id=review.id,
                kind=review.kind,  # type: ignore[arg-type]
                criterion_id=review.criterion_id,
                status=review.status,  # type: ignore[arg-type]
                decision=review.decision,  # type: ignore[arg-type]
                note=review.note,
                reviewer=people.get(review.reviewer_id) if review.reviewer_id else None,
                created_at=review.created_at,
            )
            for review in reviews
        ],
        clarifications=[clarification_out(item, people) for item in clarifications],
        submissions=[submission_out(item) for item in submissions],
        audit=[_audit_out(event, people) for event in events],
    )


def _audit_out(event: AuditEvent, people: dict[uuid.UUID, str]) -> AuditOut:
    return AuditOut(
        action=event.action,
        actor_role=event.actor_role,
        actor=people.get(event.actor_user_id) if event.actor_user_id else None,
        details=event.details,
        created_at=event.created_at,
    )


async def job_audit(session: AsyncSession, job_id: uuid.UUID) -> list[AuditOut]:
    await own_job(session, job_id)
    events = await audit.events(session, job_id=job_id, limit=200)
    people = await _names(session, {event.actor_user_id for event in events})
    return [_audit_out(event, people) for event in events]


async def record_review(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, body: ReviewIn
) -> ScreeningDetail:
    application = await own_application(session, application_id)
    if body.kind == "override" and (body.status is None or body.criterion_id is None):
        raise BadRequestError("Choose the criterion and the status you're setting.", code="override_incomplete")
    if body.kind == "decision" and body.decision is None:
        raise BadRequestError("Choose a decision.", code="decision_missing")
    run = await session.scalar(
        select(ScreeningRun)
        .where(ScreeningRun.application_id == application.id)
        .order_by(ScreeningRun.created_at.desc())
        .limit(1)
    )
    if body.kind == "override" and (
        run is None or body.criterion_id not in {item["criterion_id"] for item in run.results}
    ):
        raise BadRequestError("That criterion isn't in this application's screening.", code="unknown_criterion")
    review = ScreeningReview(
        id=uuid.uuid4(),
        application_id=application.id,
        run_id=run.id if run else None,
        kind=body.kind,
        criterion_id=body.criterion_id if body.kind == "override" else None,
        status=body.status if body.kind == "override" else None,
        decision=body.decision if body.kind == "decision" else None,
        note=body.note,
        reviewer_id=workspace.user.id,
        created_at=utcnow(),
    )
    session.add(review)
    await audit.record(
        session,
        f"screening.{body.kind}",
        actor=workspace.user,
        entity_type="screening_review",
        entity_id=review.id,
        company_id=workspace.company.id,
        job_id=application.job_id,
        application_id=application.id,
        details={
            "criterion_id": review.criterion_id,
            "status": review.status,
            "decision": review.decision,
            "note": body.note,
        },
    )
    await session.commit()
    return await detail(session, application.id)


async def ask(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, body: ClarificationIn
) -> ScreeningDetail:
    """A job-related question for the candidate. It shows in their portal; the résumé itself never changes."""
    application = await own_application(session, application_id)
    if (problem := policy_problem(body.question)) is not None:
        raise UnprocessableError(problem.replace("criterion", "question"), code="question_not_job_related")
    row = ClarificationRequest(
        id=uuid.uuid4(),
        application_id=application.id,
        criterion_id=body.criterion_id,
        question=body.question,
        asked_by=workspace.user.id,
        asked_at=utcnow(),
        status="open",
    )
    session.add(row)
    await audit.record(
        session,
        "screening.clarification_requested",
        actor=workspace.user,
        entity_type="clarification_request",
        entity_id=row.id,
        company_id=workspace.company.id,
        job_id=application.job_id,
        application_id=application.id,
        details={"criterion_id": body.criterion_id},
    )
    await session.commit()
    return await detail(session, application.id)


async def withdraw_question(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, question_id: uuid.UUID
) -> ScreeningDetail:
    application = await own_application(session, application_id)
    row = await session.get(ClarificationRequest, question_id)
    if row is None or row.application_id != application.id:
        raise NotFoundError("Question not found.", code="question_not_found")
    if row.status == "open":
        row.status = "withdrawn"
        await audit.record(
            session, "screening.clarification_withdrawn", actor=workspace.user, entity_type="clarification_request",
            entity_id=row.id, company_id=workspace.company.id, job_id=application.job_id, application_id=application.id,
        )  # fmt: skip
        await session.commit()
    return await detail(session, application.id)


async def review_submission(
    session: AsyncSession,
    workspace: Workspace,
    application_id: uuid.UUID,
    submission_id: uuid.UUID,
    body: SubmissionReviewIn,
) -> ScreeningDetail:
    """Accept or decline material the candidate submitted. Accepted material counts in the next screening run;
    nothing already recorded changes."""
    application = await own_application(session, application_id)
    row = await session.get(EvidenceSubmission, submission_id)
    if row is None or row.application_id != application.id:
        raise NotFoundError("Submission not found.", code="submission_not_found")
    row.status = "accepted" if body.accept else "declined"
    row.review_note = body.note
    row.reviewed_by = workspace.user.id
    row.reviewed_at = utcnow()
    await audit.record(
        session,
        "screening.submission_reviewed",
        actor=workspace.user,
        entity_type="evidence_submission",
        entity_id=row.id,
        company_id=workspace.company.id,
        job_id=application.job_id,
        application_id=application.id,
        details={"status": row.status, "kind": row.kind, "criterion_id": row.criterion_id},
    )
    await session.commit()
    return await detail(session, application.id)


async def teammates(session: AsyncSession, workspace: Workspace) -> list[Teammate]:
    rows = await session.scalars(
        select(User).where(User.company_id == workspace.company.id, User.disabled_at.is_(None)).order_by(User.full_name)
    )
    return [Teammate(id=user.id, name=user.full_name) for user in rows]


async def assign(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, body: AssignmentIn
) -> ScreeningDetail:
    application = await own_application(session, application_id)
    if body.assigned_to is not None:
        teammate = await session.get(User, body.assigned_to)
        if teammate is None or teammate.company_id != workspace.company.id or teammate.disabled_at is not None:
            raise BadRequestError("Assign it to someone on your team.", code="not_a_teammate")
    application.assigned_to = body.assigned_to
    await audit.record(
        session, "screening.assigned", actor=workspace.user, entity_type="application", entity_id=application.id,
        company_id=workspace.company.id, job_id=application.job_id, application_id=application.id,
        details={"assigned_to": str(body.assigned_to) if body.assigned_to else None},
    )  # fmt: skip
    await session.commit()
    return await detail(session, application.id)


async def flag(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, body: FlagIn) -> ScreeningDetail:
    application = await own_application(session, application_id)
    application.review_flag = body.flag
    application.review_flagged_at = utcnow() if body.flag else None
    await audit.record(
        session, "screening.flagged" if body.flag else "screening.unflagged", actor=workspace.user,
        entity_type="application", entity_id=application.id, company_id=workspace.company.id,
        job_id=application.job_id, application_id=application.id, details={"flag": body.flag},
    )  # fmt: skip
    await session.commit()
    return await detail(session, application.id)


async def set_blind(session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, blind: bool) -> bool:
    job = await own_job(session, job_id)
    if job.blind_review != blind:
        job.blind_review = blind
        await audit.record(
            session, "screening.blind_review_on" if blind else "screening.blind_review_off", actor=workspace.user,
            entity_type="job", entity_id=job.id, company_id=workspace.company.id, job_id=job.id,
        )  # fmt: skip
        await session.commit()
    return job.blind_review


async def reveal(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID) -> Identity:
    """Who a blind-review applicant is. Always recorded in the audit trail with who asked."""
    application = await _application(session, application_id)
    await audit.record(
        session, "screening.identity_revealed", actor=workspace.user, entity_type="application",
        entity_id=application.id, company_id=workspace.company.id, job_id=application.job_id, application_id=application.id,
    )  # fmt: skip
    await session.commit()
    candidate = application.candidate
    return Identity(
        name=candidate.full_name, email=candidate.email, phone=application.phone, location=candidate.location
    )
