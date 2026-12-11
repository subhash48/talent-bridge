"""What a candidate sees of screening on their own application: the job's criteria with the passages read from
their material (found or not found, nothing more), the hiring team's questions, and their own corrections and
extra material (rules 9 and 14).

Reviewers' notes, overrides, decisions, statuses beyond found / not found, and anything about other applicants
never reach the candidate. An employer can turn this view off for a job (ScreeningSettings.candidate_visibility);
questions and submissions still work.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.rate_limit import RateLimiter
from app.models import Candidate, ClarificationRequest, EvidenceSubmission, ScreeningCriteriaVersion, ScreeningRun
from app.models.base import utcnow
from app.schemas.screening import AnswerIn, CandidateCriterion, CandidateScreening, SubmissionIn
from app.services import audit
from app.services.candidate_portal_service import owned_application
from app.services.screening.review import clarification_out, submission_out

MAX_SUBMISSIONS = 20
submissions_limiter = RateLimiter(
    10, 86_400, "You've sent a lot of material today. Please try again tomorrow.", code="too_many_submissions"
)
SHOWN = ("evidenced", "partially_evidenced")


async def view(session: AsyncSession, candidate: Candidate, application_id: uuid.UUID) -> CandidateScreening:
    application = await owned_application(session, candidate, application_id)
    run = await session.scalar(
        select(ScreeningRun)
        .where(ScreeningRun.application_id == application.id)
        .order_by(ScreeningRun.created_at.desc())
        .limit(1)
    )
    version = await session.get(ScreeningCriteriaVersion, run.criteria_version_id) if run else None
    visible = bool(version and version.settings.get("candidate_visibility", True))
    criteria = []
    if run and visible:
        for item in run.results:
            found = [entry["quote"] for entry in item.get("evidence", []) if entry.get("match") == "exact"][:3]
            criteria.append(
                CandidateCriterion(
                    criterion_id=item["criterion_id"], label=item["label"], found=found, shown=item["status"] in SHOWN
                )
            )
    questions = await session.scalars(
        select(ClarificationRequest)
        .where(ClarificationRequest.application_id == application.id, ClarificationRequest.status != "withdrawn")
        .order_by(ClarificationRequest.asked_at)
    )
    submissions = await session.scalars(
        select(EvidenceSubmission)
        .where(EvidenceSubmission.application_id == application.id)
        .order_by(EvidenceSubmission.created_at)
    )
    return CandidateScreening(
        application_id=application.id,
        visible=visible,
        criteria=criteria,
        clarifications=[clarification_out(item) for item in questions],
        submissions=[submission_out(item).model_copy(update={"review_note": None}) for item in submissions],
    )


async def answer(
    session: AsyncSession, candidate: Candidate, question_id: uuid.UUID, body: AnswerIn
) -> CandidateScreening:
    question = await session.get(ClarificationRequest, question_id)
    if question is None:
        raise NotFoundError("Question not found.", code="question_not_found")
    application = await owned_application(session, candidate, question.application_id)  # 404 unless it's theirs
    if question.status != "open":
        raise ConflictError("This question has already been answered or withdrawn.", code="question_closed")
    question.answer = body.answer
    question.answered_at = utcnow()
    question.status = "answered"
    await audit.record(
        session, "screening.clarification_answered", actor=None, actor_role="candidate", entity_type="clarification_request",
        entity_id=question.id, company_id=application.job.company_id, job_id=application.job_id, application_id=application.id,
    )  # fmt: skip
    await session.commit()
    return await view(session, candidate, application.id)


async def submit(
    session: AsyncSession, candidate: Candidate, application_id: uuid.UUID, body: SubmissionIn
) -> CandidateScreening:
    """A correction of what screening read, or extra material, for the hiring team to review. It never replaces
    the résumé that was sent."""
    application = await owned_application(session, candidate, application_id)
    count = await session.scalar(
        select(func.count()).select_from(EvidenceSubmission).where(EvidenceSubmission.application_id == application.id)
    )
    if (count or 0) >= MAX_SUBMISSIONS:
        raise ConflictError("You've sent the most material this application can hold.", code="too_many_submissions")
    submissions_limiter.check(str(candidate.id))
    row = EvidenceSubmission(
        id=uuid.uuid4(),
        application_id=application.id,
        kind=body.kind,
        criterion_id=body.criterion_id,
        content=body.content,
        status="pending",
        created_at=utcnow(),
    )
    session.add(row)
    await audit.record(
        session, "screening.submission_received", actor=None, actor_role="candidate", entity_type="evidence_submission", entity_id=row.id,
        company_id=application.job.company_id, job_id=application.job_id, application_id=application.id,
        details={"kind": body.kind, "criterion_id": body.criterion_id},
    )  # fmt: skip
    await session.commit()
    return await view(session, candidate, application.id)
