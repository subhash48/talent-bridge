"""Evidence-first screening in the recruiter workspace. Every route runs in the recruiter's own workspace (another
employer's job or application answers 404), and every change is recorded in the audit trail.

Screening organises evidence; it never decides. Nothing here rejects, shortlists or moves an application: a
recorded decision is a person's, and the pipeline's stage change stays its own explicit action.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.core.dependencies import AIProviderDep, SessionDep, WorkspaceDep
from app.schemas.screening import (
    AssignmentIn,
    AuditOut,
    BlindIn,
    ClarificationIn,
    CriteriaState,
    CriteriaVersionIn,
    FlagIn,
    Identity,
    QueuePage,
    QueueQuery,
    ReviewIn,
    ScreeningDetail,
    SubmissionReviewIn,
    Teammate,
)
from app.services.screening import criteria, queue, review, runner

router = APIRouter(tags=["screening"])

RULES = [
    {
        "number": 1,
        "name": "Evidence only",
        "configurable": False,
        "summary": "Every finding links to the exact passage in the candidate's material. Nothing is invented.",
    },
    {
        "number": 2,
        "name": "Equivalent skills",
        "configurable": True,
        "setting": "equivalents",
        "summary": "Related skills in the same family are shown as related evidence for a person to weigh, never as the same skill.",
    },
    {
        "number": 3,
        "name": "Projects count",
        "configurable": True,
        "setting": "projects",
        "summary": "Projects, internships, open source and freelance work count as evidence, labelled with their context.",
    },
    {
        "number": 4,
        "name": "No keyword rejection",
        "configurable": False,
        "summary": "A missing word is 'not evidenced' or worth asking about. Nobody is rejected by a filter.",
    },
    {
        "number": 5,
        "name": "Experience context",
        "configurable": True,
        "setting": "listed_counts",
        "summary": "Listing a skill, using it in a project, professionally, in production and leading work are told apart.",
    },
    {
        "number": 6,
        "name": "Overlap counted once",
        "configurable": False,
        "summary": "Overlapping roles count once toward years; year-only dates are marked uncertain.",
    },
    {
        "number": 7,
        "name": "Gap neutrality",
        "configurable": False,
        "summary": "Career gaps, caregiving and career changes are never computed, shown or used.",
    },
    {
        "number": 8,
        "name": "Education equivalency",
        "configurable": True,
        "setting": "per criterion (alternatives)",
        "summary": "Alternative pathways count where the job allows them, never for a legal credential requirement.",
    },
    {
        "number": 9,
        "name": "Clarification",
        "configurable": False,
        "summary": "Recruiters can ask job-related questions; the résumé and the answer are both kept.",
    },
    {
        "number": 10,
        "name": "Conflict questions",
        "configurable": False,
        "summary": "Inconsistencies are raised as neutral questions, never accusations.",
    },
    {
        "number": 11,
        "name": "Identity-neutral review",
        "configurable": True,
        "setting": "blind_review (per job)",
        "summary": "Names, contact details and addresses are withheld by the server; every reveal is audited.",
    },
    {
        "number": 12,
        "name": "Consistent criteria",
        "configurable": False,
        "summary": "Each job has approved, versioned criteria; changes are recorded with a reason and never rewrite earlier results.",
    },
    {
        "number": 13,
        "name": "AI verification",
        "configurable": False,
        "summary": "AI claims are kept only if the passage is in the candidate's material; others are dropped and counted.",
    },
    {
        "number": 14,
        "name": "Candidate challenge",
        "configurable": True,
        "setting": "candidate_visibility",
        "summary": "Candidates can correct what was read or add material; the team reviews it and every version is kept.",
    },
    {
        "number": 15,
        "name": "Screening audit",
        "configurable": False,
        "summary": "Criteria versions, parser and model versions, sources, overrides and decisions are recorded with who and when.",
    },
]


@router.get("/screening/rules", summary="The screening rules")
async def rules() -> list[dict[str, object]]:
    """The fifteen rules screening follows, and which ones a job can configure."""
    return RULES


@router.get("/screening/team", response_model=list[Teammate], summary="People to assign applications to")
async def team(session: SessionDep, workspace: WorkspaceDep) -> list[Teammate]:
    return await review.teammates(session, workspace)


@router.get("/jobs/{job_id}/screening/criteria", response_model=CriteriaState, summary="A job's screening criteria")
async def get_criteria(job_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> CriteriaState:
    """The approved version (null until one is), earlier versions, and a draft from the job's requirements."""
    return await criteria.state(session, job_id)


@router.post(
    "/jobs/{job_id}/screening/criteria", response_model=CriteriaState, status_code=201, summary="Approve criteria"
)
async def approve_criteria(
    job_id: UUID, body: CriteriaVersionIn, session: SessionDep, workspace: WorkspaceDep
) -> CriteriaState:
    """A new version with its reason. Earlier versions and the runs that used them never change. 422
    criterion_not_job_related for a criterion about a person rather than the job."""
    return await criteria.approve(session, workspace, job_id, body)


