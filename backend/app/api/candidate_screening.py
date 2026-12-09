"""The candidate's side of screening, in their portal: what was read from their material for one of their
applications, the hiring team's questions, and their corrections. Only ever their own applications."""

from uuid import UUID

from fastapi import APIRouter

from app.core.dependencies import CurrentCandidateDep, SessionDep
from app.schemas.screening import AnswerIn, CandidateScreening, SubmissionIn
from app.services.screening import candidate as screening

router = APIRouter(prefix="/candidate", tags=["candidate screening"])


@router.get(
    "/applications/{application_id}/screening", response_model=CandidateScreening, summary="What screening read"
)
async def view(application_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> CandidateScreening:
    """The job's criteria with the passages found in the candidate's material, the team's questions and the
    candidate's own submissions. Never reviewers' notes, overrides or decisions."""
    return await screening.view(session, candidate, application_id)


@router.post("/questions/{question_id}/answer", response_model=CandidateScreening, summary="Answer a question")
async def answer(
    question_id: UUID, body: AnswerIn, session: SessionDep, candidate: CurrentCandidateDep
) -> CandidateScreening:
    return await screening.answer(session, candidate, question_id, body)


@router.post(
    "/applications/{application_id}/evidence",
    response_model=CandidateScreening,
    status_code=201,
    summary="Correct or add",
)
async def submit(
    application_id: UUID, body: SubmissionIn, session: SessionDep, candidate: CurrentCandidateDep
) -> CandidateScreening:
    """A correction of what was read, or extra material, for the hiring team to review. The résumé you sent is
    never changed."""
    return await screening.submit(session, candidate, application_id, body)
