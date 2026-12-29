"""The AI model router's ledger (migration 031): budgets, reservations, provider status and measured quality.

Money is in millionths of a US dollar (micros), as ai_generations.cost_micros is. Nothing here holds a prompt, a
transcript, an answer, a recording or a provider key: rows carry ids, names, counts and sanitized reasons only.
Provider prices are not stored either: app/services/ai/router/registry.py is the registry.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, Float, ForeignKey, Index, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, Timestamps, UUIDPrimaryKey, utcnow


class AIBudgetPeriod(UUIDPrimaryKey, Timestamps, Base):
    """What one budget ('platform' or 'total') has held and spent in one calendar month. A request holds its
    worst-case cost with one conditional UPDATE (services/ai/router/budget.py), so the limit holds under concurrency."""

    __tablename__ = "ai_budget_periods"
    __table_args__ = (
        UniqueConstraint("scope_key", "period_start", name="ai_budget_periods_scope_month"),
        CheckConstraint("reserved_micros >= 0", name="ai_budget_periods_reserved_nonnegative"),
        CheckConstraint("spent_micros >= 0", name="ai_budget_periods_spent_nonnegative"),
    )

    scope_key: Mapped[str] = mapped_column(Text)
    period_start: Mapped[datetime]
    period_end: Mapped[datetime]
    reserved_micros: Mapped[int] = mapped_column(BigInteger, default=0)
    spent_micros: Mapped[int] = mapped_column(BigInteger, default=0)


class AIReservation(UUIDPrimaryKey, Timestamps, Base):
    """One routed request, by its idempotency key. status: reserved (in flight), settled (answered, or failed with
    its real cost counted), released (nothing was sent or billed), ambiguous (the provider may have billed: the
    worst case is counted) or refused (nothing qualified, so nothing was held)."""

    __tablename__ = "ai_reservations"
    __table_args__ = (
        CheckConstraint("held_micros >= 0", name="ai_reservations_held_nonnegative"),
        CheckConstraint("estimated_micros >= 0", name="ai_reservations_estimated_nonnegative"),
        CheckConstraint("actual_micros >= 0", name="ai_reservations_actual_nonnegative"),
        Index("ai_reservations_status_idx", "status", "expires_at"),
        Index("ai_reservations_feature_idx", "feature", "created_at"),
        Index("ai_reservations_provider_idx", "provider", "created_at"),
    )

    idempotency_key: Mapped[str] = mapped_column(Text, unique=True)
    feature: Mapped[str] = mapped_column(Text)
    task: Mapped[str] = mapped_column(Text)
    payer: Mapped[str] = mapped_column(Text)
    account_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("billing_accounts.id", ondelete="SET NULL"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="SET NULL"))
    subject: Mapped[str | None] = mapped_column(Text)  # the caller's opaque label, never content
    provider: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="reserved")
    code: Mapped[str | None] = mapped_column(Text)  # the contract's code when it wasn't answered
    reason: Mapped[str] = mapped_column(Text, default="")
    period_start: Mapped[datetime]  # the budget month it holds against, also after the month has turned
    scopes: Mapped[list[str]] = mapped_column(JSONType, default=list)
    held_micros: Mapped[int] = mapped_column(BigInteger, default=0)
    estimated_micros: Mapped[int] = mapped_column(BigInteger, default=0)
    actual_micros: Mapped[int] = mapped_column(BigInteger, default=0)
    attempts: Mapped[int] = mapped_column(default=0)
    # Each route tried, in order: {"provider", "model", "outcome", "code", "micros"}. Sanitized, never content.
    routes: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    audio_seconds: Mapped[int | None]
    characters: Mapped[int | None]
    latency_ms: Mapped[int | None]
    settled_at: Mapped[datetime | None]
    expires_at: Mapped[datetime]  # still "reserved" after this: the sweep counts it as ambiguous


class AIProviderStatus(UUIDPrimaryKey, Timestamps, Base):
    """One provider's last answer, last sanitized error and last manual connection test."""

    __tablename__ = "ai_provider_status"

    provider: Mapped[str] = mapped_column(Text, unique=True)
    last_ok_at: Mapped[datetime | None]
    last_error_at: Mapped[datetime | None]
    last_error_code: Mapped[str | None] = mapped_column(Text)
    last_error: Mapped[str | None] = mapped_column(Text)
    consecutive_failures: Mapped[int] = mapped_column(default=0)
    last_test_at: Mapped[datetime | None]
    last_test_ok: Mapped[bool | None]
    last_test_detail: Mapped[str | None] = mapped_column(Text)
    last_test_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class AIModelEvaluation(UUIDPrimaryKey, Base):
    """Measured quality of one model on one task: the share of the evaluation's fixtures it got right (for speech to
    text, one minus the word error rate). source says what answered: live (the provider), stand-in or fixture."""

    __tablename__ = "ai_model_evaluations"
    __table_args__ = (Index("ai_model_evaluations_route_idx", "provider", "model", "task", "measured_at"),)

    provider: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
    task: Mapped[str] = mapped_column(Text)
    score: Mapped[float] = mapped_column(Float)
    passed: Mapped[int]
    total: Mapped[int]
    latency_ms: Mapped[int | None]
    fixtures_version: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text)
    measured_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    measured_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
