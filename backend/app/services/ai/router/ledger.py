"""The router's ledger (migration 031): budgets held and spent, one reservation per idempotency key, measured
quality and provider status. Database work only; the decisions are in policy.py and the flow in service.py.

Budgets. A budget scope has one row per calendar month (UTC, as AI credits have). hold() adds a request's worst
case to reserved_micros in one conditional UPDATE (reserved + spent + amount <= limit), so two requests can never
both take the last of a budget: whichever commits second matches no row. settle() moves what was held to what was
spent. A reservation remembers the month it held in, so a request that runs across midnight on the last day settles
in the month it reserved in and the new month starts untouched.

Durability. As in billing/metering.py: on Postgres each step is its own short transaction on its own session, so a
hold is visible to concurrent requests at once, no lock is held while a model runs, and the caller's work is never
committed or rolled back. SQLite has one writer, so there the caller's session is used and committed.
"""

import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.credits import month_bounds
from app.core.config import Settings
from app.core.database import insert_if_absent
from app.models import AIBudgetPeriod, AIModelEvaluation, AIProviderStatus, AIReservation
from app.services.ai.router import costs
from app.services.ai.router.contract import DUPLICATE, IN_PROGRESS, Payer
from app.services.ai.router.policy import Measured
from app.services.ai.router.redact import sanitize

PLATFORM = "platform"
TOTAL = "total"
RESERVED, SETTLED, RELEASED, AMBIGUOUS, REFUSED = "reserved", "settled", "released", "ambiguous", "refused"


@asynccontextmanager
async def durable(session: AsyncSession) -> AsyncIterator[AsyncSession]:
    """A session whose writes commit now (see the module's docstring)."""
    if session.get_bind().dialect.name == "postgresql":
        async with AsyncSession(bind=session.bind, expire_on_commit=False) as own:
            yield own
            await own.commit()
    else:
        yield session
        await session.commit()


def limits(config: Settings) -> dict[str, int]:
    """Each configured budget's monthly limit in micros. A scope that isn't here has no limit."""
    found = {}
    if config.ai_platform_budget_usd is not None:
        found[PLATFORM] = costs.usd_to_micros(config.ai_platform_budget_usd)
    if config.ai_spend_cap_usd is not None:
        found[TOTAL] = costs.usd_to_micros(config.ai_spend_cap_usd)
    return found


def scopes_for(payer: Payer, config: Settings) -> tuple[str, ...] | None:
    """The budgets a request spends from. None: Hirvello pays and no platform budget is configured, so no hosted
    request may be made. Account-paid requests spend the account's credits (billing/metering.py) and, when a spend
    cap is set, the total budget too."""
    total = (TOTAL,) if config.ai_spend_cap_usd is not None else ()
    if payer is Payer.PLATFORM:
        return None if config.ai_platform_budget_usd is None else (PLATFORM, *total)
    return total


async def remaining(session: AsyncSession, scopes: Sequence[str], config: Settings, now: datetime) -> dict[str, int]:
    """What's left of each scope this month: its limit less what is held and what is spent."""
    start, _ = month_bounds(now)
    caps = limits(config)
    rows = await session.execute(
        select(AIBudgetPeriod.scope_key, AIBudgetPeriod.reserved_micros, AIBudgetPeriod.spent_micros).where(
            AIBudgetPeriod.scope_key.in_(list(scopes)), AIBudgetPeriod.period_start == start
        )
    )
    used = {scope: reserved + spent for scope, reserved, spent in rows}
    return {scope: max(caps[scope] - used.get(scope, 0), 0) for scope in scopes if scope in caps}


