import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, ForeignKey, Index, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, UUIDPrimaryKey, utcnow


class AuditEvent(UUIDPrimaryKey, Base):
    """Who did what, when (migration 023): screening criteria and runs, human overrides and decisions,
    clarifications, candidate corrections, blind review. Append-only. details holds ids and statuses, never
    résumé text or contact details. A workspace sees only its own (core/tenancy.py)."""

    __tablename__ = "audit_events"
    __table_args__ = (
        Index("audit_events_company_idx", "company_id", "created_at"),
        Index("audit_events_job_idx", "job_id", "created_at"),
        Index("audit_events_application_idx", "application_id", "created_at"),
    )

    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    # recruiter, admin, candidate, system, platform_admin or operator (029)
    actor_role: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)  # "screening.criteria_versioned"
    entity_type: Mapped[str] = mapped_column(Text)
    entity_id: Mapped[uuid.UUID | None]
    job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    application_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    details: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())


class AIGeneration(UUIDPrimaryKey, Base):
    """One AI call's metadata (migration 023): which feature, provider and model, how it ended and how long it
    took. Never the prompt, the answer or anything personal."""

    __tablename__ = "ai_generations"
    __table_args__ = (
        Index("ai_generations_created_idx", "created_at"),
        Index("ai_generations_account_idx", "account_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    feature: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
    outcome: Mapped[str] = mapped_column(Text)  # ok, fallback, rejected or error
    attempts: Mapped[int] = mapped_column(default=1)
    latency_ms: Mapped[int] = mapped_column(default=0)
    unsupported_claims: Mapped[int] = mapped_column(default=0)
    # Billing (migration 030): whose credits it used, how many, the tokens the provider reported and what that's
    # estimated to have cost Hirvello, in millionths of a US dollar (app/billing/metering.py). Null tokens: the
    # provider didn't say, or no model was called.
    account_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("billing_accounts.id", ondelete="SET NULL"))
    credits: Mapped[int] = mapped_column(default=0)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    cost_micros: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
