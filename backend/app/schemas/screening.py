"""Evidence-first screening in the recruiter workspace, and what a candidate sees of it. Mirrors
frontend/types/screening.ts. There is no score anywhere: a criterion has a status and its evidence."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.core.enums import ApplicationStage, Weekday
from app.schemas.common import APIModel, Timestamp

Status = Literal["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"]
Decision = Literal["advance", "hold", "decline"]
PAGE_SIZES = (5, 10, 20)


class CriterionIn(APIModel):
    """One criterion as a recruiter writes or approves it."""

    label: Annotated[str, Field(min_length=1, max_length=200)]
    importance: Literal["required", "preferred"] = "required"
    terms: list[Annotated[str, Field(min_length=1, max_length=80)]] = Field(default_factory=list, max_length=8)
    min_years: Annotated[int, Field(ge=0, le=40)] | None = None
    category: Literal["skill", "experience", "education", "certification", "other"] = "skill"
    alternatives: bool = False
    legal: bool = False
    notes: Annotated[str, Field(max_length=500)] = ""
    id: str | None = None  # kept when editing a criterion, so its history follows it


class ScreeningSettings(APIModel):
    """The configurable rules. The others (evidence only, no keyword rejection, gap neutrality, people decide,
    audit) always apply."""

    equivalents: bool = True  # rule 2
    projects: bool = True  # rule 3
    listed_counts: bool = True  # rule 5
    candidate_visibility: bool = True  # candidates may see what screening read and correct it (rule 14)


class CriteriaVersionIn(APIModel):
    criteria: list[CriterionIn] = Field(min_length=1, max_length=25)
    settings: ScreeningSettings = ScreeningSettings()
    reason: Annotated[str, Field(min_length=1, max_length=500)]


class CriterionOut(APIModel):
    id: str
    label: str
    importance: Literal["required", "preferred"]
    terms: list[str]
    min_years: int | None
    category: str
    alternatives: bool
    legal: bool
    notes: str


class CriteriaVersionOut(APIModel):
    id: UUID
    version: int
    criteria: list[CriterionOut]
    settings: ScreeningSettings
    reason: str
    created_by: str | None
    created_at: Timestamp


class CriteriaState(APIModel):
    """A job's criteria: the current approved version (null until one is approved), every earlier version, and a
    draft read from the job's own requirements for the recruiter to review."""

    job_id: UUID
    job_title: str
    blind_review: bool
    current: CriteriaVersionOut | None
    history: list[CriteriaVersionOut]
    draft: list[CriterionOut]
    refused: list[dict[str, str]]  # requirement lines that aren't job-related criteria, and why


class EvidenceOut(APIModel):
    quote: str
    source: str
    section: str
    context: str
    context_label: str
    term: str
    match: str
    entry: str | None = None
    dates: str | None = None
    related_to: str | None = None
    note: str | None = None


class CriterionResult(APIModel):
    criterion_id: str
    label: str
    importance: str
    status: Status
    explanation: str
    years_shown: float | None = None
    strongest_context: str | None = None
    evidence: list[EvidenceOut] = []
    override: Status | None = None  # a reviewer's status, if they changed it
    override_note: str | None = None


class QueueItem(APIModel):
    application_id: UUID
    name: str  # "Applicant 7F3A" in blind review
    headline: str | None
    stage: ApplicationStage
    applied_at: Timestamp
    assigned_to: UUID | None
    assigned_name: str | None
    review_flag: str | None
    screened: bool
    stale: bool  # screened against an earlier criteria version
    criteria: list[CriterionResult]
    decision: Decision | None
    open_clarifications: int
    pending_submissions: int
    conflicts: int
    # Evidence-first review (migration 032). The defaults are what an application made with a résumé has.
    shortlisted: bool = False  # a person's decision; nothing else sets it
    method: Literal["resume", "video", "voice", "text"] = "resume"  # how the application was made
    # Criterion id -> no_information, mentioned_only, described_with_example, artifact_supplied or
    # independently_verified: the kind of support, never an amount.
    support: dict[str, str] = {}
    has_recording: bool = False  # one exists; whether it can be opened is the application's own answer


class QueuePage(APIModel):
    items: list[QueueItem]
    total: int
    page: int
    page_size: int
    blind_review: bool
    criteria_version: int | None
    explanation: list[str]  # what the filters do, in words
    order: str
    support_levels: dict[str, str] = {}  # each support level in words
    guided_offered: bool = False  # this job takes applications made by describing your experience


