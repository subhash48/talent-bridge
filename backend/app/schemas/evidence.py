"""Evidence-first review of an application in the recruiter workspace. Mirrors frontend/types/evidence.ts.

There is no score, rank or recommendation anywhere here. A criterion has a support level, which says what kind of
material was found for it, and the excerpts it rests on. Nothing here describes how someone speaks, looks or sounds,
and no recording, link or storage key is ever part of a response."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.common import APIModel, Timestamp

SupportLevel = Literal[
    "no_information", "mentioned_only", "described_with_example", "artifact_supplied", "independently_verified"
]
VerificationMethod = Literal["reference", "work_sample", "credential_check", "artifact_review", "other"]
RecordingState = Literal[
    "none", "deleted", "blind", "not_shortlisted", "can_request", "requested", "approved", "declined", "revoked", "expired"
]  # fmt: skip


class EvidenceRow(APIModel):
    """One piece of support for a criterion, and exactly where it comes from."""

    support_level: SupportLevel
    statement: str | None  # what the applicant said or wrote
    context: str | None
    individual_action: str | None  # what they say they did themselves; null when it isn't stated
    tools: list[str]
    outcome: str | None  # what came of it, as stated (it may be a team's result)
    metric: str | None  # how it was measured, as stated
    # Who the passage says did the work. "both": it says what they did and credits a group as well.
    ownership: Literal["individual", "team", "both", "unknown"]
    source_type: str
    source_label: str
    excerpt: str
    span_start: int | None
    span_end: int | None
    document_location: str | None
    t_start_ms: int | None  # where in the recording it was said, when there is one
    t_end_ms: int | None
    candidate_corrected: bool
    unresolved_gaps: list[str]  # in words: what the applicant didn't state
    mapped_by: Literal["rules", "ai"]
    match: str
    self_reported: bool = True  # everything read from an applicant's material is their own account


class VerificationOut(APIModel):
    id: UUID
    method: VerificationMethod
    note: str
    verified_by: str
    verified_at: Timestamp
    revoked_at: Timestamp | None


class CriterionEvidence(APIModel):
    criterion_id: str
    label: str
    importance: str
    # What the material supports, or independently_verified when a reviewer recorded a verification.
    support_level: SupportLevel
    support_label: str
    material_level: SupportLevel  # without the verification
    rows: list[EvidenceRow]
    verifications: list[VerificationOut]
    related: list[str]  # related experience the screening run found: shown for a person to weigh, never support


class FieldView(APIModel):
    value: str | None
    source: str  # answer, clarification, candidate or profile
    source_label: str
    corrected: bool  # the applicant changed what was read
    original: str | None  # what was read before they changed it


class FollowUp(APIModel):
    """A follow-up question the applicant answered. One they skipped isn't listed: the fact is simply not stated."""

    question: str
    answer: str


class StatementView(APIModel):
    """A work example as the applicant described and confirmed it."""

    id: str
    summary: str
    origin: str
    excerpt: str | None  # the passage of their answer it rests on
    span_start: int | None
    span_end: int | None
    t_start_ms: int | None
    t_end_ms: int | None
    fields: dict[str, FieldView]
    tools: list[str]
    tools_corrected: bool
    ownership: Literal["individual", "team", "unknown"]
    ownership_label: str
    claimed_impact: str | None  # the outcome and how it was measured, as stated: self-reported
    gaps: list[str]
    follow_ups: list[FollowUp]


class SourceView(APIModel):
    """What the applicant said, in full: the transcript of their recording or what they typed."""

    kind: Literal["transcript", "typed_answer", "none"]
    text: str
    segments: list[dict[str, object]]
    duration_ms: int | None


class RecordingAccess(APIModel):
    """Where the applicant's recording stands for this hiring team, and why. Never the recording itself."""

    exists: bool
    kind: Literal["video", "audio"] | None
    duration_ms: int | None
    state: RecordingState
    why: str
    can_request: bool
    can_play: bool
    requested_at: Timestamp | None
    expires_at: Timestamp | None


class EvidenceDetail(APIModel):
    application_id: UUID
    job_id: UUID
    job_title: str
    blind_review: bool
    name: str  # "Applicant 7F3A" in blind review
    method: Literal["video", "voice", "text", "resume"]
    submitted_at: Timestamp | None
    submission_version: int | None
    shortlisted: bool
    shortlisted_at: Timestamp | None
    shortlisted_by: str | None
    withdrawn: bool
    guided_offered: bool  # this job takes applications made by describing experience
    screened: bool
    criteria_version: int | None
    current_version: int | None
    stale: bool  # screened against an earlier version of the criteria
    criteria: list[CriterionEvidence]
    statements: list[StatementView]
    skills: list[str]
    source: SourceView
    recording: RecordingAccess
    fixture: bool  # read by a local stand-in, not a hosted model (development and tests only)
    read_by: str | None  # ai, fixture or manual: who read the details out of the answer
    redacted: bool  # retention removed what the applicant said
    levels: dict[str, str]  # the support levels and what each means, for the page's key


class VerificationIn(APIModel):
    """A reviewer's record that they verified a criterion independently of the applicant's own account."""

    method: VerificationMethod
    note: Annotated[str, Field(min_length=10, max_length=1000)]


class AccessRequestIn(APIModel):
    reason: Annotated[str, Field(max_length=300)] | None = None


class GuidedIn(APIModel):
    enabled: bool


class GuidedOut(APIModel):
    available: bool  # switched on for this Hirvello (the rollout flag and private storage)
    enabled: bool  # this job's own switch
    offered: bool  # both: applicants to this job can apply this way now
    criteria_approved: bool


class CompareCell(APIModel):
    support_level: SupportLevel
    support_label: str
    excerpt: str | None
    ownership: Literal["individual", "team", "both", "unknown"] | None
    gaps: list[str]


class CompareApplicant(APIModel):
    application_id: UUID
    name: str
    method: str
    shortlisted: bool
    stale: bool
    cells: dict[str, CompareCell]  # by criterion id


class CompareCriterion(APIModel):
    criterion_id: str
    label: str
    importance: str


class CompareOut(APIModel):
    """Up to four applicants to one job, side by side, criterion by criterion. In the order asked for: never ranked."""

    job_id: UUID
    job_title: str
    blind_review: bool
    criteria: list[CompareCriterion]
    applicants: list[CompareApplicant]
    levels: dict[str, str]
