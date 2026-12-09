"""The audit trail (services/audit.py): append-only, free of personal data, and per workspace."""

import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.tenancy import scope_to
from app.db.seed import seed_id
from app.models import AuditEvent, Company, User
from app.models.base import utcnow
from app.services import audit
from tests.conftest import ALEX_EMAIL


async def _alex(session: AsyncSession) -> User:
    user = await session.scalar(select(User).where(User.email == ALEX_EMAIL))
    assert user is not None
    return user


async def test_events_keep_ids_and_statuses_but_never_personal_data(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with sessions() as session:
        alex = await _alex(session)
        event = await audit.record(
            session,
            "screening.decision_recorded",
            actor=alex,
            entity_type="application",
            entity_id=uuid.uuid4(),
            company_id=alex.company_id,
            details={"decision": "advance", "email": "sophia@example.com", "text": "résumé…", "note": "n" * 500},
        )
        await session.commit()
        assert event.actor_role == "recruiter"
        assert set(event.details) == {"decision", "note"}
        assert len(event.details["note"]) == audit.MAX_DETAIL_TEXT


async def test_a_workspace_reads_only_its_own_events(sessions: async_sessionmaker[AsyncSession]) -> None:
    other = uuid.uuid4()
    async with sessions() as session:
        alex = await _alex(session)
        session.add(Company(id=other, slug="other-co", name="Other Co"))
        await session.flush()
        await audit.record(session, "mine", actor=alex, entity_type="job", company_id=alex.company_id)
        await audit.record(session, "theirs", actor=None, entity_type="job", company_id=other)
        await audit.record(session, "candidate", actor=None, entity_type="resume", company_id=None)
        await session.commit()
        company_id = alex.company_id
    assert company_id == seed_id("company", "encord")

    async with sessions() as session:
        scope_to(session, company_id)
        assert [event.action for event in await audit.events(session)] == ["mine"]


async def test_the_retention_purge_removes_only_old_events(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with sessions() as session:
        old = await audit.record(session, "old", actor=None, entity_type="job")
        old.created_at = utcnow() - timedelta(days=800)
        await audit.record(session, "recent", actor=None, entity_type="job")
        await session.commit()
        assert await audit.purge(session, 730) == 1
        await session.commit()
        assert [event.action for event in (await session.scalars(select(AuditEvent))).all()] == ["recent"]
