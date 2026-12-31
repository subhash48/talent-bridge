"""A job's application questions, as the employer edits them (migration 033). Mirrors
frontend/types/application-questions.ts."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from app.core.enums import Weekday
from app.schemas.common import APIModel, Timestamp

Source = Literal["library", "bobby", "custom"]
Severity = Literal["blocked", "warning"]


class QuestionIn(APIModel):
    """One question. `id` is kept from an earlier version so its answers can be followed; leave it out for a new
    one. `required`: applicants can't send without answering it."""

    id: Annotated[str, Field(max_length=8)] | None = None
    prompt: Annotated[str, Field(min_length=1, max_length=400)]
    required: bool = True
    source: Source = "custom"
    library_key: Annotated[str, Field(max_length=60)] | None = None


class QuestionOut(APIModel):
    id: str
    prompt: str
    required: bool
    position: int
    source: Source
    library_key: str | None = None


class QuestionSetIn(APIModel):
    questions: Annotated[list[QuestionIn], Field(max_length=20)]
    # The job's requirements, read against every answer. Left out: kept as they are.
    requirements: Annotated[list[Annotated[str, Field(max_length=200)]], Field(max_length=20)] | None = None


class QuestionSetOut(APIModel):
    """The questions in force (version 0: none yet). `enabled` is false while video applications are switched off
    for the whole service: then nothing here is offered to applicants."""

    job_id: UUID | None = None
    enabled: bool
    version: int
    questions: list[QuestionOut]
    requirements: list[str] = []
    updated_at: Timestamp | None = None


class IssueOut(APIModel):
    code: str
    severity: Severity
    message: str


class CheckIn(APIModel):
    questions: Annotated[list[Annotated[str, Field(max_length=400)]], Field(max_length=20)]


class CheckedQuestion(APIModel):
    index: int
    issues: list[IssueOut]


class CheckOut(APIModel):
    """`ok`: nothing is blocked. Warnings can be saved; blocked issues can't."""

    ok: bool
    questions: list[CheckedQuestion]
    set: list[IssueOut]


class LibraryQuestionOut(APIModel):
    key: str
    prompt: str
    category: str
    category_label: str


class LibraryOut(APIModel):
    """What the question editor needs: whether the feature is on, the library, and the limits."""

    enabled: bool
    library: list[LibraryQuestionOut]
    recommended_min: int
    recommended_max: int
    max_questions: int
    max_length: int
    answer_seconds: int


class SuggestIn(APIModel):
    title: Annotated[str, Field(min_length=1, max_length=200)]
    requirements: Annotated[list[Annotated[str, Field(max_length=200)]], Field(max_length=20)] = []
    summary: Annotated[str, Field(max_length=1000)] | None = None
    shift: Annotated[str, Field(max_length=100)] | None = None
    work_days: Annotated[list[Weekday], Field(max_length=7)] = []
    # Questions already in the list, so a suggestion doesn't repeat one.
    existing: Annotated[list[Annotated[str, Field(max_length=400)]], Field(max_length=20)] = []


class SuggestionOut(APIModel):
    prompt: str
    why: str
    source: Source
    library_key: str | None = None


class SuggestOut(APIModel):
    """Bobby's suggestions, every one already through the safeguards. `by`: ai when a model wrote them, rules when
    they came from the library by the job's words (no model was available, or its suggestions didn't pass)."""

    suggestions: list[SuggestionOut]
    by: Literal["ai", "rules"]
