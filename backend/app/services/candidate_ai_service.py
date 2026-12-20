"""The candidate assistant: interview prep and answers about the candidate's own application.

Separate from the recruiter AI by construction. Its context is assembled from the portal record
(the same projections the candidate already sees), never from the recruiter's CandidateContext,
so internal notes, interviewer feedback, AI analysis, engagement and other candidates are out of
reach. What a candidate asks it stays between them and the assistant: nothing is recorded for
recruiters.

Every call is about one of the candidate's applications (or one of its interviews, which decides the
application), and the context holds that application only: its job, its employer's approved profile,
its interviews and its messages. Another application, at the same company or another, never reaches it.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import metering
from app.core.enums import SenderType
from app.models import Candidate
from app.schemas.portal import CandidateAskResponse, CandidatePrep, MockFeedback
from app.services import resumes
from app.services.ai.client import AIProvider
from app.services.ai.context import parse_requirements
from app.services.ai.portal_context import PortalContext, PortalInterviewFact
from app.services.candidate_portal_service import PortalRecord, require_record


def build_portal_context(
    record: PortalRecord,
    *,
    utc_offset_minutes: int | None = None,
    resume: str | None = None,
    interview_id: uuid.UUID | None = None,
) -> PortalContext:
    candidate, job = record.candidate, record.job
    description = job.description or ""
    interviews = {
        interview.id: PortalInterviewFact(
            title=interview.title,
            interview_type=interview.interview_type.value,
            scheduled_at=interview.scheduled_at,
            duration_minutes=interview.duration_minutes,
            interviewers=tuple(interview.interviewers),
            status=interview.status,
            upcoming=interview.upcoming,
            confirmed=interview.confirmed_at is not None,
            can_confirm=interview.can_confirm,
        )
        for interview in record.interviews
    }
    return PortalContext(
        first_name=candidate.first_name,
        location=candidate.location,
        headline=candidate.headline,
        skills=tuple(candidate.skills),
        profile=record.profile,
        job_title=job.title,
        job_department=job.department,
        job_location=job.location,
        employment_type=job.employment_type,
        hiring_manager=job.hiring_manager,
        job_summary=description.split("\n\n")[0].strip() or None,
        job_requirements=parse_requirements(description),
        stage_label=record.application.stage_label,
        status=record.application.status,
        next_step=record.application.next_step,
        interviews=tuple(interviews.values()),
        activity=tuple(entry.title for entry in record.activity),
        messages=tuple(
            ("You" if message.sender_type == SenderType.CANDIDATE else message.sender_name, message.content)
            for message in record.messages
        ),
        recruiter_name=record.recruiter.name if record.recruiter else None,
        now=record.now,
        utc_offset_minutes=utc_offset_minutes,
        resume=resume,
        selected_interview=interviews.get(interview_id) if interview_id else None,
    )


async def ask(
    session: AsyncSession,
    candidate: Candidate,
    question: str,
    provider: AIProvider,
    *,
    utc_offset_minutes: int | None = None,
    application_id: uuid.UUID | None = None,
) -> CandidateAskResponse:
    record = await require_record(session, candidate, application_id)
    context = build_portal_context(
        record, utc_offset_minutes=utc_offset_minutes, resume=await resumes.latest_text(session, candidate.id)
    )
    content, model_name = await metering.run(
        session,
        user=candidate.user_id,
        action="candidate.assistant",
        provider=provider,
        call=lambda p: p.assist_candidate(context, question),
    )
    return CandidateAskResponse(answer=content.answer, model_name=model_name)


async def prepare(
    session: AsyncSession,
    candidate: Candidate,
    provider: AIProvider,
    *,
    utc_offset_minutes: int | None = None,
    application_id: uuid.UUID | None = None,
    interview_id: uuid.UUID | None = None,
) -> CandidatePrep:
    """Prep for one application: its company, its job, the interview asked for (which decides the
    application) or else its next one, and the candidate's résumé."""
    record = await require_record(session, candidate, application_id, interview_id=interview_id)
    context = build_portal_context(
        record,
        utc_offset_minutes=utc_offset_minutes,
        resume=await resumes.latest_text(session, candidate.id),
        interview_id=interview_id,
    )
    content, model_name = await metering.run(
        session,
        user=candidate.user_id,
        action="candidate.prep",
        provider=provider,
        call=lambda p: p.prepare_candidate(context),
    )
    return CandidatePrep(
        # Company information is always the approved facts, whatever a model wrote.
        **content.model_dump(exclude={"company_info"}),
        company_info=context.company_facts,
        interview=record.interview(interview_id),
        application_id=record.application.id,
        role=record.job.title,
        company=record.company,
        model_name=model_name,
    )


async def mock_feedback(
    session: AsyncSession,
    candidate: Candidate,
    question: str,
    answer: str,
    provider: AIProvider,
    *,
    application_id: uuid.UUID | None = None,
    interview_id: uuid.UUID | None = None,
) -> MockFeedback:
    """Coaching on one practice answer. Nothing is stored, and the hiring team never sees it."""
    record = await require_record(session, candidate, application_id, interview_id=interview_id)
    context = build_portal_context(
        record, resume=await resumes.latest_text(session, candidate.id), interview_id=interview_id
    )
    content, model_name = await metering.run(
        session,
        user=candidate.user_id,
        action="candidate.mock_feedback",
        provider=provider,
        call=lambda p: p.mock_interview_feedback(context, question, answer),
    )
    return MockFeedback(feedback=content.answer, model_name=model_name)
