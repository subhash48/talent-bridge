"""Applying by describing your experience: what the candidate's side of it sends and reads. Mirrors
frontend/types/intake.ts.

Nothing here carries a storage key, a link to a recording or anything about how well the candidate did: a draft is
what they said, what was read from it, and what is still missing."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.core.enums import Weekday
from app.schemas.careers import _LINKEDIN, _PHONE
from app.schemas.common import APIModel, Timestamp
from app.schemas.demo import ResumeUpload
from app.services.intake import statements as rules

Method = Literal["video", "voice", "text"]
Processing = Literal["idle", "transcribing", "extracting", "ready", "needs_input", "failed"]
MediaKind = Literal["video", "audio"]
ANSWER_LIMIT = 12_000


class FieldOut(APIModel):
    """One detail of a work example. `source` is whose words it is: answer (what they said), clarification (their
    reply to a follow-up question), candidate (typed in while reviewing) or profile (from their career profile).
    `edited` with `original`: they changed what was read."""

    value: str | None
    source: str
    edited: bool = False
    original: str | None = None


class ToolsOut(APIModel):
    value: list[str] = []
    source: str = "answer"
    edited: bool = False
    original: list[str] | None = None


class QuoteOut(APIModel):
    """The exact passage of their answer an example rests on, where it is, and when it was said in a recording."""

    text: str
    start: int
    end: int
    start_ms: int | None = None
    end_ms: int | None = None


class StatementOut(APIModel):
    id: str
    origin: Literal["extracted", "candidate", "profile"]
    include: bool
    quote: QuoteOut | None
    fields: dict[str, FieldOut]
    tools: ToolsOut
    ownership: Literal["individual", "team", "unknown"]
    gaps: list[str]  # personal_contribution, measurement
    corrected: list[str]  # the fields they changed from what was read
    changed: bool = False  # the candidate has changed it on the review page (included, left out or edited)


class QuestionOut(APIModel):
    """The one follow-up question to answer now."""

    id: str
    statement_id: str
    about: str  # the example it is about, in a few words
    question: str
    number: int
    of: int


class AnsweredOut(APIModel):
    question: str
    answer: str
    statement_id: str


class MediaOut(APIModel):
    id: UUID
    kind: MediaKind
    status: Literal["uploading", "ready", "rejected", "deleted"]
    content_type: str
    declared_bytes: int
    received_bytes: int
    parts: int  # how many parts have arrived: the next one to send
    part_bytes: int
    parts_expected: int
    duration_ms: int | None
    rejected_reason: str | None = None


class SegmentOut(APIModel):
    text: str
    start_ms: int
    end_ms: int


class TranscriptOut(APIModel):
    text: str
    segments: list[SegmentOut]
    duration_ms: int | None = None
    language: str | None = None


class ContactOut(APIModel):
    phone: str | None = None
    phone_consent: bool = False
    linkedin_url: str | None = None
    availability: list[Weekday] = []


class AIAvailability(APIModel):
    """Whether a recording can be turned into text, and whether details can be read from the text, right now. When
    either is false the candidate is offered the manual way first."""

    transcription: bool
    extraction: bool


class LimitsOut(APIModel):
    max_seconds: int
    max_video_bytes: int
    max_audio_bytes: int
    part_bytes: int
    answer_characters: int = ANSWER_LIMIT
    video_types: list[str]
    audio_types: list[str]
    draft_days: int
    recording_days: int


class DraftOut(APIModel):
    id: UUID
    job_id: UUID
    job_title: str
    company: str | None
    status: Literal["open", "submitted"]
    method: Method | None
    revision: int
    consent_version: str | None
    recording_consent: bool
    processing_consent: bool
    answer_text: str | None
    transcript: TranscriptOut | None
    statements: list[StatementOut]
    skills: list[str]
    question: QuestionOut | None
    questions_total: int
    questions_done: int
    answered: list[AnsweredOut]
    processing: Processing
    processing_code: str | None
    processing_message: str | None
    media: list[MediaOut]
    contact: ContactOut
    work_days: list[Weekday]
    can_submit: bool
    missing: list[str]  # what is still needed before submitting, in words
    ai: AIAvailability
    # A local stand-in read this, not a hosted model (development and tests only). Shown wherever it applies.
    fixture: bool
    unsupported: int  # details a model proposed that the answer didn't carry, and so were dropped
    application_id: UUID | None
    expires_at: Timestamp
    updated_at: Timestamp


class IntakeState(APIModel):
    """GET /candidate/jobs/{id}/intake: whether this job can be applied to by describing your experience, and the
    application in progress if there is one."""

    offered: bool  # this job takes applications made this way
    available: bool  # ...and this candidate can start one (they haven't applied yet)
    reason: str | None  # why the job doesn't take them, in words
    job_id: UUID
    job_title: str
    company: str | None
    applied: bool
    withdrawn: bool  # they applied and then withdrew
    application_id: UUID | None
    draft: DraftOut | None
    limits: LimitsOut
    consent_version: str
    ai: AIAvailability
    work_days: list[Weekday]
    profile_examples: int  # how many confirmed examples their career profile would bring in


class StartIn(APIModel):
    """Choosing how to answer. processing_consent is always needed; recording_consent as well for video or voice.
    Agreeing to share a recording with an employer is never asked here: it is asked later, per request."""

    method: Method
    processing_consent: bool
    recording_consent: bool = False
    use_profile: bool = True


class StatementIn(APIModel):
    """One example as the candidate leaves it after reviewing. id: an existing example's; without it, a new one
    they typed in themselves. A field left out keeps its value; null or blank clears it."""

    id: Annotated[str, Field(max_length=20)] | None = None
    include: bool = True
    remove: bool = False  # only an example they added themselves can be removed; others are left out (include)
    fields: dict[str, Annotated[str, Field(max_length=1200)] | None] = {}
    tools: list[Annotated[str, Field(max_length=60)]] | None = Field(default=None, max_length=rules.MAX_TOOLS)

    @field_validator("fields")
    @classmethod
    def _known_fields(cls, value: dict[str, str | None]) -> dict[str, str | None]:
        unknown = [name for name in value if name not in rules.FIELDS]
        if unknown:
            raise ValueError(f"unknown field: {unknown[0]}")
        for name, text in value.items():
            if text is not None and len(text) > rules.LIMITS[name]:
                raise ValueError(f"{name} is too long (at most {rules.LIMITS[name]} characters)")
        url = value.get("artifact_url")
        if url and url.strip() and not url.strip().startswith(("https://", "http://")):
            raise ValueError("a link must start with https://")
        return value


class ContactIn(APIModel):
    phone: Annotated[str, Field(max_length=40)] | None = None
    phone_consent: bool = False
    linkedin_url: Annotated[str, Field(max_length=300)] | None = None
    availability: Annotated[list[Weekday], Field(max_length=7)] = []

    # The same rules as the résumé way of applying (schemas/careers.py).
    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        digits = sum(character.isdigit() for character in value)
        if not _PHONE.match(value) or not 7 <= digits <= 15:
            raise ValueError("enter a phone number, like +1 415 555 0100")
        return value.strip()

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        url = value.strip()
        if not url.startswith(("http://", "https://")):
            url = f"https://{url}"
        if not _LINKEDIN.match(url):
            raise ValueError("enter your LinkedIn profile's address, like https://www.linkedin.com/in/your-name")
        return url

    @field_validator("availability")
    @classmethod
    def _once_each(cls, value: list[Weekday]) -> list[Weekday]:
        return [day for day in Weekday if day in value]  # Monday first, each day once


class DraftUpdate(APIModel):
    """PATCH: any of the parts, with the revision the page last read. 409 stale_draft when another tab saved
    since: the page reloads the draft rather than overwrite it."""

    revision: Annotated[int, Field(ge=1)]
    method: Method | None = None
    recording_consent: bool | None = None
    answer_text: Annotated[str, Field(max_length=ANSWER_LIMIT)] | None = None
    statements: list[StatementIn] | None = Field(default=None, max_length=rules.MAX_STATEMENTS + 8)
    skills: list[Annotated[str, Field(max_length=60)]] | None = Field(default=None, max_length=rules.MAX_SKILLS)
    contact: ContactIn | None = None


class MediaCreate(APIModel):
    kind: MediaKind
    content_type: Annotated[str, Field(min_length=3, max_length=120)]
    bytes: Annotated[int, Field(gt=0)]
    duration_ms: Annotated[int, Field(ge=0, le=3_600_000)]


class ClarificationAnswer(APIModel):
    choice: Literal["answer", "skip", "unknown"]
    answer: Annotated[str, Field(max_length=2000)] | None = None


class SubmitIn(APIModel):
    """Submitting. confirm: they have looked at what will be sent. resume: an optional résumé to send with it."""

    revision: Annotated[int, Field(ge=1)]
    confirm: Literal[True]
    resume: ResumeUpload | None = None


class SubmitResult(APIModel):
    status: Literal["submitted", "already_submitted"]
    application_id: UUID
    job_title: str
    company: str | None = None


# After submitting


class RecordingOut(APIModel):
    """What exists of the candidate's recording, for them. Never where it is."""

    exists: bool
    kinds: list[MediaKind] = []
    media_id: UUID | None = None  # the one they can play back themselves
    duration_ms: int | None = None
    expires_at: Timestamp | None = None
    deleted_at: Timestamp | None = None
    on_hold: bool = False


