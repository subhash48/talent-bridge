"""The audit trail (migration 023): who did what, when, for the decisions hiring law and good practice want
recorded. Screening criteria and their versions, screening runs (with the parser and model versions), human
overrides and decisions, clarification requests and answers, candidate corrections and their review, blind review
and every identity reveal.

Events are append-only: nothing here updates or deletes one, except the retention purge, which removes events
older than AUDIT_RETENTION_DAYS. details carries ids, statuses and versions, never résumé text, contact details
or a candidate's answers, so the trail itself holds as little personal data as it can.
"""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.models import AuditEvent, User
from app.models.base import utcnow

# Keys that must never reach details: the trail is for decisions, not for copies of personal data.
_FORBIDDEN_KEYS = frozenset({"email", "phone", "address", "resume_text", "text", "answer", "body", "content", "name"})
MAX_DETAIL_TEXT = 300


def _safe(details: dict[str, Any]) -> dict[str, Any]:
    """details without personal-data keys, and with long strings cut short."""
    safe: dict[str, Any] = {}
    for key, value in details.items():
        if key in _FORBIDDEN_KEYS:
            continue
        if isinstance(value, str) and len(value) > MAX_DETAIL_TEXT:
            value = value[: MAX_DETAIL_TEXT - 1] + "…"
        safe[key] = value
    return safe


def _role(actor: User | None) -> str:
    if actor is None:
        return "system"
    return actor.role.value if isinstance(actor.role, UserRole) else str(actor.role)


async def record(
    session: AsyncSession,
    action: str,
    *,
    actor: User | None,
    actor_role: str | None = None,
    entity_type: str,
    entity_id: uuid.UUID | None = None,
    company_id: uuid.UUID | None = None,
    job_id: uuid.UUID | None = None,
    application_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    """Add one event to the session (the caller's transaction commits it with the change it records).

    A candidate has no staff account, so their events come with `actor_role="candidate"` and no actor: the
    application they belong to says who."""
    event = AuditEvent(
        id=uuid.uuid4(),
        company_id=company_id,
        actor_user_id=actor.id if actor else None,
        actor_role=actor_role or _role(actor),
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        job_id=job_id,
        application_id=application_id,
        details=_safe(details or {}),
        created_at=utcnow(),
    )
    session.add(event)
    return event


async def events(
    session: AsyncSession,
    *,
    job_id: uuid.UUID | None = None,
    application_id: uuid.UUID | None = None,
    limit: int = 100,
) -> list[AuditEvent]:
    """Newest first. In a workspace session only that workspace's events are there to read."""
    statement = select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(limit)
    if job_id is not None:
        statement = statement.where(AuditEvent.job_id == job_id)
    if application_id is not None:
        statement = statement.where(AuditEvent.application_id == application_id)
    return list(await session.scalars(statement))


async def purge(session: AsyncSession, retention_days: int) -> int:
    """Delete events older than the retention period. Returns how many went."""
    cutoff = utcnow() - timedelta(days=retention_days)
    result = await session.execute(
        delete(AuditEvent).where(AuditEvent.created_at < cutoff).execution_options(all_workspaces=True)
    )
    return result.rowcount or 0  # type: ignore[attr-defined]
