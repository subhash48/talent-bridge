"""Evidence-first screening (migration 026). Every table is kept per job or per application, so a workspace only
ever reads its own (core/tenancy.py). Nothing here scores or ranks anyone: runs hold the evidence found for each
criterion, and people's overrides and decisions are separate rows with who made them."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, UUIDPrimaryKey, utcnow


class ScreeningCriteriaVersion(UUIDPrimaryKey, Base):
    """A job's approved screening criteria. Never edited: a change is a new version with its reason (rule 12)."""

    __tablename__ = "screening_criteria_versions"
    __table_args__ = (UniqueConstraint("job_id", "version"),)

    job_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    version: Mapped[int]
    criteria: Mapped[list[dict[str, Any]]] = mapped_column(JSONType)  # evidence.criteria.Criterion.to_dict()
    settings: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)  # evidence.matcher.Settings
    reason: Mapped[str] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ScreeningRun(UUIDPrimaryKey, Base):
    """One screening of one application against one criteria version (rule 15: criteria version, parser and model
    versions, sources, results)."""

    __tablename__ = "screening_runs"
    __table_args__ = (Index("screening_runs_application_idx", "application_id", "created_at"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    criteria_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("screening_criteria_versions.id", ondelete="RESTRICT")
    )
    parser_version: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
    results: Mapped[list[dict[str, Any]]] = mapped_column(JSONType)
    timeline: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    conflicts: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    unsupported_claims: Mapped[int] = mapped_column(default=0)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ScreeningReview(UUIDPrimaryKey, Base):
    """A person's override of one criterion's status, a note, or a decision, with who made it and why."""

    __tablename__ = "screening_reviews"
    __table_args__ = (Index("screening_reviews_application_idx", "application_id", "created_at"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    run_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("screening_runs.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(Text)  # override, note or decision
    criterion_id: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str | None] = mapped_column(Text)
    decision: Mapped[str | None] = mapped_column(Text)  # advance, hold or decline
    note: Mapped[str] = mapped_column(Text)
    reviewer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ClarificationRequest(UUIDPrimaryKey, Base):
    """A job-related question to the candidate about their application (rule 9). The résumé is never changed:
    the answer is kept beside it."""

    __tablename__ = "clarification_requests"
    __table_args__ = (Index("clarification_requests_application_idx", "application_id", "asked_at"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    criterion_id: Mapped[str | None] = mapped_column(Text)
    question: Mapped[str] = mapped_column(Text)
    asked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    asked_at: Mapped[datetime] = mapped_column(default=utcnow)
    answer: Mapped[str | None] = mapped_column(Text)
    answered_at: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(Text, default="open")  # open, answered or withdrawn


class EvidenceSubmission(UUIDPrimaryKey, Base):
    """A candidate's correction of what screening read, or extra material for a criterion (rule 14). It counts as
    evidence only once the hiring team accepts it; every submission is kept, accepted or not."""

    __tablename__ = "evidence_submissions"
    __table_args__ = (Index("evidence_submissions_application_idx", "application_id", "created_at"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)  # correction or additional
    criterion_id: Mapped[str | None] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="pending")  # pending, accepted or declined
    review_note: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
