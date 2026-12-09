"""Hirvello Gigs (/gigs public, /candidate/gigs and gig-responses for signed-in people). Mirrors frontend/types/gigs.ts.

A person is shown to others by first name and last initial ("Priya S."), with when they joined and that their
email is verified. Never an email address, phone number or street address: people talk through Hirvello
messages until they choose to share more themselves.
"""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.common import APIModel, Timestamp

Category = Literal[
    "tutoring",
    "academic",
    "sports_coaching",
    "language",
    "fitness",
    "design",
    "video",
    "web",
    "admin",
    "part_time",
    "other",
]
Mode = Literal["remote", "in_person", "either"]
Unit = Literal["hour", "session", "week", "month", "fixed"]
Recurrence = Literal["one_time", "recurring"]
Contact = Literal["in_app", "video_call", "phone_after_agreement"]
GigStatus = Literal["draft", "published", "under_review", "closed", "removed"]
ResponseStatus = Literal["submitted", "shortlisted", "selected", "declined", "withdrawn"]

CATEGORY_LABELS: dict[str, str] = {
    "tutoring": "Tutoring",
    "academic": "Academic help",
    "sports_coaching": "Sports coaching",
    "language": "Language lessons",
    "fitness": "Personal training",
    "design": "Graphic design",
    "video": "Video editing",
    "web": "Website development",
    "admin": "Administrative help",
    "part_time": "Part-time help",
    "other": "Other",
}


class GigFields(APIModel):
    """What a request says. Every field but the title, category and description is optional."""

    title: Annotated[str, Field(min_length=3, max_length=120)]
    category: Category
    description: Annotated[str, Field(min_length=20, max_length=4000)]
    mode: Mode = "remote"
    location: Annotated[str, Field(max_length=120)] | None = None
    budget_min: Annotated[int, Field(ge=0, le=100_000)] | None = None
    budget_max: Annotated[int, Field(ge=0, le=100_000)] | None = None
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")] = "USD"
    payment_unit: Unit = "hour"
    recurrence: Recurrence = "one_time"
    sessions_per_week: Annotated[int, Field(ge=1, le=14)] | None = None
    duration: Annotated[str, Field(max_length=120)] | None = None
    schedule: Annotated[str, Field(max_length=200)] | None = None
    skills: list[Annotated[str, Field(min_length=1, max_length=40)]] = Field(default_factory=list, max_length=10)
    contact_preference: Contact = "in_app"
    deadline: date | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "GigFields":
        if self.budget_min is not None and self.budget_max is not None and self.budget_min > self.budget_max:
            raise ValueError("the lowest budget can't be more than the highest")
        if self.mode in ("in_person", "either") and not (self.location and self.location.strip()):
            raise ValueError("say roughly where (a town or neighbourhood) for in-person work")
        return self


class GigCreate(GigFields):
    pass


class GigUpdate(APIModel):
    """Changes to a draft or a published request. A change is checked like a new request."""

    title: Annotated[str, Field(min_length=3, max_length=120)] | None = None
    category: Category | None = None
    description: Annotated[str, Field(min_length=20, max_length=4000)] | None = None
    mode: Mode | None = None
    location: Annotated[str, Field(max_length=120)] | None = None
    budget_min: Annotated[int, Field(ge=0, le=100_000)] | None = None
    budget_max: Annotated[int, Field(ge=0, le=100_000)] | None = None
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")] | None = None
    payment_unit: Unit | None = None
    recurrence: Recurrence | None = None
    sessions_per_week: Annotated[int, Field(ge=1, le=14)] | None = None
    duration: Annotated[str, Field(max_length=120)] | None = None
    schedule: Annotated[str, Field(max_length=200)] | None = None
    skills: list[Annotated[str, Field(min_length=1, max_length=40)]] | None = Field(default=None, max_length=10)
    contact_preference: Contact | None = None
    deadline: date | None = None