class AccessRequestOut(APIModel):
    """A hiring team's request to open the recording, as the candidate sees it."""

    id: UUID
    status: Literal["requested", "approved", "declined", "revoked", "expired"]
    requested_at: Timestamp
    requested_by: str | None  # the recruiter's name
    company: str | None
    reason: str | None
    decided_at: Timestamp | None
    expires_at: Timestamp | None
    revoked_at: Timestamp | None


class AccessDecisionIn(APIModel):
    """approve needs sharing_consent: agreeing that this hiring team may play the recording until it expires or
    they take it back. It is a different consent from the one given to record."""

    approve: bool
    sharing_consent: bool = False


class SubmittedAnswerOut(APIModel):
    """One of the employer's questions in an application made by answering them, as the candidate submitted it."""

    id: str
    prompt: str
    transcript: str | None  # what they said, word for word
    answer: str | None  # what was read from it
    edited: str | None  # their own wording, when they changed what was read
    written: str | None  # an answer they wrote, when they asked to write instead of record


class SubmissionOut(APIModel):
    """GET /candidate/applications/{id}/submission: what they submitted, as frozen, and what has happened to their
    recording since."""

    application_id: UUID
    job_title: str
    company: str | None
    guided: bool  # false: an application made with a résumé, which has no submission to show
    version: int | None
    method: Method | None
    submitted_at: Timestamp | None
    source_text: str | None
    statements: list[StatementOut]
    skills: list[str]
    answered: list[AnsweredOut]
    recording: RecordingOut
    access: list[AccessRequestOut]
    withdrawn_at: Timestamp | None
    can_withdraw: bool
    redacted: bool
    fixture: bool
    sharing_consent_version: str
    grant_days: int
    mode: Literal["guided", "questions"] = "guided"
    questions: list[SubmittedAnswerOut] = []


class CareerProfileOut(APIModel):
    """The candidate's own reusable career profile: examples they confirmed in earlier applications. Only they see
    or change it; an employer sees only what a submitted application included."""

    experiences: list[StatementOut]
    skills: list[str]
    revision: int
    updated_at: Timestamp | None


class CareerProfileUpdate(APIModel):
    revision: Annotated[int, Field(ge=1)]
    experiences: list[StatementIn] = Field(default_factory=list, max_length=40)
    skills: list[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=rules.MAX_SKILLS)
