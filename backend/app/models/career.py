"""A candidate's own career workspace (migration 025): saved and recently viewed jobs, alerts, Career Copilot
documents and projects, and applications they track themselves. All of it is the candidate's alone: no employer
query ever reads these tables, and the candidate portal only ever reads the signed-in candidate's rows."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.enums import CopilotDocumentKind, ProjectStatus, TrackedStatus
from app.models.base import Base, JSONType, Timestamps, UUIDPrimaryKey, text_enum, utcnow


class _JobRef:
    """A Hirvello job or one from an employer's careers site (exactly one, for saved and viewed jobs)."""

    job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    external_job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("external_jobs.id", ondelete="CASCADE"))


class _OptionalJobRef:
    """A job the row was made for, if any. Deleting the job keeps the row."""

    job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("jobs.id", ondelete="SET NULL"))
    external_job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("external_jobs.id", ondelete="SET NULL"))


class SavedJob(UUIDPrimaryKey, _JobRef, Base):
    __tablename__ = "saved_jobs"
    __table_args__ = (UniqueConstraint("candidate_id", "job_id"), UniqueConstraint("candidate_id", "external_job_id"))

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class JobView(UUIDPrimaryKey, _JobRef, Base):
    __tablename__ = "job_views"
    __table_args__ = (
        UniqueConstraint("candidate_id", "job_id"),
        UniqueConstraint("candidate_id", "external_job_id"),
        Index("job_views_recent_idx", "candidate_id", "viewed_at"),
    )

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    viewed_at: Mapped[datetime] = mapped_column(default=utcnow)


class JobAlert(UUIDPrimaryKey, Base):
    """A saved search. Its new matches (jobs posted since last_checked_at) show in the candidate's notifications."""

    __tablename__ = "job_alerts"
    __table_args__ = (Index("job_alerts_candidate_idx", "candidate_id"),)

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    query: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)  # the job board's filters
    active: Mapped[bool] = mapped_column(default=True)
    last_checked_at: Mapped[datetime] = mapped_column(default=utcnow)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class CopilotDocument(UUIDPrimaryKey, _OptionalJobRef, Timestamps, Base):
    """An outreach email, LinkedIn note, follow-up, cover letter or introduction the candidate saved. Nothing is
    ever sent from here: the candidate copies it and sends it themselves."""

    __tablename__ = "copilot_documents"
    __table_args__ = (Index("copilot_documents_candidate_idx", "candidate_id", "updated_at"),)

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    kind: Mapped[CopilotDocumentKind] = mapped_column(text_enum(CopilotDocumentKind))
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)


class CareerProject(UUIDPrimaryKey, _OptionalJobRef, Timestamps, Base):
    """A portfolio project plan and the candidate's progress on it. A plan is never a completed achievement:
    only the candidate marks steps and the project done."""

    __tablename__ = "career_projects"
    __table_args__ = (Index("career_projects_candidate_idx", "candidate_id", "updated_at"),)

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text)
    plan: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    status: Mapped[ProjectStatus] = mapped_column(text_enum(ProjectStatus), default=ProjectStatus.SAVED)
    steps_done: Mapped[list[int]] = mapped_column(JSONType, default=list)
    notes: Mapped[str | None] = mapped_column(Text)


class TrackedApplication(UUIDPrimaryKey, _OptionalJobRef, Timestamps, Base):
    """An application the candidate made somewhere else and records here. Its status is the candidate's own note,
    never an employer's: only applications made on Hirvello show an employer's updates."""

    __tablename__ = "tracked_applications"
    __table_args__ = (Index("tracked_applications_candidate_idx", "candidate_id", "updated_at"),)

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    company: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[TrackedStatus] = mapped_column(text_enum(TrackedStatus), default=TrackedStatus.APPLIED)
    applied_on: Mapped[date | None]
    interview_at: Mapped[datetime | None]
    next_action: Mapped[str | None] = mapped_column(Text)
    next_action_on: Mapped[date | None]
    follow_up_on: Mapped[date | None]
    notes: Mapped[str | None] = mapped_column(Text)