class Person(APIModel):
    """How Hirvello shows one person to another: never contact details."""

    display_name: str  # "Priya S."
    member_since: Timestamp
    email_verified: bool
    headline: str | None = None
    skills: list[str] = []


class GigSummary(APIModel):
    id: UUID
    title: str
    category: Category
    category_label: str
    mode: Mode
    location: str | None
    budget_min: int | None
    budget_max: int | None
    currency: str
    payment_unit: Unit
    recurrence: Recurrence
    sessions_per_week: int | None
    schedule: str | None
    skills: list[str]
    deadline: date | None
    published_at: Timestamp | None
    status: GigStatus
    owner: Person
    excerpt: str


class GigDetail(GigSummary):
    description: str
    duration: str | None
    contact_preference: Contact
    response_count: int | None = None  # the owner sees it
    is_owner: bool = False
    my_response_id: UUID | None = None  # the signed-in viewer's own response, if any
    saved: bool = False
    moderation_note: str | None = None  # the owner sees why a request is under review


class GigPage(APIModel):
    items: list[GigSummary]
    total: int
    limit: int
    offset: int


class GigQuery(APIModel):
    q: Annotated[str, Field(max_length=100)] | None = None
    category: Category | None = None
    mode: Literal["remote", "in_person"] | None = None
    location: Annotated[str, Field(max_length=100)] | None = None
    budget_min: Annotated[int, Field(ge=0, le=100_000)] | None = None
    payment_unit: Unit | None = None
    recurrence: Recurrence | None = None
    limit: Annotated[int, Field(ge=1, le=50)] = 20
    offset: Annotated[int, Field(ge=0)] = 0

    @field_validator("q", "location", mode="before")
    @classmethod
    def _blank(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value


class GigDraftRequest(APIModel):
    text: Annotated[str, Field(min_length=10, max_length=1000)]


class GigDraft(APIModel):
    """A request drafted from someone's own words, for them to review. Nothing is posted until they publish."""

    fields: GigFields | None
    problems: list[str]  # why it can't be posted as it is (a restricted service, contact details in the text...)
    generator: Literal["ai", "rules"]


class PolicyResult(APIModel):
    allowed: bool
    problems: list[str]
    needs_review: bool = False


class ResponseCreate(APIModel):
    message: Annotated[str, Field(min_length=10, max_length=2000)]
    proposed_rate: Annotated[str, Field(max_length=80)] | None = None
    availability: Annotated[str, Field(max_length=200)] | None = None


class ResponseOut(APIModel):
    id: UUID
    gig_id: UUID
    gig_title: str
    status: ResponseStatus
    message: str
    proposed_rate: str | None
    availability: str | None
    created_at: Timestamp
    updated_at: Timestamp
    responder: Person | None = None  # shown to the requester
    requester: Person | None = None  # shown to the responder
    unread: int = 0
    blocked: bool = False  # one of the two has blocked the other


class ResponseStatusIn(APIModel):
    status: Literal["shortlisted", "selected", "declined"]


class MessageIn(APIModel):
    body: Annotated[str, Field(min_length=1, max_length=2000)]


class MessageOut(APIModel):
    id: UUID
    mine: bool
    body: str
    created_at: Timestamp


class Thread(APIModel):
    response: ResponseOut
    messages: list[MessageOut]
    can_send: bool
    note: str | None = None


class CloseIn(APIModel):
    reason: Literal["filled", "no_longer_needed", "other"] = "filled"


class ReportIn(APIModel):
    gig_id: UUID | None = None
    response_id: UUID | None = None
    reason: Literal["spam", "scam", "inappropriate", "unsafe", "other"]
    details: Annotated[str, Field(max_length=1000)] | None = None

    @model_validator(mode="after")
    def _one(self) -> "ReportIn":
        if (self.gig_id is None) == (self.response_id is None):
            raise ValueError("report either a request or a response")
        return self


class BlockIn(APIModel):
    response_id: UUID  # block the other person in this conversation


class BlockOut(APIModel):
    id: UUID
    display_name: str
    created_at: Timestamp