async def hold(
    writer: AsyncSession, scopes: Sequence[str], amount: int, config: Settings, period_start: datetime, now: datetime
) -> str | None:
    """Hold `amount` in every scope, or in none. Returns the scope that was short, or None when it's held."""
    caps = limits(config)
    _, period_end = month_bounds(period_start)
    held: list[str] = []
    for scope in scopes:
        await insert_if_absent(
            writer,
            AIBudgetPeriod.__table__,
            {
                "id": uuid.uuid4(),
                "scope_key": scope,
                "period_start": period_start,
                "period_end": period_end,
                "reserved_micros": 0,
                "spent_micros": 0,
                "created_at": now,
                "updated_at": now,
            },
        )
        result = await writer.execute(
            update(AIBudgetPeriod)
            .where(
                AIBudgetPeriod.scope_key == scope,
                AIBudgetPeriod.period_start == period_start,
                AIBudgetPeriod.reserved_micros + AIBudgetPeriod.spent_micros + amount <= caps[scope],
            )
            .values(reserved_micros=AIBudgetPeriod.reserved_micros + amount, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:  # type: ignore[attr-defined]
            await _move(writer, held, -amount, 0, period_start, now)
            return scope
        held.append(scope)
    return None


async def _move(
    writer: AsyncSession, scopes: Sequence[str], reserved: int, spent: int, period_start: datetime, now: datetime
) -> None:
    if not scopes or (reserved == 0 and spent == 0):
        return
    await writer.execute(
        update(AIBudgetPeriod)
        .where(AIBudgetPeriod.scope_key.in_(list(scopes)), AIBudgetPeriod.period_start == period_start)
        .values(
            reserved_micros=AIBudgetPeriod.reserved_micros + reserved,
            spent_micros=AIBudgetPeriod.spent_micros + spent,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )


async def settle(
    writer: AsyncSession, scopes: Sequence[str], held: int, actual: int, period_start: datetime, now: datetime
) -> None:
    """Give back what was held and count what was actually spent, in the month the hold was made in."""
    await _move(writer, scopes, -held, actual, period_start, now)


async def claim(
    writer: AsyncSession,
    *,
    key: str,
    feature: str,
    task: str,
    payer: str,
    user_id: uuid.UUID | None,
    company_id: uuid.UUID | None,
    subject: str | None,
    now: datetime,
    ttl_seconds: int,
) -> tuple[uuid.UUID | None, str | None]:
    """Take the idempotency key. (reservation id, None) when it's new; (None, in_progress or duplicate) when a
    request with this key is running or has finished, in which case nothing more is sent anywhere."""
    reservation_id = uuid.uuid4()
    start, _ = month_bounds(now)
    inserted = await insert_if_absent(
        writer,
        AIReservation.__table__,
        {
            "id": reservation_id,
            "idempotency_key": key,
            "feature": feature,
            "task": task,
            "payer": payer,
            "user_id": user_id,
            "company_id": company_id,
            "subject": sanitize(subject, 200) if subject else None,
            "status": RESERVED,
            "reason": "",
            "period_start": start,
            "scopes": [],
            "held_micros": 0,
            "estimated_micros": 0,
            "actual_micros": 0,
            "attempts": 0,
            "routes": [],
            "created_at": now,
            "updated_at": now,
            "expires_at": now + timedelta(seconds=ttl_seconds),
        },
    )
    if inserted:
        return reservation_id, None
    row = (
        await writer.execute(
            select(AIReservation.status, AIReservation.expires_at).where(AIReservation.idempotency_key == key)
        )
    ).one()
    return None, IN_PROGRESS if row.status == RESERVED and row.expires_at > now else DUPLICATE


async def amend(writer: AsyncSession, reservation_id: uuid.UUID, now: datetime, **values: Any) -> None:
    if "reason" in values:
        values["reason"] = sanitize(values["reason"], 500)
    await writer.execute(
        update(AIReservation)
        .where(AIReservation.id == reservation_id)
        .values(**values, updated_at=now)
        .execution_options(synchronize_session=False)
    )


async def measurements(session: AsyncSession, *, live_only: bool) -> dict[tuple[str, str], Measured]:
    """The latest measured quality of each model on each task. In production only what a live provider answered
    counts: a stand-in's or a fixture's score says nothing about the real model."""
    query = select(AIModelEvaluation).order_by(AIModelEvaluation.measured_at)
    if live_only:
        query = query.where(AIModelEvaluation.source == "live")
    latest: dict[tuple[str, str], Measured] = {}
    for row in await session.scalars(query):
        latest[(f"{row.provider}:{row.model}", row.task)] = Measured(row.score, row.latency_ms, row.source)
    return latest


async def save_status(
    writer: AsyncSession,
    provider: str,
    now: datetime,
    *,
    ok: bool,
    code: str | None = None,
    message: str | None = None,
    test: bool = False,
    by: uuid.UUID | None = None,
) -> None:
    """Record a provider's answer, error or manual connection test. The message is sanitized and clipped."""
    await insert_if_absent(
        writer,
        AIProviderStatus.__table__,
        {
            "id": uuid.uuid4(),
            "provider": provider,
            "consecutive_failures": 0,
            "created_at": now,
            "updated_at": now,
        },
    )
    values: dict[str, Any] = {"updated_at": now}
    if test:
        values |= {
            "last_test_at": now,
            "last_test_ok": ok,
            "last_test_detail": sanitize(message or ("Connected." if ok else "Failed."), 300),
            "last_test_by": by,
        }
    if ok:
        values |= {"last_ok_at": now, "consecutive_failures": 0}
    else:
        values |= {
            "last_error_at": now,
            "last_error_code": code,
            "last_error": sanitize(message or "", 300),
            "consecutive_failures": AIProviderStatus.consecutive_failures + 1,
        }
    await writer.execute(
        update(AIProviderStatus)
        .where(AIProviderStatus.provider == provider)
        .values(**values)
        .execution_options(synchronize_session=False)
    )


async def sweep(session: AsyncSession, now: datetime) -> int:
    """Close reservations left open past their expiry (a process that died mid-request): whether the provider
    billed can't be known, so what was held is counted as spent. Returns how many were closed."""
    async with durable(session) as writer:
        stale = (
            await writer.scalars(
                select(AIReservation).where(AIReservation.status == RESERVED, AIReservation.expires_at < now)
            )
        ).all()
        for row in stale:
            await settle(writer, list(row.scopes or []), row.held_micros, row.held_micros, row.period_start, now)
            await amend(
                writer,
                row.id,
                now,
                status=AMBIGUOUS,
                code="expired",
                reason="Never finished: what was held is counted as spent.",
                actual_micros=row.actual_micros + row.held_micros,
                held_micros=0,
                settled_at=now,
            )
    return len(stale)


async def month_usage(session: AsyncSession, now: datetime) -> dict[str, dict[str, int]]:
    """This month's routed requests and their cost per provider, from the reservations."""
    start, _ = month_bounds(now)
    rows = await session.execute(
        select(
            AIReservation.provider,
            func.count(AIReservation.id),
            func.coalesce(func.sum(AIReservation.actual_micros), 0),
        )
        .where(AIReservation.created_at >= start, AIReservation.provider.is_not(None))
        .group_by(AIReservation.provider)
    )
    return {provider: {"requests": count, "cost_micros": int(total)} for provider, count, total in rows}
