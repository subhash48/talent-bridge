"""The AI credit ledger: one row per account per calendar month (UTC), and every movement in it.

    remaining = allocation + adjustment - used

- allocation is the plan's monthly credits. A new month starts a new row with the plan's allocation at that time:
  that's the monthly reset, and unused credits don't carry over. An upgrade raises the current month's allocation at
  once; a downgrade applies from the next month.
- adjustment is what Hirvello's administrators added (or removed) for this month.
- used only ever moves through one conditional UPDATE: `used = used + n WHERE used + n <= allocation + adjustment`.
  Two requests racing for the last credit can't both pass it, so the balance never goes below zero. A refund (the AI
  request failed) takes `used` back down, never below zero.

Every movement is also an ai_credit_transactions row, so a balance is always explainable. Future credit packs would
be adjustments of kind "pack" on the same rows (docs/billing.md); nothing here needs to change for them.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import insert_if_absent
from app.core.errors import ConflictError
from app.models import AICreditPeriod, AICreditTransaction
from app.models.base import utcnow

MAX_ADJUSTMENT = 100_000


def month_bounds(now: datetime) -> tuple[datetime, datetime]:
    start = now.astimezone(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = start.replace(year=start.year + 1, month=1) if start.month == 12 else start.replace(month=start.month + 1)
    return start, end


@dataclass(frozen=True)
class Balance:
    allocation: int
    adjustment: int
    used: int
    period_start: datetime
    period_end: datetime

    @property
    def total(self) -> int:
        return max(self.allocation + self.adjustment, 0)

    @property
    def remaining(self) -> int:
        return max(self.total - self.used, 0)


async def period(
    session: AsyncSession, account_id: uuid.UUID, allocation: int, now: datetime | None = None
) -> AICreditPeriod:
    """This month's row for the account, made with `allocation` if it's the month's first request, and raised to it
    if the plan now gives more than the row has (an upgrade)."""
    now = now or utcnow()
    start, end = month_bounds(now)
    await insert_if_absent(
        session,
        AICreditPeriod.__table__,
        {
            "id": uuid.uuid4(),
            "account_id": account_id,
            "period_start": start,
            "period_end": end,
            "allocation": allocation,
            "adjustment": 0,
            "used": 0,
            "created_at": now,
            "updated_at": now,
        },
    )
    await session.execute(
        update(AICreditPeriod)
        .where(
            AICreditPeriod.account_id == account_id,
            AICreditPeriod.period_start == start,
            AICreditPeriod.allocation < allocation,
        )
        .values(allocation=allocation, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    row = await session.scalar(
        select(AICreditPeriod)
        .where(AICreditPeriod.account_id == account_id, AICreditPeriod.period_start == start)
        .execution_options(populate_existing=True)
    )
    assert row is not None
    return row


async def balance(
    session: AsyncSession, account_id: uuid.UUID | None, allocation: int, now: datetime | None = None
) -> Balance:
    """The month's balance without making a row: an account that hasn't used AI this month has its full allocation."""
    now = now or utcnow()
    start, end = month_bounds(now)
    row = None
    if account_id is not None:
        row = await session.scalar(
            select(AICreditPeriod)
            .where(AICreditPeriod.account_id == account_id, AICreditPeriod.period_start == start)
            .execution_options(populate_existing=True)
        )
    if row is None:
        return Balance(allocation, 0, 0, start, end)
    return Balance(max(row.allocation, allocation), row.adjustment, row.used, start, end)


@dataclass(frozen=True)
class Spent:
    period_id: uuid.UUID
    credits: int


async def spend(
    session: AsyncSession,
    account_id: uuid.UUID,
    credits: int,
    *,
    allocation: int,
    enforced: bool,
    action: str,
    user_id: uuid.UUID | None,
) -> Spent | None:
    """Take `credits` from this month's balance, or None when there aren't enough (and nothing is taken). Not
    enforced: always taken, so usage is still recorded. The caller commits."""
    row = await period(session, account_id, allocation)
    condition = [AICreditPeriod.id == row.id]
    if enforced:
        condition.append(AICreditPeriod.used + credits <= AICreditPeriod.allocation + AICreditPeriod.adjustment)
    result = await session.execute(
        update(AICreditPeriod)
        .where(*condition)
        .values(used=AICreditPeriod.used + credits, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:  # type: ignore[attr-defined]
        return None
    session.add(
        AICreditTransaction(
            id=uuid.uuid4(),
            account_id=account_id,
            period_id=row.id,
            kind="usage",
            credits=-credits,
            action=action,
            user_id=user_id,
            created_at=utcnow(),
        )
    )
    return Spent(row.id, credits)


async def refund(session: AsyncSession, account_id: uuid.UUID, spent: Spent, *, action: str, reason: str) -> None:
    """Give back what a failed request took. The caller commits."""
    await session.execute(
        update(AICreditPeriod)
        .where(AICreditPeriod.id == spent.period_id, AICreditPeriod.used >= spent.credits)
        .values(used=AICreditPeriod.used - spent.credits, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    session.add(
        AICreditTransaction(
            id=uuid.uuid4(),
            account_id=account_id,
            period_id=spent.period_id,
            kind="refund",
            credits=spent.credits,
            action=action,
            reason=reason[:500],
            created_at=utcnow(),
        )
    )


async def adjust(
    session: AsyncSession,
    account_id: uuid.UUID,
    delta: int,
    *,
    allocation: int,
    actor_user_id: uuid.UUID,
    reason: str,
) -> Balance:
    """An administrator's credits for this month: positive adds, negative removes, never below what's already used
    (409 adjustment_too_low), so no balance goes negative. The caller commits and audits."""
    if delta == 0 or abs(delta) > MAX_ADJUSTMENT:
        raise ConflictError(f"Adjust by between 1 and {MAX_ADJUSTMENT:,} credits.", code="invalid_adjustment")
    row = await period(session, account_id, allocation)
    result = await session.execute(
        update(AICreditPeriod)
        .where(
            AICreditPeriod.id == row.id,
            AICreditPeriod.allocation + AICreditPeriod.adjustment + delta >= AICreditPeriod.used,
            AICreditPeriod.allocation + AICreditPeriod.adjustment + delta >= 0,
        )
        .values(adjustment=AICreditPeriod.adjustment + delta, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:  # type: ignore[attr-defined]
        raise ConflictError(
            "That would leave this month's balance below what's already been used.", code="adjustment_too_low"
        )
    session.add(
        AICreditTransaction(
            id=uuid.uuid4(),
            account_id=account_id,
            period_id=row.id,
            kind="adjustment",
            credits=delta,
            actor_user_id=actor_user_id,
            reason=reason[:500],
            created_at=utcnow(),
        )
    )
    await session.flush()
    return await balance(session, account_id, allocation)
