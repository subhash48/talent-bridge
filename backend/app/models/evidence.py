"""Structured evidence and consented access to recordings (migration 032). All of it is kept per application, so a
workspace reads only its own (core/tenancy.py)."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, UUIDPrimaryKey, utcnow

OPEN_GRANT = text("status IN ('requested', 'approved')")


class ApplicationEvidence(UUIDPrimaryKey, Base):
    """One piece of evidence a screening run found for one criterion, or the fact that it found none.

    support_level is what the material itself supports: no_information, mentioned_only, described_with_example or
    artifact_supplied. It can never say "independently verified": that is an EvidenceVerification, made by a person.
    A row that is evidence always carries the exact excerpt it rests on and where that is; a no_information row
    carries nothing, because missing evidence is unknown, not a finding about the person."""

    __tablename__ = "application_evidence"
    __table_args__ = (Index("application_evidence_application_idx", "application_id", "run_id"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("screening_runs.id", ondelete="CASCADE"))
    criteria_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("screening_criteria_versions.id", ondelete="RESTRICT")
    )
    criterion_id: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(default=0)
    support_level: Mapped[str] = mapped_column(Text)
    statement: Mapped[str | None] = mapped_column(Text)
    context: Mapped[str | None] = mapped_column(Text)
    individual_action: Mapped[str | None] = mapped_column(Text)
    tools: Mapped[list[str]] = mapped_column(JSONType, default=list)
    outcome: Mapped[str | None] = mapped_column(Text)
    metric: Mapped[str | None] = mapped_column(Text)
    # transcript, typed_answer, clarification, candidate_entry, resume, accepted_material or application_answer
    source_type: Mapped[str | None] = mapped_column(Text)
    source_id: Mapped[uuid.UUID | None]
    excerpt: Mapped[str | None] = mapped_column(Text)
    span_start: Mapped[int | None]
    span_end: Mapped[int | None]
    document_location: Mapped[str | None] = mapped_column(Text)
    t_start_ms: Mapped[int | None]
    t_end_ms: Mapped[int | None]
    candidate_corrected: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    unresolved_gaps: Mapped[list[str]] = mapped_column(JSONType, default=list)
    mapped_by: Mapped[str] = mapped_column(Text, default="rules")  # rules or ai
    match: Mapped[str] = mapped_column(Text, default="exact")  # exact, related, alternative, suggested or none
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class EvidenceVerification(UUIDPrimaryKey, Base):
    """A reviewer's record that they independently verified one criterion for one application: how (a reference, a
    work sample, a credential check, an artifact they reviewed), their note, and who they are. Only this makes a
    criterion "independently verified"; revoking it takes that away again."""

    __tablename__ = "evidence_verifications"
    __table_args__ = (Index("evidence_verifications_application_idx", "application_id", "criterion_id"),)

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    criterion_id: Mapped[str] = mapped_column(Text)
    method: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text)
    verified_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    verifier_name: Mapped[str] = mapped_column(Text)
    verified_at: Mapped[datetime] = mapped_column(default=utcnow)
    revoked_at: Mapped[datetime | None]
    revoked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class MediaAccessGrant(UUIDPrimaryKey, Base):
    """A recruiter's request to open a shortlisted applicant's recording, and what became of it. Only an approved,
    unexpired, unrevoked grant opens anything, and only the candidate approves (services/intake/access.py)."""

    __tablename__ = "media_access_grants"
    __table_args__ = (
        Index(
            "media_access_grants_one_open_key",
            "application_id",
            unique=True,
            postgresql_where=OPEN_GRANT,
            sqlite_where=OPEN_GRANT,
        ),
        Index("media_access_grants_application_idx", "application_id", "requested_at"),
    )

    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    requested_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    requested_at: Mapped[datetime] = mapped_column(default=utcnow)
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="requested")  # requested, approved, declined, revoked, expired
    decided_at: Mapped[datetime | None]
    sharing_consent_version: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    revoked_by_role: Mapped[str | None] = mapped_column(Text)  # candidate, recruiter, admin or system
