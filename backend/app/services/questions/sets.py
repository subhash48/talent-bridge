"""A job's application questions, saved as versions (migration 033).

Saving never edits a version: a change makes the next one, and an unchanged save returns the one in force. Each
application copies the version it answered into its draft, and its submission freezes that copy, so a question the
employer rewrites later never changes what an applicant was asked. The newest version is in force; an empty one
puts the job back on the résumé form.

Nothing here runs while video applications are switched off (settings.guided_applications_on): the routes refuse
first, and offering() answers None without reading the table, so a database without migration 033 is never asked.
"""

import re
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import NotFoundError, ServiceUnavailableError, UnprocessableError
from app.models import Job, JobQuestionSet, User
from app.schemas.questions import QuestionIn, QuestionOut, QuestionSetOut
from app.services.questions import guard, library

ID = re.compile(r"^q\d{1,3}$")
MAX_REQUIREMENTS = 12
NOT_ON = "Video applications aren't switched on."


class QuestionsRefused(UnprocessableError):
    code = "questions_refused"


def require_on() -> None:
    if not settings.guided_applications_on:
        raise ServiceUnavailableError(NOT_ON, code="video_applications_off")


async def current(session: AsyncSession, job_id: uuid.UUID) -> JobQuestionSet | None:
    return await session.scalar(
        select(JobQuestionSet).where(JobQuestionSet.job_id == job_id).order_by(JobQuestionSet.version.desc()).limit(1)
    )


async def offering(session: AsyncSession, job: Job) -> JobQuestionSet | None:
    """The question set applicants to this job answer on video, or None: the feature is off, or the job has none.
    The flag is read first, so with it off the table is never queried."""
    if not settings.guided_applications_on:
        return None
    found = await current(session, job.id)
    return found if found is not None and found.questions else None


def _requirements(values: list[str]) -> list[str]:
    kept: list[str] = []
    for value in values:
        text = " ".join(value.split())[:120]
        if text and text.lower() not in {item.lower() for item in kept}:
            kept.append(text)
    return kept[:MAX_REQUIREMENTS]


def validate(items: list[QuestionIn]) -> list[dict[str, Any]]:
    """The questions as they will be stored, or 422 questions_refused with every problem, by position. Ids are kept
    where they are valid and unique (so an answer can be followed across versions), else given the next free one."""
    problems: list[dict[str, Any]] = []
    prompts = [guard.normalise(item.prompt) for item in items]
    for index, prompt in enumerate(prompts):
        for issue in guard.check(prompt):
            if issue.severity == "blocked":
                problems.append({"field": f"questions.{index}.prompt", "code": issue.code, "message": issue.message})
    for issue in guard.set_issues(prompts):
        if issue.severity == "blocked":
            problems.append({"field": "questions", "code": issue.code, "message": issue.message})
    if problems:
        raise QuestionsRefused(problems[0]["message"], details=problems)
    taken = {item.id for item in items if item.id and ID.match(item.id)}
    used: set[str] = set()
    stored: list[dict[str, Any]] = []
    for item, prompt in zip(items, prompts, strict=True):
        qid = item.id if item.id and ID.match(item.id) and item.id not in used else None
        if qid is None:
            qid = next(f"q{n}" for n in range(1, 1000) if f"q{n}" not in taken and f"q{n}" not in used)
        used.add(qid)
        key = item.library_key if item.library_key in library.BY_KEY else None
        stored.append(
            {
                "id": qid,
                "prompt": prompt,
                "required": item.required,
                "source": item.source,
                "library_key": key,
            }
        )
    return stored


async def save(
    session: AsyncSession,
    job: Job,
    items: list[QuestionIn],
    requirements: list[str] | None,
    user: User | None,
    *,
    commit: bool = True,
) -> JobQuestionSet:
    """The next version of the job's questions; the current one when nothing changed."""
    require_on()
    questions = validate(items)
    before = await current(session, job.id)
    kept = _requirements(requirements if requirements is not None else (before.requirements if before else []))
    if before is not None and before.questions == questions and before.requirements == kept:
        return before
    row = JobQuestionSet(
        id=uuid.uuid4(),
        job_id=job.id,
        version=(before.version + 1) if before else 1,
        questions=questions,
        requirements=kept,
        created_by=user.id if user else None,
    )
    session.add(row)
    if commit:
        await session.commit()
        await session.refresh(row)
    else:
        await session.flush()
    return row


def question_out(item: dict[str, Any], position: int) -> QuestionOut:
    return QuestionOut(
        id=item["id"],
        prompt=item["prompt"],
        required=bool(item.get("required", True)),
        position=position,
        source=item.get("source") or "custom",
        library_key=item.get("library_key"),
    )


def set_out(job: Job, row: JobQuestionSet | None) -> QuestionSetOut:
    return QuestionSetOut(
        job_id=job.id,
        enabled=settings.guided_applications_on,
        version=row.version if row else 0,
        questions=[question_out(item, index) for index, item in enumerate(row.questions if row else [])],
        requirements=list(row.requirements) if row else [],
        updated_at=row.created_at if row else None,
    )


async def job_of(session: AsyncSession, job_id: uuid.UUID) -> Job:
    """The workspace's own job (the session is scoped), or 404 as if it didn't exist."""
    job = await session.get(Job, job_id)
    if job is None:
        raise NotFoundError("We couldn't find that job.", code="job_not_found")
    return job
