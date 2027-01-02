"""Applying on video to an employer's questions (migration 033, services/video_apply), for the candidate (signed in
or a guest) and for the employer reading the result. Mirrors frontend/types/video-application.ts.

Nothing here carries a storage key, a link to a recording, or anything about how well someone did: an answer is
what they said, what was read from it (each item quoted from what they said), and what they changed themselves."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import EmailStr, Field, field_validator

from app.core.enums import Gender, RaceEthnicity, VeteranStatus, Weekday
from app.schemas.careers import _PHONE
from app.schemas.common import APIModel, Timestamp
from app.schemas.intake import AIAvailability, MediaOut, SegmentOut

Method = Literal["video", "voice", "text"]
Processing = Literal["idle", "transcribing", "extracting", "ready", "needs_input", "failed"]
Addresses = Literal["yes", "partly", "no"]
FactKind = Literal["skill", "experience", "qualification", "availability", "other"]
Accommodation = Literal["more_time", "camera_off", "written", "other"]
Status = Literal["evidence_provided", "partial_evidence", "not_mentioned", "requires_clarification"]
WRITTEN_LIMIT = 2000
EDIT_LIMIT = 2000


def _phone(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    digits = sum(character.isdigit() for character in value)
    if not _PHONE.match(value) or not 7 <= digits <= 15:
        raise ValueError("enter a phone number, like +1 415 555 0100")
    return value


Name = Annotated[str, Field(min_length=1, max_length=100)]


def _name(value: str | None, which: str) -> str | None:
    if value is None:
        return None
    name = " ".join(value.split())
    if not name:
        raise ValueError(f"enter your {which} name")
    return name


class QuestionPreview(APIModel):
    id: str
    prompt: str
    required: bool
    position: int


class VideoLimits(APIModel):
    """`answer_seconds`: the most one answer may run (more with the more-time accommodation)."""

    answer_seconds: int
    more_time_seconds: int
    countdown_seconds: int
    max_video_bytes: int
    max_audio_bytes: int
    part_bytes: int
    video_types: list[str]
    audio_types: list[str]
    draft_days: int
    recording_days: int


class Applicant(APIModel):
    full_name: str
    first_name: str | None = None
    last_name: str | None = None
    email: str
    phone: str | None = None


class QuoteOut(APIModel):
    """An exact passage of what they said, where it is in the text, and when in the recording."""

    text: str
    start: int
    end: int
    start_ms: int | None = None
    end_ms: int | None = None


class TranscriptOut(APIModel):
    text: str
    segments: list[SegmentOut]
    duration_ms: int | None = None
    language: str | None = None


class FactOut(APIModel):
    id: str
    kind: FactKind
    value: str
    quote: QuoteOut
    removed: bool = False


class ExtractedOut(APIModel):
    """Read from the transcript by a model and checked against it: `answer` only where the transcript carries it,
    every fact with its exact quote. `addresses`: whether the answer takes up the question at all. `missing`: what
    the question asked that the answer doesn't say."""

    answer: str | None
    quote: QuoteOut | None
    addresses: Addresses
    missing: list[str] = []
    facts: list[FactOut] = []
    unsupported: int = 0


class EditOut(APIModel):
    """What the candidate wrote over the extracted answer. `material`: it says something the recording doesn't, so it
    is shown as a candidate-provided clarification, never as a quote."""

    text: str
    material: bool
    at: Timestamp


class AnswerOut(APIModel):
    id: str
    prompt: str
    required: bool
    position: int
    media: list[MediaOut] = []
    duration_ms: int | None = None
    processing: Processing = "idle"
    processing_code: str | None = None
    processing_message: str | None = None
    transcript: TranscriptOut | None = None
    extracted: ExtractedOut | None = None
    edited: EditOut | None = None
    written: str | None = None
    answered: bool = False


class AccommodationOut(APIModel):
    types: list[Accommodation]
    note: str | None = None
    requested_at: Timestamp | None = None


class ContactOut(APIModel):
    full_name: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    availability: list[Weekday] = []


class VideoDraftOut(APIModel):
    id: UUID
    job_id: UUID
    job_title: str
    company: str | None
    status: Literal["open", "submitted"]
    revision: int
    method: Method
    guest: bool
    consent_version: str | None
    recording_consent: bool
    processing_consent: bool
    contact: ContactOut
    question_version: int
    questions: list[AnswerOut]
    limits: VideoLimits
    accommodation: AccommodationOut | None = None
    work_days: list[Weekday] = []
    missing: list[str] = []
    can_submit: bool = False
    ai: AIAvailability
    application_id: UUID | None = None
    expires_at: Timestamp
    updated_at: Timestamp


class VideoState(APIModel):
    """Whether this job takes video applications, the questions applicants answer, and (signed in) the application
    in progress. The questions are shown before anything is recorded."""

    offered: bool
    job_id: UUID
    job_title: str
    company: str
    questions: list[QuestionPreview] = []
    limits: VideoLimits
    consent_version: str
    work_days: list[Weekday] = []
    applicant: Applicant | None = None
    applied: bool = False
    application_id: UUID | None = None
    draft: VideoDraftOut | None = None


class AccommodationIn(APIModel):
    """Empty `types`: no accommodation (back to the standard video application)."""

    types: Annotated[list[Accommodation], Field(max_length=4)] = []
    note: Annotated[str, Field(max_length=1000)] | None = None


