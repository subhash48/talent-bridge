"""What plans limit, and AI credits: each action's price, refunds when the model fails, the rule-based answer when
credits run out, monthly renewal, concurrent requests never overspending, and job, seat and feature limits.

While BILLING_ENFORCED is off (the default, and production until the owner approves) nothing is blocked: usage is
recorded and shown. The `enforced` fixture turns it on.
"""

import asyncio
import uuid
from datetime import timedelta

import pytest
from httpx import AsyncClient
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.billing import credits, entitlements, metering
from app.core.enums import JobStatus, UserRole
from app.core.tenancy import scope_to
from app.db.seed import seed_id
from app.db.seed_data import SAM
from app.models import (
    AICreditTransaction,
    AIGeneration,
    BillingAccount,
    BillingGrant,
    Company,
    Job,
    User,
)
from app.models.base import utcnow
from app.services import account_service
from app.services.ai import structured
from app.services.ai.client import AIProviderError
from app.services.ai.fallback import MockProvider
from tests.ai_support import ScriptedProvider
from tests.conftest import API, POSTGRES_URL, SOPHIA_EMAIL, link, user_by_email
from tests.test_signup import Inbox

ENCORD = seed_id("company", "encord")
SAMS_CAFE = seed_id("company", "sams-cafe")
JOB = {"title": "Line Cook", "location": "Portland, OR", "description": "Evening shifts in the kitchen."}


class Answer(BaseModel):
    title: str


def rules() -> Answer:
    return Answer(title="from the rules")


GOOD = '{"title": "from the model"}'


