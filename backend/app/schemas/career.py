"""The candidate's own career workspace (/candidate/resumes, saved-jobs, job-views, alerts, tracker): what they
keep for themselves. Mirrors frontend/types/career.ts."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.core.enums import ApplicationBucket, ResumePurpose, TrackedStatus
from app.schemas.careers import JobBoardQuery
from app.schemas.common import APIModel, Timestamp
from app.schemas.demo import CareerJobSummary, ResumeUpload

JobOrigin = Literal["hirvello", "career_site"]
Label = Annotated[str, Field(min_length=1, max_length=100)]


# Résumés


class PortalResume(APIModel):
    """One of the candidate's résumés: in their own library (private, for the Career Copilot), or sent with an
    application (that employer's copy, which the candidate can read but not delete)."""

    id: UUID
    purpose: ResumePurpose
    label: str | None = None
    file_name: str
    content_type: str
    size_bytes: int
    readable: bool  # its text could be read (PDF and DOCX); the Career Copilot needs that
    created_at: Timestamp
    sent_to: str | None = None  # "Encord, Product Designer" for one sent with an application


class ResumeCreate(APIModel):
    label: Label | None = None
    resume: ResumeUpload


class ResumeUpdate(APIModel):
    label: Label


# Saved and recently viewed jobs


class JobRef(APIModel):
    job_id: UUID
    origin: JobOrigin = "hirvello"


class SavedJobItem(APIModel):
    job_id: UUID
    origin: JobOrigin
    saved_at: Timestamp
    # The job as the board shows it, or None once it has left the board (closed, expired, no longer listed).
    job: CareerJobSummary | None = None


# Alerts


class AlertQuery(APIModel):
    """The job board's filters an alert watches (the same as GET /careers/search, without paging)."""

    q: Annotated[str, Field(max_length=100)] | None = None
    location: Annotated[str, Field(max_length=100)] | None = None
    arrangement: list[Literal["onsite", "hybrid", "remote"]] = []
    type: list[Literal["full_time", "part_time", "contract", "internship"]] = []
    salary: Annotated[str, Field(pattern=r"^(listed|\d{1,8})$")] | None = None
    source: Literal["recruiter", "small_business", "career_sites"] | None = None

    def board_query(self, limit: int = 50) -> JobBoardQuery:
        return JobBoardQuery.model_validate({**self.model_dump(exclude_none=True), "limit": limit})


class AlertCreate(APIModel):
    name: Label
    query: AlertQuery

    @field_validator("query")
    @classmethod
    def _something(cls, value: AlertQuery) -> AlertQuery:
        if not any(value.model_dump(exclude_none=True, exclude_defaults=True).values()):
            raise ValueError("choose at least one search word or filter, or every new job would match")
        return value


class AlertUpdate(APIModel):
    name: Label | None = None
    active: bool | None = None


class JobAlertItem(APIModel):
    id: UUID
    name: str
    query: AlertQuery
    active: bool
    last_checked_at: Timestamp
    created_at: Timestamp
    new_matches: int  # jobs posted since last_checked_at that match (in-app; nothing is emailed)
    latest: list[CareerJobSummary] = []  # up to three of them, newest first


# The application tracker


def _https_url(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    if not value.strip().startswith("https://"):
        raise ValueError("enter the job's https:// address")
    return value.strip()


class TrackedCreate(APIModel):
    company: Annotated[str, Field(min_length=1, max_length=200)]
    title: Annotated[str, Field(min_length=1, max_length=200)]
    url: Annotated[str, Field(max_length=2000)] | None = None
    status: TrackedStatus = TrackedStatus.APPLIED
    applied_on: date | None = None
    interview_at: Timestamp | None = None
    next_action: Annotated[str, Field(max_length=300)] | None = None
    next_action_on: date | None = None
    follow_up_on: date | None = None
    notes: Annotated[str, Field(max_length=4000)] | None = None
    job: JobRef | None = None  # the board's job it's about, if any

    @field_validator("url")
    @classmethod
    def _https(cls, value: str | None) -> str | None:
        return _https_url(value)


class TrackedUpdate(APIModel):
    company: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    title: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    url: Annotated[str, Field(max_length=2000)] | None = None
    status: TrackedStatus | None = None
    applied_on: date | None = None
    interview_at: Timestamp | None = None
    next_action: Annotated[str, Field(max_length=300)] | None = None
    next_action_on: date | None = None
    follow_up_on: date | None = None
    notes: Annotated[str, Field(max_length=4000)] | None = None

    @field_validator("url")
    @classmethod
    def _https(cls, value: str | None) -> str | None:
        return _https_url(value)


class TrackedItem(APIModel):
    """An application the candidate recorded themselves. status is their own note, never the employer's."""

    id: UUID
    company: str
    title: str
    url: str | None
    status: TrackedStatus
    applied_on: date | None
    interview_at: Timestamp | None
    next_action: str | None
    next_action_on: date | None
    follow_up_on: date | None
    notes: str | None
    job_id: UUID | None = None
    origin: JobOrigin | None = None
    created_at: Timestamp
    updated_at: Timestamp
    status_source: Literal["you"] = "you"


class HirvelloTracked(APIModel):
    """An application made on Hirvello: its stage is the employer's, as they record it."""

    application_id: UUID
    company: str
    title: str
    stage_label: str
    status: ApplicationBucket
    applied_at: Timestamp
    updated_at: Timestamp
    next_interview_at: Timestamp | None = None
    status_source: Literal["employer"] = "employer"


class Tracker(APIModel):
    hirvello: list[HirvelloTracked]
    recorded: list[TrackedItem]
    reminders: list[str]  # "Follow up with Acme today", from the candidate's own dates