class StartIn(APIModel):
    """Starting, signed in: the name and email are the account's. Agreeing to how the answers are used, and to being
    recorded, are separate and both needed for the standard video application. `accommodation`: an adjustment asked
    for from the start; with written answers, nothing is recorded and no consent to recording is needed."""

    processing_consent: bool = False
    recording_consent: bool = False
    phone: str
    availability: Annotated[list[Weekday], Field(max_length=7)] = []
    accommodation: AccommodationIn | None = None

    @field_validator("phone")
    @classmethod
    def _check_phone(cls, value: str | None) -> str | None:
        return _phone(value)


class GuestStartIn(StartIn):
    """Starting without an account: who the application is from. The candidate portal link goes to this email once
    it is sent."""

    first_name: Name
    last_name: Name
    email: EmailStr

    @field_validator("email")
    @classmethod
    def _lowercase(cls, value: str) -> str:
        return value.lower()

    @field_validator("first_name")
    @classmethod
    def _first(cls, value: str) -> str | None:
        return _name(value, "first")

    @field_validator("last_name")
    @classmethod
    def _last(cls, value: str) -> str | None:
        return _name(value, "last")


class GuestStartOut(APIModel):
    """`token` is shown once and opens this one application from this browser (X-Application-Token). Keep it in the
    tab; it isn't a password and opens nothing else."""

    draft: VideoDraftOut
    token: str


class AnswerPatch(APIModel):
    id: Annotated[str, Field(max_length=8)]
    # Their own wording of the answer; clear_edit puts the extracted one back.
    edited_text: Annotated[str, Field(max_length=EDIT_LIMIT)] | None = None
    clear_edit: bool = False
    remove_facts: Annotated[list[Annotated[str, Field(max_length=8)]], Field(max_length=40)] = []
    restore_facts: Annotated[list[Annotated[str, Field(max_length=8)]], Field(max_length=40)] = []
    # Only with the written-answers accommodation.
    written: Annotated[str, Field(max_length=WRITTEN_LIMIT)] | None = None


class DraftPatch(APIModel):
    """A guest's name can change while they apply (signed in, it is the account's); the email can't."""

    revision: int
    first_name: Name | None = None
    last_name: Name | None = None
    phone: str | None = None
    availability: Annotated[list[Weekday], Field(max_length=7)] | None = None
    answers: Annotated[list[AnswerPatch], Field(max_length=20)] = []
    accommodation: AccommodationIn | None = None
    recording_consent: bool | None = None

    @field_validator("phone")
    @classmethod
    def _check_phone(cls, value: str | None) -> str | None:
        return _phone(value)

    @field_validator("first_name")
    @classmethod
    def _first(cls, value: str | None) -> str | None:
        return _name(value, "first")

    @field_validator("last_name")
    @classmethod
    def _last(cls, value: str | None) -> str | None:
        return _name(value, "last")


class SelfIdentificationIn(APIModel):
    """Voluntary, every answer optional, each with its own "prefer not to say". Kept with the candidate's own
    demographic answers (migration 034), never with the application: the employer never sees them, and nothing that
    reads, orders or describes an applicant uses them."""

    gender: Gender | None = None
    veteran_status: VeteranStatus | None = None
    race_ethnicity: RaceEthnicity | None = None


class SubmitIn(APIModel):
    """`confirmed`: they checked their answers; `terms_accepted`: they agree to the terms and the privacy policy. Both
    are needed (the page asks for them in one tick)."""

    revision: int
    confirmed: bool = False
    terms_accepted: bool = False
    self_identification: SelfIdentificationIn | None = None


class SubmitOut(APIModel):
    """status submitted, or already_submitted (sending again changed nothing). portal_link: a guest's way into the
    candidate portal, as the résumé form's (schemas/careers.ApplicationResult)."""

    status: Literal["submitted", "already_submitted"]
    application_id: UUID | None = None
    job_title: str
    company: str | None = None
    portal_link: Literal["invitation_sent", "sign_in_link_sent", "unavailable"] | None = None
    email: str | None = None


# The employer's side


class EvidenceExcerpt(APIModel):
    question_id: str
    text: str
    start_ms: int | None = None
    end_ms: int | None = None


class QuestionEvidence(APIModel):
    """One question, as the hiring team reads it without watching anything. `answer` is the structured answer and
    `answer_source` whose words it is: ai_extracted (read from the transcript, every part of it in it), transcript
    (nothing was read; the transcript itself), written (an accommodation's written answer) or none."""

    id: str
    prompt: str
    required: bool
    position: int
    status: Status
    status_reason: str
    answer: str | None = None
    answer_source: Literal["ai_extracted", "transcript", "written", "none"] = "none"
    excerpt: EvidenceExcerpt | None = None
    facts: list[FactOut] = []
    missing: list[str] = []
    clarification: str | None = None
    clarification_material: bool = False
    transcript: TranscriptOut | None = None
    media_id: UUID | None = None
    media_kind: Literal["video", "audio"] | None = None
    duration_ms: int | None = None


class RequirementEvidence(APIModel):
    requirement: str
    status: Status
    status_reason: str
    excerpt: EvidenceExcerpt | None = None
    clarification: str | None = None


class RecordingAccess(APIModel):
    """Whether the team may play the recordings right now, and why, in words (services/intake/access.py)."""

    state: str
    why: str
    can_request: bool
    can_play: bool
    expires_at: Timestamp | None = None


class VideoAnswersOut(APIModel):
    application_id: UUID
    job_id: UUID
    question_version: int
    method: Method
    submitted_at: Timestamp
    shortlisted: bool
    accommodation: AccommodationOut | None = None
    questions: list[QuestionEvidence]
    requirements: list[RequirementEvidence] = []
    recording: RecordingAccess
    notice: str
    redacted: bool = False
