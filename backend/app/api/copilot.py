"""The Career Copilot in the candidate portal, for any job on the board and one of the candidate's own résumés.

Every route acts as the signed-in candidate. The analysis is rule-based and quotes the résumé; drafts, gap
explanations, projects and interview questions use the configured AI provider when there is one, are checked
against the résumé and the job, and fall back to rule-based answers otherwise. Nothing here sends anything, and
nothing here is ever shown to an employer.

404 job_not_found unless the job is on the board; 404 resume_needed until the candidate has a readable résumé
(PDF or DOCX); 429 copilot_busy past COPILOT_LIMIT requests an hour.
"""

from uuid import UUID

from fastapi import APIRouter, Response

from app.core.dependencies import AIProviderDep, CurrentCandidateDep, SessionDep
from app.core.rate_limit import RateLimiter
from app.models import Candidate
from app.schemas.career import JobRef
from app.schemas.copilot import (
    Analysis,
    Contacts,
    CopilotRequest,
    DocumentCreate,
    DocumentItem,
    DocumentUpdate,
    Draft,
    DraftRequest,
    Gaps,
    InterviewPrep,
    InterviewRequest,
    PracticeAnswer,
    PracticeFeedback,
    ProjectCreate,
    ProjectItem,
    ProjectSuggestions,
    ProjectUpdate,
)
from app.services.copilot import analysis, contacts, context, drafts, gaps, interview, projects, saved

router = APIRouter(prefix="/candidate", tags=["career copilot"])

COPILOT_LIMIT = 120
limiter = RateLimiter(
    COPILOT_LIMIT,
    3600,
    "You've used the Career Copilot a lot this hour. Try again in a little while.",
    code="copilot_busy",
)


def _limit(candidate: Candidate) -> None:
    limiter.check(str(candidate.id))


@router.post("/copilot/analysis", response_model=Analysis, summary="What my résumé shows for a job")
async def analyse(body: CopilotRequest, session: SessionDep, candidate: CurrentCandidateDep) -> Analysis:
    _limit(candidate)
    return analysis.analyse(await context.build(session, candidate, body.ref, body.resume_id))


@router.post("/copilot/contacts", response_model=Contacts, summary="Who to contact about a job")
async def contact_channels(body: JobRef, session: SessionDep, candidate: CurrentCandidateDep) -> Contacts:
    """Only channels the employer published, each with its source. Never a guessed address."""
    _limit(candidate)
    return contacts.contacts(await context.load_job(session, body))


@router.post("/copilot/drafts", response_model=Draft, summary="Draft a message or cover letter")
async def draft(
    body: DraftRequest, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> Draft:
    """For the candidate to edit and send themselves. Hirvello never sends it."""
    _limit(candidate)
    built = await context.build(session, candidate, body.ref, body.resume_id)
    result = await drafts.draft(
        session,
        provider,
        built,
        candidate,
        body.kind,
        instructions=body.instructions,
        recipient=body.recipient,
        user_id=candidate.user_id,
    )
    await session.commit()  # the AI call's metadata
    return result


@router.post("/copilot/gaps", response_model=Gaps, summary="Skills gaps for a job")
async def skills_gaps(
    body: CopilotRequest, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> Gaps:
    _limit(candidate)
    result = await gaps.gaps(
        session, provider, await context.build(session, candidate, body.ref, body.resume_id), candidate.user_id
    )
    await session.commit()
    return result


@router.post("/copilot/projects", response_model=ProjectSuggestions, summary="Portfolio project ideas for a job")
async def project_ideas(
    body: CopilotRequest, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> ProjectSuggestions:
    _limit(candidate)
    built = await context.build(session, candidate, body.ref, body.resume_id)
    result = await projects.suggest(session, provider, built, candidate.user_id)
    await session.commit()
    return result


@router.post("/copilot/interview", response_model=InterviewPrep, summary="Interview preparation for a job")
async def interview_prep(
    body: InterviewRequest, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> InterviewPrep:
    _limit(candidate)
    built = await context.build(session, candidate, body.ref, body.resume_id)
    result = await interview.prepare(session, provider, built, body.stage, candidate.user_id)
    await session.commit()
    return result


@router.post("/copilot/interview/practice", response_model=PracticeFeedback, summary="Coaching on a practice answer")
async def practice(
    body: PracticeAnswer, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> PracticeFeedback:
    """Two to four points; never a score. The answer isn't stored."""
    _limit(candidate)
    built = await context.build(session, candidate, body.ref, body.resume_id)
    result = await interview.feedback(session, provider, built, body.question, body.answer, candidate.user_id)
    await session.commit()
    return result


# Saved drafts


@router.get("/documents", response_model=list[DocumentItem], summary="My saved drafts")
async def documents(session: SessionDep, candidate: CurrentCandidateDep) -> list[DocumentItem]:
    return await saved.documents(session, candidate)


@router.post("/documents", response_model=DocumentItem, status_code=201, summary="Save a draft")
async def save_document(body: DocumentCreate, session: SessionDep, candidate: CurrentCandidateDep) -> DocumentItem:
    return await saved.save_document(session, candidate, body)


@router.patch("/documents/{document_id}", response_model=DocumentItem, summary="Edit a saved draft")
async def update_document(
    document_id: UUID, body: DocumentUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> DocumentItem:
    return await saved.update_document(session, candidate, document_id, body)


@router.delete("/documents/{document_id}", status_code=204, summary="Delete a saved draft")
async def delete_document(document_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await saved.delete_document(session, candidate, document_id)
    return Response(status_code=204)


# Saved projects


@router.get("/projects", response_model=list[ProjectItem], summary="My projects")
async def my_projects(session: SessionDep, candidate: CurrentCandidateDep) -> list[ProjectItem]:
    return await saved.projects(session, candidate)


@router.post("/projects", response_model=ProjectItem, status_code=201, summary="Save a project plan")
async def save_project(body: ProjectCreate, session: SessionDep, candidate: CurrentCandidateDep) -> ProjectItem:
    return await saved.save_project(session, candidate, body)


@router.patch("/projects/{project_id}", response_model=ProjectItem, summary="Track progress on a project")
async def update_project(
    project_id: UUID, body: ProjectUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> ProjectItem:
    return await saved.update_project(session, candidate, project_id, body)


@router.delete("/projects/{project_id}", status_code=204, summary="Delete a project")
async def delete_project(project_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await saved.delete_project(session, candidate, project_id)
    return Response(status_code=204)
