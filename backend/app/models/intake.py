"""Applying by describing your experience (migration 032): the candidate's reusable career profile, the application
in progress, its private recordings, and the frozen snapshot of what was submitted.

A draft and a career profile are the candidate's alone: a workspace session can never load one (core/tenancy.py).
A recording reaches an employer only through services/intake/access.py, and a submission through the application it
belongs to."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, ForeignKey, Index, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, Timestamps, UUIDPrimaryKey, utcnow

OPEN_DRAFT = text("status = 'open'")
LIVE_MEDIA = text("status IN ('uploading', 'ready')")


class CandidateCareerProfile(UUIDPrimaryKey, Timestamps, Base):
    """The experiences a candidate confirmed in earlier applications, kept so the next one starts from them. The
    candidate edits and deletes it; an employer only ever sees what a submitted application included."""

    __tablename__ = "candidate_career_profiles"

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"), unique=True)
    experiences: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    skills: Mapped[list[str]] = mapped_column(JSONType, default=list)
    revision: Mapped[int] = mapped_column(default=1)


class ApplicationDraft(UUIDPrimaryKey, Timestamps, Base):
    """One candidate's application to one job while they are making it, and the record of how it was made after.

    revision counts the candidate's saves, so a stale tab can't overwrite a newer one. processing_* says how far
    the answer has got (services/intake/pipeline.py): a refresh reads it back, and a repeat request never starts
    the same work twice."""

    __tablename__ = "application_drafts"
    __table_args__ = (
        UniqueConstraint("candidate_id", "job_id"),
        Index("application_drafts_expiry_idx", "expires_at", postgresql_where=OPEN_DRAFT, sqlite_where=OPEN_DRAFT),
    )

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    job_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(Text, default="open")  # open or submitted
    method: Mapped[str | None] = mapped_column(Text)  # video, voice or text
    revision: Mapped[int] = mapped_column(default=1)
    consent_version: Mapped[str | None] = mapped_column(Text)
    recording_consent_at: Mapped[datetime | None]
    processing_consent_at: Mapped[datetime | None]
    answer_text: Mapped[str | None] = mapped_column(Text)
    transcript: Mapped[dict[str, Any] | None] = mapped_column(JSONType)
    details: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    clarifications: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    contact: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    resume_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("candidate_resumes.id", ondelete="SET NULL"))
    # idle, transcribing, extracting, ready, needs_input or failed
    processing_status: Mapped[str] = mapped_column(Text, default="idle")
    processing_code: Mapped[str | None] = mapped_column(Text)
    processing_attempt: Mapped[int] = mapped_column(default=0)
    processing_started_at: Mapped[datetime | None]
    application_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("applications.id", ondelete="SET NULL"))
    expires_at: Mapped[datetime]


class ApplicationMedia(UUIDPrimaryKey, Timestamps, Base):
    """A private recording: the picture and sound ("video") or the sound alone ("audio", which is what is turned
    into text). storage_key names it in the private store and is never sent to a browser."""

    __tablename__ = "application_media"
    __table_args__ = (
        Index("application_media_draft_idx", "draft_id"),
        Index("application_media_application_idx", "application_id"),
        Index("application_media_expiry_idx", "expires_at", postgresql_where=LIVE_MEDIA, sqlite_where=LIVE_MEDIA),
    )

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    draft_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("application_drafts.id", ondelete="SET NULL"))
    application_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("applications.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(Text)  # video or audio
    status: Mapped[str] = mapped_column(Text, default="uploading")  # uploading, ready, rejected or deleted
    storage_key: Mapped[str] = mapped_column(Text, unique=True)
    content_type: Mapped[str] = mapped_column(Text)
    declared_bytes: Mapped[int] = mapped_column(BigInteger)
    received_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    parts: Mapped[int] = mapped_column(default=0)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    declared_ms: Mapped[int | None]
    duration_ms: Mapped[int | None]
    duration_source: Mapped[str | None] = mapped_column(Text)  # container (read from the file) or declared
    sha256: Mapped[str | None] = mapped_column(Text)
    rejected_reason: Mapped[str | None] = mapped_column(Text)
    retention_hold: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    hold_reason: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None]
    deleted_at: Mapped[datetime | None]
    deleted_reason: Mapped[str | None] = mapped_column(Text)


class ApplicationSubmission(UUIDPrimaryKey, Base):
    """What a candidate submitted, frozen. A later change is a new version; a version is never edited, except that
    retention empties it when its period ends (redacted_at)."""

    __tablename__ = "application_submissions"
    __table_args__ = (UniqueConstraint("application_id", "version"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    draft_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("application_drafts.id", ondelete="SET NULL"))
    version: Mapped[int]
    method: Mapped[str] = mapped_column(Text)
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSONType)
    sha256: Mapped[str] = mapped_column(Text)
    redacted_at: Mapped[datetime | None]
    retention_hold: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    hold_reason: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime] = mapped_column(default=utcnow)