class QueueQuery(APIModel):
    """Filters, all optional and combined with AND. evidenced: criterion ids the résumé must show (fully or in
    part). missing: criterion ids it must not show. described: criterion ids the applicant described an example
    for (or supplied an artifact, or a reviewer verified). shortlisted: only the people on the shortlist.
    Sizes 5, 10 or 20."""

    stage: list[ApplicationStage] = []
    evidenced: list[str] = []
    missing: list[str] = []
    described: list[str] = []
    shortlisted: bool = False
    unreviewed: bool = False
    has_conflicts: bool = False
    flagged: bool = False
    assigned: Literal["me", "none", "anyone"] | None = None
    applied_after: date | None = None
    applied_before: date | None = None
    available: list[Weekday] = []
    location: Annotated[str, Field(max_length=100)] | None = None
    q: Annotated[str, Field(max_length=100)] | None = None
    order: Literal["applied", "criteria_shown"] = "applied"
    page_size: int = 10
    page: Annotated[int, Field(ge=1, le=1000)] = 1

    @field_validator("page_size")
    @classmethod
    def _size(cls, value: int) -> int:
        if value not in PAGE_SIZES:
            raise ValueError("show 5, 10 or 20 at a time")
        return value


class ReviewOut(APIModel):
    id: UUID
    kind: Literal["override", "note", "decision"]
    criterion_id: str | None
    status: Status | None
    decision: Decision | None
    note: str
    reviewer: str | None
    created_at: Timestamp


class ClarificationOut(APIModel):
    id: UUID
    criterion_id: str | None
    question: str
    asked_by: str | None = None
    asked_at: Timestamp
    answer: str | None
    answered_at: Timestamp | None
    status: Literal["open", "answered", "withdrawn"]


class SubmissionOut(APIModel):
    id: UUID
    kind: Literal["correction", "additional"]
    criterion_id: str | None
    content: str
    status: Literal["pending", "accepted", "declined"]
    review_note: str | None
    reviewed_at: Timestamp | None
    created_at: Timestamp


class AuditOut(APIModel):
    action: str
    actor_role: str
    actor: str | None
    details: dict[str, object]
    created_at: Timestamp


class RunOut(APIModel):
    id: UUID
    criteria_version: int
    parser_version: str
    model: str
    unsupported_claims: int
    created_at: Timestamp
    sources: list[dict[str, object]]


class ScreeningDetail(APIModel):
    application_id: UUID
    job_id: UUID
    job_title: str
    blind_review: bool
    name: str
    email: str | None
    phone: str | None
    location: str | None
    headline: str | None
    stage: ApplicationStage
    applied_at: Timestamp
    availability: list[Weekday]
    assigned_to: UUID | None
    review_flag: str | None
    resume_text: str | None  # redacted in blind review
    experience_note: str | None
    criteria_version: int | None
    current_version: int | None
    results: list[CriterionResult]
    timeline: dict[str, object]
    conflicts: list[dict[str, object]]
    runs: list[RunOut]
    reviews: list[ReviewOut]
    clarifications: list[ClarificationOut]
    submissions: list[SubmissionOut]
    audit: list[AuditOut]


class ReviewIn(APIModel):
    kind: Literal["override", "note", "decision"]
    criterion_id: str | None = None
    status: Status | None = None
    decision: Decision | None = None
    note: Annotated[str, Field(min_length=1, max_length=2000)]


class ClarificationIn(APIModel):
    question: Annotated[str, Field(min_length=5, max_length=1000)]
    criterion_id: str | None = None


class SubmissionReviewIn(APIModel):
    accept: bool
    note: Annotated[str, Field(max_length=1000)] | None = None


class AssignmentIn(APIModel):
    assigned_to: UUID | None


class FlagIn(APIModel):
    flag: Annotated[str, Field(min_length=1, max_length=300)] | None


class BlindIn(APIModel):
    blind_review: bool


class Identity(APIModel):
    name: str
    email: str
    phone: str | None
    location: str | None


class Teammate(APIModel):
    id: UUID
    name: str


# What the candidate sees


class CandidateCriterion(APIModel):
    criterion_id: str
    label: str
    found: list[str]  # the passages read from their résumé or accepted material
    shown: bool


class CandidateScreening(APIModel):
    """What the hiring team's screening read from the candidate's material, with questions for them and their
    corrections. Never statuses beyond found / not found, reviewers' notes, overrides or decisions."""

    application_id: UUID
    visible: bool  # the employer lets candidates see this
    criteria: list[CandidateCriterion]
    clarifications: list[ClarificationOut]
    submissions: list[SubmissionOut]


class AnswerIn(APIModel):
    answer: Annotated[str, Field(min_length=1, max_length=4000)]


class SubmissionIn(APIModel):
    kind: Literal["correction", "additional"]
    criterion_id: str | None = None
    content: Annotated[str, Field(min_length=10, max_length=4000)]
