"""The questions a job's applicants answer on video (migration 033), and what the hiring team reads of the answers.
Workspace routes: each recruiter or small business owner sees and changes only their own company's jobs, and
another company's job or application answers 404 as if it didn't exist (core/tenancy.py).

While video applications are switched off for the service (VIDEO_APPLICATIONS_ENABLED), the library says
`enabled: false`, a job's questions read as none without touching the table, and saving or suggesting answers 503
video_applications_off."""

from uuid import UUID

from fastapi import APIRouter

from app.core.config import settings
from app.core.dependencies import SessionDep, WorkspaceDep
from app.schemas.questions import (
    CheckedQuestion,
    CheckIn,
    CheckOut,
    IssueOut,
    LibraryOut,
    LibraryQuestionOut,
    QuestionSetIn,
    QuestionSetOut,
    SuggestIn,
    SuggestOut,
)
from app.schemas.video_apply import VideoAnswersOut
from app.services import audit
from app.services.ai.router import RouterDep
from app.services.questions import guard, library, sets, suggest
from app.services.video_apply import evidence, flow

router = APIRouter(tags=["application questions"])


def _issues(found: list[guard.Issue]) -> list[IssueOut]:
    return [IssueOut(code=issue.code, severity=issue.severity, message=issue.message) for issue in found]


@router.get("/application-questions/library", response_model=LibraryOut, summary="The question library")
async def question_library() -> LibraryOut:
    low, high = guard.RECOMMENDED
    return LibraryOut(
        enabled=settings.guided_applications_on,
        library=[
            LibraryQuestionOut(
                key=item.key,
                prompt=item.prompt,
                category=item.category,
                category_label=library.CATEGORIES[item.category],
            )
            for item in library.LIBRARY
        ],
        recommended_min=low,
        recommended_max=high,
        max_questions=guard.MAX_QUESTIONS,
        max_length=guard.MAX_LENGTH,
        answer_seconds=flow.QUESTION_SECONDS,
    )


@router.post("/application-questions/check", response_model=CheckOut, summary="Check questions against the safeguards")
async def check_questions(body: CheckIn) -> CheckOut:
    """Every problem, per question and for the list. `ok` false: something is blocked and can't be saved."""
    checked = [
        CheckedQuestion(index=index, issues=_issues(guard.check(prompt))) for index, prompt in enumerate(body.questions)
    ]
    together = _issues(guard.set_issues([guard.normalise(prompt) for prompt in body.questions]))
    blocked = any(issue.severity == "blocked" for item in checked for issue in item.issues) or any(
        issue.severity == "blocked" for issue in together
    )
    return CheckOut(ok=not blocked, questions=checked, set=together)


@router.post("/application-questions/suggest", response_model=SuggestOut, summary="Bobby's suggestions for a job")
async def suggest_questions(
    body: SuggestIn, session: SessionDep, workspace: WorkspaceDep, model_router: RouterDep
) -> SuggestOut:
    """Up to five questions for this job, every one through the safeguards. 503 video_applications_off."""
    sets.require_on()
    return await suggest.suggest(session, model_router, workspace.user, workspace.company.id, body)


@router.get("/jobs/{job_id}/application-questions", response_model=QuestionSetOut, summary="A job's questions")
async def job_questions(job_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> QuestionSetOut:
    job = await sets.job_of(session, job_id)
    if not settings.guided_applications_on:
        return sets.set_out(job, None)
    return sets.set_out(job, await sets.current(session, job.id))


@router.put("/jobs/{job_id}/application-questions", response_model=QuestionSetOut, summary="Change a job's questions")
async def save_job_questions(
    job_id: UUID, body: QuestionSetIn, session: SessionDep, workspace: WorkspaceDep
) -> QuestionSetOut:
    """The next version of the questions (applications already started keep the version they started with). An
    empty list puts the job back on the résumé form. 422 questions_refused with every problem; 503
    video_applications_off."""
    job = await sets.job_of(session, job_id)
    before = await sets.current(session, job.id) if settings.guided_applications_on else None
    row = await sets.save(session, job, body.questions, body.requirements, workspace.user, commit=False)
    if before is None or row.version != before.version:
        await audit.record(
            session,
            "job.application_questions_changed",
            actor=workspace.user,
            entity_type="job",
            entity_id=job.id,
            company_id=job.company_id,
            job_id=job.id,
            details={"version": row.version, "questions": len(row.questions), "requirements": len(row.requirements)},
        )
    await session.commit()
    return sets.set_out(job, row)


@router.get(
    "/applications/{application_id}/video-answers", response_model=VideoAnswersOut, summary="A video application"
)
async def video_answers(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> VideoAnswersOut:
    """Each question with the candidate's answer, the passage that supports it, when they said it and a status in
    words; each requirement likewise; and whether the recordings may be played right now. Nothing is scored or
    ranked. 404 not_a_video_application."""
    return await evidence.view(session, application_id)