async def sophia_id(sessions: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    user = await user_by_email(sessions, SOPHIA_EMAIL)
    assert user is not None
    return user.id


async def ask(
    sessions: async_sessionmaker[AsyncSession], user: uuid.UUID, feature: str, provider: ScriptedProvider
) -> structured.Generated[Answer]:
    async with sessions() as session:
        return await structured.generate(
            provider,
            feature=feature,
            system="s",
            prompt="p",
            schema=Answer,
            fallback=rules,
            user_id=user,
            session=session,
        )


async def balance(sessions: async_sessionmaker[AsyncSession], user: uuid.UUID, allocation: int = 5) -> credits.Balance:
    async with sessions() as session:
        account = await session.scalar(select(BillingAccount).where(BillingAccount.user_id == user))
        return await credits.balance(session, account.id if account else None, allocation)


async def give(
    sessions: async_sessionmaker[AsyncSession],
    plan: str,
    *,
    company: uuid.UUID | None = None,
    user: uuid.UUID | None = None,
) -> None:
    """A grant of `plan`, as an administrator would give one."""
    async with sessions() as session:
        if company is not None:
            found = await session.get(Company, company)
            assert found is not None
            scope = entitlements.scope_for_company(found)
        else:
            person = await session.get(User, user)
            assert person is not None
            scope = entitlements.scope_for_candidate(person)
        account = await entitlements.ensure_account(session, scope)
        session.add(
            BillingGrant(account_id=account.id, plan_code=plan, kind="admin", starts_at=utcnow(), reason="test")
        )
        await session.commit()


async def test_each_ai_action_spends_its_own_credits_and_records_only_metadata(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    sophia = await sophia_id(sessions)
    result = await ask(sessions, sophia, "copilot.interview", ScriptedProvider(GOOD))
    assert result.source == "ai"
    assert (await balance(sessions, sophia)).used == 3  # interview questions cost 3 credits, not 1
    await ask(sessions, sophia, "gigs.draft", ScriptedProvider(GOOD))
    assert (await balance(sessions, sophia)).used == 4
    async with sessions() as session:
        rows = (await session.scalars(select(AIGeneration).order_by(AIGeneration.created_at))).all()
        assert [(r.feature, r.credits, r.outcome) for r in rows] == [
            ("copilot.interview", 3, "ok"),
            ("gigs.draft", 1, "ok"),
        ]
        assert all(r.account_id is not None for r in rows)
        spent = (await session.scalars(select(AICreditTransaction.credits))).all()
        assert sorted(spent) == [-3, -1]


async def test_a_failed_model_request_gives_the_credits_back(sessions: async_sessionmaker[AsyncSession]) -> None:
    sophia = await sophia_id(sessions)
    result = await ask(sessions, sophia, "copilot.interview", ScriptedProvider(AIProviderError("down")))
    assert result.source == "rules" and "ai_unavailable" in result.notes
    assert (await balance(sessions, sophia)).used == 0
    async with sessions() as session:
        kinds = sorted((t.kind, t.credits) for t in await session.scalars(select(AICreditTransaction)))
        assert kinds == [("refund", 3), ("usage", -3)]
        row = await session.scalar(select(AIGeneration))
        assert row is not None and (row.credits, row.outcome) == (0, "error")


async def test_without_enforcement_usage_is_recorded_but_nothing_is_refused(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    sophia = await sophia_id(sessions)
    for _ in range(3):
        assert (await ask(sessions, sophia, "copilot.interview", ScriptedProvider(GOOD))).source == "ai"
    assert (await balance(sessions, sophia)).used == 9  # past Basic's 5: shown, not blocked, during the beta
    summary = (await client.get(f"{API}/candidate/billing")).json()
    assert (summary["credits"]["used"], summary["credits"]["remaining"]) == (9, 0)
    assert {"credits_out", "beta"} <= {n["kind"] for n in summary["notices"]}
    history = (await client.get(f"{API}/candidate/billing/credits")).json()
    assert [(h["kind"], h["credits"], h["action_label"], h["reason"]) for h in history] == [
        ("usage", -3, "Interview questions", "")
    ] * 3


@pytest.mark.usefixtures("enforced")
async def test_ai_outside_the_plan_or_the_credits_answers_from_the_rules(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    sophia = await sophia_id(sessions)
    # Interview preparation is a Plus feature: on Basic the model isn't called at all.
    provider = ScriptedProvider(GOOD)
    gated = await ask(sessions, sophia, "copilot.interview", provider)
    assert (gated.source, gated.notes, provider.calls) == ("rules", ("ai_plan_required",), [])
    # Gig drafts are on every plan, 1 credit each: Basic's 5 are spent, then the rules answer, with a note.
    for _ in range(5):
        assert (await ask(sessions, sophia, "gigs.draft", ScriptedProvider(GOOD))).source == "ai"
    provider = ScriptedProvider(GOOD)
    out = await ask(sessions, sophia, "gigs.draft", provider)
    assert (out.source, out.notes, provider.calls) == ("rules", ("ai_credits_exhausted",), [])
    used = await balance(sessions, sophia)
    assert (used.used, used.remaining) == (5, 0)  # never below zero
    # Upgrading gives the plan's allocation for this month at once.
    await give(sessions, "candidate_plus", user=sophia)
    assert (await ask(sessions, sophia, "copilot.interview", ScriptedProvider(GOOD))).source == "ai"
    summary = (await client.get(f"{API}/candidate/billing")).json()
    assert (summary["credits"]["allocation"], summary["credits"]["used"]) == (100, 8)


async def test_the_offline_mock_costs_nothing(sessions: async_sessionmaker[AsyncSession]) -> None:
    sophia = await sophia_id(sessions)
    async with sessions() as session:

        async def call(provider: object) -> str:
            return "answered"

        answer, model = await metering.run(
            session, user=sophia, action="candidate.assistant", provider=MockProvider(), call=call
        )
        assert await session.scalar(select(func.count(BillingAccount.id))) == 0
        assert await session.scalar(select(func.count(AICreditTransaction.id))) == 0
    assert model == MockProvider().model and answer


async def test_credits_renew_every_month(sessions: async_sessionmaker[AsyncSession]) -> None:
    sophia = await sophia_id(sessions)
    await ask(sessions, sophia, "gigs.draft", ScriptedProvider(GOOD))
    async with sessions() as session:
        account = await session.scalar(select(BillingAccount).where(BillingAccount.user_id == sophia))
        assert account is not None
        now = await credits.balance(session, account.id, 5)
        later = await credits.balance(session, account.id, 5, now.period_end + timedelta(hours=1))
    assert (now.used, now.remaining) == (1, 4)
    assert (later.used, later.remaining, later.period_start) == (0, 5, now.period_end)


async def test_adjustments_never_take_a_balance_below_what_was_used(sessions: async_sessionmaker[AsyncSession]) -> None:
    sophia = await sophia_id(sessions)
    for _ in range(2):
        await ask(sessions, sophia, "gigs.draft", ScriptedProvider(GOOD))
    async with sessions() as session:
        account = await session.scalar(select(BillingAccount).where(BillingAccount.user_id == sophia))
        assert account is not None
        added = await credits.adjust(session, account.id, 20, allocation=5, actor_user_id=sophia, reason="goodwill")
        assert (added.total, added.remaining) == (25, 23)
        with pytest.raises(Exception, match="below"):
            await credits.adjust(session, account.id, -24, allocation=5, actor_user_id=sophia, reason="too much")
        with pytest.raises(Exception, match="between"):
            await credits.adjust(session, account.id, 0, allocation=5, actor_user_id=sophia, reason="nothing")


@pytest.mark.skipif(not POSTGRES_URL, reason="row locking needs Postgres (TALENT_BRIDGE_TEST_POSTGRES_URL)")
@pytest.mark.usefixtures("enforced")
async def test_concurrent_requests_never_spend_more_than_the_balance(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    sophia = await sophia_id(sessions)
    async with sessions() as session:
        person = await session.get(User, sophia)
        assert person is not None
        account = await entitlements.ensure_account(session, entitlements.scope_for_candidate(person))
        await session.commit()

    async def one() -> bool:
        async with sessions() as session:
            spent = await credits.spend(
                session, account.id, 2, allocation=5, enforced=True, action="copilot.gaps", user_id=sophia
            )
            await session.commit()
            return spent is not None

    results = await asyncio.gather(*(one() for _ in range(12)))
    assert results.count(True) == 2  # 5 credits buy two 2-credit requests, however many arrive at once
    final = await balance(sessions, sophia)
    assert (final.used, final.remaining) == (4, 1)


# Jobs, seats and features


@pytest.fixture
async def sam(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    return await link(sessions, SAM["email"])


@pytest.fixture
def supabase(monkeypatch: pytest.MonkeyPatch) -> Inbox:
    """Supabase's accounts as the API reads them (tests/test_signup.py), to accept invitations with."""
    inbox = Inbox()
    monkeypatch.setattr(account_service, "find_auth_account", inbox.find)
    return inbox


@pytest.fixture
async def ada(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    """Encord's workspace admin, whom Hirvello lets invite the team. Encord has two people: Alex and Ada."""
    async with sessions() as session:
        session.add(
            User(email="ada.admin@encord.example", full_name="Ada Admin", role=UserRole.ADMIN, company_id=ENCORD)
        )
        await session.execute(update(Company).where(Company.id == ENCORD).values(members_can_invite=True))
        await session.commit()
    return await link(sessions, "ada.admin@encord.example")


async def open_jobs(sessions: async_sessionmaker[AsyncSession], company: uuid.UUID) -> int:
    async with sessions() as session:
        return await entitlements.active_jobs(session, company)


@pytest.mark.usefixtures("enforced")
async def test_a_small_business_opens_as_many_jobs_as_its_plan_allows(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession], sam: dict[str, str]
) -> None:
    already = await open_jobs(sessions, SAMS_CAFE)
    assert already >= 1  # Sam's Cafe hires already: Basic's one job is in use
    refused = await client.post(f"{API}/jobs", json=JOB, headers=sam)
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "job_limit"
    draft = await client.post(f"{API}/jobs", json={**JOB, "status": "draft"}, headers=sam)
    assert draft.status_code == 201  # drafts don't count
    assert (
        await client.patch(f"{API}/jobs/{draft.json()['id']}", json={"status": "open"}, headers=sam)
    ).status_code == 403
    await give(sessions, "small_business_pro", company=SAMS_CAFE)
    assert (
        await client.patch(f"{API}/jobs/{draft.json()['id']}", json={"status": "open"}, headers=sam)
    ).status_code == 200
    # Back on Basic (the grant ends): the open jobs stay open, nothing is closed or deleted, nothing new opens.
    async with sessions() as session:
        await session.execute(update(BillingGrant).values(revoked_at=utcnow()))
        await session.commit()
    assert await open_jobs(sessions, SAMS_CAFE) == already + 1
    summary = (await client.get(f"{API}/workspace/billing", headers=sam)).json()
    assert summary["jobs"]["over"] is True and "over_jobs" in [n["kind"] for n in summary["notices"]]
    assert (await client.post(f"{API}/jobs", json=JOB, headers=sam)).status_code == 403


@pytest.mark.usefixtures("enforced")
async def test_a_recruiting_team_without_a_plan_keeps_its_jobs_but_opens_no_new_ones(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    async with sessions() as session:
        jobs_before = await session.scalar(
            select(func.count(Job.id)).where(Job.company_id == ENCORD, Job.status == JobStatus.OPEN)
        )
    refused = await client.post(f"{API}/jobs", json={"title": "Engineer", "description": "Build things."})
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "job_limit"
    assert "plan" in refused.json()["error"]["message"].lower()
    assert len((await client.get(f"{API}/jobs")).json()) >= (jobs_before or 0)  # everything already there stays usable
    await give(sessions, "recruiter_pro", company=ENCORD)
    assert (
        await client.post(f"{API}/jobs", json={"title": "Engineer", "description": "Build things."})
    ).status_code == 201


async def test_without_enforcement_no_one_loses_what_they_have_today(
    client: AsyncClient, sam: dict[str, str], ada: dict[str, str]
) -> None:
    assert (await client.post(f"{API}/jobs", json=JOB, headers=sam)).status_code == 201  # past Basic's one job
    assert (await client.post(f"{API}/jobs", json={"title": "Engineer", "description": "Build."})).status_code == 201
    assert (await client.get(f"{API}/communication/analytics")).status_code == 200
    invited = await client.post(f"{API}/workspace/invitations", json={"email": "new@encord.example"}, headers=ada)
    assert invited.status_code == 201  # past the one seat a team without a plan would have


@pytest.mark.usefixtures("enforced")
async def test_seats_limit_invitations_and_joining(
    client: AsyncClient, anonymous: AsyncClient, sessions: async_sessionmaker[AsyncSession], ada: dict[str, str]
) -> None:
    url = f"{API}/workspace/invitations"
    refused = await client.post(url, json={"email": "new@encord.example"}, headers=ada)
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "seat_limit"  # no plan: no new seats
    await give(sessions, "recruiter_basic", company=ENCORD)  # two seats, both taken by Alex and Ada
    assert (await client.post(url, json={"email": "new@encord.example"}, headers=ada)).json()["error"][
        "code"
    ] == "seat_limit"
    await give(sessions, "recruiter_plus", company=ENCORD)  # five seats
    for email in ("one@encord.example", "two@encord.example", "three@encord.example"):
        assert (await client.post(url, json={"email": email}, headers=ada)).status_code == 201
    fourth = await client.post(url, json={"email": "four@encord.example"}, headers=ada)
    assert fourth.json()["error"]["code"] == "seat_limit"  # two members and three open invitations fill five seats
    summary = (await client.get(f"{API}/workspace/billing", headers=ada)).json()
    assert (summary["seats"]["members"], summary["seats"]["invitations"], summary["seats"]["limit"]) == (2, 3, 5)
    invitation = (await client.get(url, headers=ada)).json()[0]
    # Back to two seats (the Plus grant ends): an invitation sent while there was room can't take the team past it.
    async with sessions() as session:
        await session.execute(
            update(BillingGrant).where(BillingGrant.plan_code == "recruiter_plus").values(revoked_at=utcnow())
        )
        await session.commit()
    reinvited = await client.post(url, json={"email": invitation["email"]}, headers=ada)
    assert reinvited.json()["error"]["code"] == "seat_limit"


@pytest.mark.usefixtures("enforced")
async def test_joining_takes_a_seat_even_with_an_invitation_in_hand(
    client: AsyncClient,
    anonymous: AsyncClient,
    sessions: async_sessionmaker[AsyncSession],
    ada: dict[str, str],
    supabase: Inbox,
) -> None:
    await give(sessions, "recruiter_plus", company=ENCORD)
    created = await client.post(f"{API}/workspace/invitations", json={"email": "new@encord.example"}, headers=ada)
    assert created.status_code == 201
    async with sessions() as session:  # the plan drops to Basic's two seats before they accept
        await session.execute(
            update(BillingGrant).where(BillingGrant.plan_code == "recruiter_plus").values(revoked_at=utcnow())
        )
        await session.commit()
    await give(sessions, "recruiter_basic", company=ENCORD)
    joining = await anonymous.post(
        f"{API}/invitations/accept",
        json={"token": created.json()["token"]},
        headers=supabase.sign_up("new@encord.example"),
    )
    assert joining.status_code == 403 and joining.json()["error"]["code"] == "seat_limit"
    await give(sessions, "recruiter_plus", company=ENCORD)  # room again: the same link works
    joined = await anonymous.post(
        f"{API}/invitations/accept",
        json={"token": created.json()["token"]},
        headers=supabase.sign_up("new@encord.example"),
    )
    assert joined.status_code == 200, joined.text


@pytest.mark.usefixtures("enforced")
async def test_plan_features_are_checked_on_the_server(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    refused = await client.get(f"{API}/communication/analytics")
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "plan_upgrade_required"
    await give(sessions, "recruiter_basic", company=ENCORD)
    assert (await client.get(f"{API}/communication/analytics")).status_code == 403  # Plus and up
    await give(sessions, "recruiter_plus", company=ENCORD)
    assert (await client.get(f"{API}/communication/analytics")).status_code == 200


async def test_a_plan_never_grants_what_the_role_doesnt(
    client: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    """Billing adds limits, never permissions: a recruiter on Pro still can't change the workspace's plan or invite."""
    await give(sessions, "recruiter_pro", company=ENCORD)
    assert (await client.post(f"{API}/workspace/billing/checkout", json={"plan": "recruiter_pro"})).json()["error"][
        "code"
    ] == "billing_admins_only"
    assert (await client.post(f"{API}/workspace/invitations", json={"email": "x@encord.example"})).status_code == 403
    assert (await client.get(f"{API}/admin/billing/overview")).status_code == 403


async def test_billing_rows_are_scoped_to_their_workspace(sessions: async_sessionmaker[AsyncSession]) -> None:
    await give(sessions, "recruiter_plus", company=ENCORD)
    await give(sessions, "small_business_plus", company=SAMS_CAFE)
    async with sessions() as session:
        scope_to(session, ENCORD)
        accounts = (await session.scalars(select(BillingAccount))).all()
        grants = (await session.scalars(select(BillingGrant))).all()
        assert [a.company_id for a in accounts] == [ENCORD]
        assert {g.account_id for g in grants} == {accounts[0].id}


async def test_staff_role_is_what_decides_billing_admin(sessions: async_sessionmaker[AsyncSession]) -> None:
    from app.billing.service import Viewer

    async with sessions() as session:
        encord = await session.get(Company, ENCORD)
        alex = await session.scalar(select(User).where(User.company_id == ENCORD, User.role == UserRole.RECRUITER))
        assert encord is not None and alex is not None
        scope = entitlements.scope_for_company(encord)
        assert Viewer(alex, scope).can_manage is False
        alex.role = UserRole.ADMIN
        assert Viewer(alex, scope).can_manage is True