@router.patch("/jobs/{job_id}/screening/blind", response_model=BlindIn, summary="Turn blind review on or off")
async def blind(job_id: UUID, body: BlindIn, session: SessionDep, workspace: WorkspaceDep) -> BlindIn:
    return BlindIn(blind_review=await review.set_blind(session, workspace, job_id, body.blind_review))


@router.post("/jobs/{job_id}/screening/run", summary="Screen every applicant to a job")
async def run_job(
    job_id: UUID, session: SessionDep, workspace: WorkspaceDep, provider: AIProviderDep
) -> dict[str, int]:
    """Against the current criteria version. 409 criteria_not_approved before one is approved."""
    await criteria.own_job(session, job_id)
    return {"screened": await runner.run_job(session, workspace, job_id, provider)}


@router.get("/jobs/{job_id}/screening", response_model=QueuePage, summary="A job's screening queue")
async def job_queue(
    job_id: UUID, query: Annotated[QueueQuery, Query()], session: SessionDep, workspace: WorkspaceDep
) -> QueuePage:
    """Applicants with the evidence for each criterion. Filters combine and are explained; 5, 10 or 20 a page."""
    return await queue.queue(session, workspace, job_id, query)


@router.get("/jobs/{job_id}/screening/audit", response_model=list[AuditOut], summary="A job's screening audit trail")
async def job_audit(job_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> list[AuditOut]:
    return await review.job_audit(session, job_id)


@router.get(
    "/applications/{application_id}/screening", response_model=ScreeningDetail, summary="One application's screening"
)
async def detail(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> ScreeningDetail:
    """Evidence, timeline, questions, submissions, reviews and audit. Identity withheld in blind review."""
    return await review.detail(session, application_id)


@router.post(
    "/applications/{application_id}/screening/run", response_model=ScreeningDetail, summary="Screen one application"
)
async def run_one(
    application_id: UUID, session: SessionDep, workspace: WorkspaceDep, provider: AIProviderDep
) -> ScreeningDetail:
    await runner.run(session, workspace, application_id, provider)
    return await review.detail(session, application_id)


@router.post(
    "/applications/{application_id}/screening/reviews",
    response_model=ScreeningDetail,
    summary="Override, note or decide",
)
async def add_review(
    application_id: UUID, body: ReviewIn, session: SessionDep, workspace: WorkspaceDep
) -> ScreeningDetail:
    """An override of one criterion's status, a note, or a decision (advance, hold, decline), each with a note and
    the reviewer's name. A decision doesn't move the application."""
    return await review.record_review(session, workspace, application_id, body)


@router.post(
    "/applications/{application_id}/screening/questions", response_model=ScreeningDetail, summary="Ask the candidate"
)
async def ask(
    application_id: UUID, body: ClarificationIn, session: SessionDep, workspace: WorkspaceDep
) -> ScreeningDetail:
    """A job-related question, shown in the candidate's portal. 422 question_not_job_related otherwise."""
    return await review.ask(session, workspace, application_id, body)


@router.post(
    "/applications/{application_id}/screening/questions/{question_id}/withdraw",
    response_model=ScreeningDetail,
    summary="Withdraw a question",
)
async def withdraw(
    application_id: UUID, question_id: UUID, session: SessionDep, workspace: WorkspaceDep
) -> ScreeningDetail:
    return await review.withdraw_question(session, workspace, application_id, question_id)


@router.post(
    "/applications/{application_id}/screening/submissions/{submission_id}/review",
    response_model=ScreeningDetail,
    summary="Accept or decline the candidate's material",
)
async def review_submission(
    application_id: UUID, submission_id: UUID, body: SubmissionReviewIn, session: SessionDep, workspace: WorkspaceDep
) -> ScreeningDetail:
    return await review.review_submission(session, workspace, application_id, submission_id, body)


@router.patch("/applications/{application_id}/assignment", response_model=ScreeningDetail, summary="Assign a recruiter")
async def assign(
    application_id: UUID, body: AssignmentIn, session: SessionDep, workspace: WorkspaceDep
) -> ScreeningDetail:
    return await review.assign(session, workspace, application_id, body)


@router.patch("/applications/{application_id}/review-flag", response_model=ScreeningDetail, summary="Flag for review")
async def flag(application_id: UUID, body: FlagIn, session: SessionDep, workspace: WorkspaceDep) -> ScreeningDetail:
    return await review.flag(session, workspace, application_id, body)


@router.post(
    "/applications/{application_id}/screening/reveal",
    response_model=Identity,
    summary="Reveal a blind-review applicant",
)
async def reveal(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> Identity:
    """Recorded in the audit trail with who asked."""
    return await review.reveal(session, workspace, application_id)
