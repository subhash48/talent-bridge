"""Who gets into which workspace (migration 029): recruiting teams only by invitation, after Hirvello approves their
organization; small businesses on their own, with a limit until they're verified; Hirvello's admin portal for its
platform admins only; and nothing a browser sends ever raising anyone's access.

Supabase's accounts are stood in for by the Inbox from test_signup (who signed up with which address, and whether
they verified it), exactly as the API reads them on Supabase.
"""

import hashlib
import uuid
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import UserRole
from app.db.seed import seed_id
from app.db.seed_data import OPENAI_RECRUITER
from app.models import Company, Job, User, WorkspaceInvitation
from app.models.base import utcnow
from app.services import account_service
from tests.conftest import ALEX_EMAIL, API, SOPHIA_AUTH, SOPHIA_EMAIL, bearer, job_id, link
from tests.test_signup import SAMS, Inbox

OPS_EMAIL = "ops@hirvello.example"
NADIA = "nadia@northwind.example"
ENCORD = seed_id("company", "encord")
SAMS_CAFE = seed_id("company", "sams-cafe")


@pytest.fixture
def supabase(monkeypatch: pytest.MonkeyPatch) -> Inbox:
    inbox = Inbox()
    monkeypatch.setattr(account_service, "find_auth_account", inbox.find)
    return inbox


@pytest.fixture
async def ops(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    """Signed in as a Hirvello platform admin, who belongs to no workspace."""
    async with sessions() as session:
        session.add(User(email=OPS_EMAIL, full_name="Olu Ops", role=UserRole.ADMIN, is_platform_admin=True))
        await session.commit()
    return await link(sessions, OPS_EMAIL)


async def _organization(
    client: AsyncClient, ops: dict[str, str], name: str = "Northwind Labs", status: str = "pending"
):
    created = await client.post(f"{API}/admin/organizations", json={"name": name, "status": status}, headers=ops)
    assert created.status_code == 201, created.text
    return created.json()


async def _invite(client: AsyncClient, ops: dict[str, str], company_id: str, email: str = NADIA, role: str = "admin"):
    response = await client.post(
        f"{API}/admin/organizations/{company_id}/invitations", json={"email": email, "role": role}, headers=ops
    )
    assert response.status_code == 201, response.text
    return response.json()


def _code(response) -> str:  # type: ignore[no-untyped-def]
    return response.json()["error"]["code"]


async def test_an_organization_is_approved_and_its_recruiter_joins_by_invitation(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox, sessions
) -> None:
    org = await _organization(client, ops)
    assert (org["mode"], org["status"], org["verified"], org["members_can_invite"]) == ("full", "pending", False, False)
    created = await _invite(client, ops, org["id"])
    token = created["token"]
    assert created["delivery"] == "not_sent" and created["link"].endswith(f"/invite/{token}")
    assert created["invitation"]["state"] == "open" and created["invitation"]["role"] == "admin"
    async with sessions() as session:  # only the token's hash is kept
        stored = await session.scalar(select(WorkspaceInvitation).where(WorkspaceInvitation.email == NADIA))
        assert stored.token_hash == hashlib.sha256(token.encode()).hexdigest() and token not in str(vars(stored))

    preview = (await anonymous.get(f"{API}/invitations/{token}")).json()
    assert preview == {
        "organization": "Northwind Labs",
        "email": NADIA,
        "role": "admin",
        "state": "open",
        "expires_at": preview["expires_at"],
        "organization_status": "pending",
    }

    # Signing up (with a password or Google) proves who Nadia is, and gives her nothing by itself.
    nadia = supabase.sign_up(NADIA)
    assert _code(await anonymous.get(f"{API}/me", headers=nadia)) == "account_not_linked"
    joined = await anonymous.post(
        f"{API}/invitations/accept", json={"token": token, "full_name": "Nadia Okafor"}, headers=nadia
    )
    assert joined.status_code == 200, joined.text
    me = joined.json()
    assert (me["role"], me["full_name"], me["workspace"]["name"], me["workspace"]["status"]) == (
        "admin",
        "Nadia Okafor",
        "Northwind Labs",
        "pending",
    )
    # Waiting for approval: signed in, but the workspace doesn't open.
    waiting = await anonymous.get(f"{API}/candidates", headers=nadia)
    assert waiting.status_code == 403 and _code(waiting) == "workspace_pending"
    assert (await anonymous.get(f"{API}/me", headers=nadia)).status_code == 200

    approved = await client.patch(f"{API}/admin/organizations/{org['id']}", json={"status": "active"}, headers=ops)
    assert (approved.json()["status"], approved.json()["verified"]) == ("active", True)
    assert (await anonymous.get(f"{API}/candidates", headers=nadia)).json()["total"] == 0
    assert (await anonymous.get(f"{API}/jobs", headers=nadia)).json() == []

    # The link works once.
    again = await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=nadia)
    assert again.status_code == 410 and _code(again) == "invitation_used"
    someone = supabase.sign_up("someone@northwind.example")
    assert (
        _code(await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=someone))
        == "invitation_used"
    )
    assert (await anonymous.get(f"{API}/invitations/{token}")).json()["state"] == "accepted"

    trail = (await client.get(f"{API}/admin/audit", headers=ops)).json()
    actions = [entry["action"] for entry in trail]
    for action in ("organization.created", "invitation.created", "invitation.accepted", "organization.status_changed"):
        assert action in actions, action
    approval = next(entry for entry in trail if entry["action"] == "organization.status_changed")
    assert (approval["actor"], approval["actor_role"], approval["details"]) == (
        OPS_EMAIL,
        "platform_admin",
        {"from": "pending", "to": "active"},
    )
    assert next(entry for entry in trail if entry["action"] == "invitation.accepted")["actor"] == NADIA


async def test_an_invitation_works_only_for_the_verified_address_it_was_sent_to(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox
) -> None:
    org = await _organization(client, ops, status="active")
    token = (await _invite(client, ops, org["id"], role="recruiter"))["token"]
    forwarded = supabase.sign_up("friend@elsewhere.example")
    wrong = await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=forwarded)
    assert wrong.status_code == 403 and _code(wrong) == "invitation_wrong_email"
    elsewhere = supabase.sign_up("someone@elsewhere.example", verified=False)
    named = await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=elsewhere)
    assert named.status_code == 403 and _code(named) == "invitation_wrong_email"
    unverified = supabase.sign_up(NADIA, verified=False)
    refused = await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=unverified)
    assert refused.status_code == 403 and _code(refused) == "email_not_verified"
    assert (await anonymous.post(f"{API}/invitations/accept", json={"token": token})).status_code == 401
    # Still usable by the right person afterwards.
    assert (await anonymous.get(f"{API}/invitations/{token}")).json()["state"] == "open"
    nadia = supabase.sign_up(NADIA)
    me = (await anonymous.post(f"{API}/invitations/accept", json={"token": token}, headers=nadia)).json()
    assert (me["role"], me["workspace"]["status"]) == ("recruiter", "active")


async def test_expired_replaced_and_revoked_invitations_stop_working(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox, sessions
) -> None:
    org = await _organization(client, ops, status="active")
    first = (await _invite(client, ops, org["id"]))["token"]
    second = await _invite(client, ops, org["id"])  # a new invitation replaces the open one
    nadia = supabase.sign_up(NADIA)
    replaced = await anonymous.post(f"{API}/invitations/accept", json={"token": first}, headers=nadia)
    assert replaced.status_code == 410 and _code(replaced) == "invitation_revoked"

    async with sessions() as session:
        await session.execute(
            update(WorkspaceInvitation)
            .where(WorkspaceInvitation.id == uuid.UUID(second["invitation"]["id"]))
            .values(created_at=utcnow() - timedelta(days=9), expires_at=utcnow() - timedelta(days=2))
        )
        await session.commit()
    assert (await anonymous.get(f"{API}/invitations/{second['token']}")).json()["state"] == "expired"
    expired = await anonymous.post(f"{API}/invitations/accept", json={"token": second["token"]}, headers=nadia)
    assert expired.status_code == 410 and _code(expired) == "invitation_expired"

    third = await _invite(client, ops, org["id"])
    revoked = await client.post(f"{API}/admin/invitations/{third['invitation']['id']}/revoke", headers=ops)
    assert revoked.json()["state"] == "revoked"
    assert _code(await anonymous.post(f"{API}/invitations/accept", json={"token": third["token"]}, headers=nadia)) == (
        "invitation_revoked"
    )
    unknown = await anonymous.get(f"{API}/invitations/{'x' * 43}")
    assert unknown.status_code == 404 and _code(unknown) == "invitation_not_found"
    assert (await anonymous.get(f"{API}/me", headers=nadia)).json()["error"]["code"] == "account_not_linked"


async def test_candidates_and_other_workspaces_people_are_not_invited(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox
) -> None:
    org = await _organization(client, ops, status="active")
    url = f"{API}/admin/organizations/{org['id']}/invitations"
    candidate = await client.post(url, json={"email": SOPHIA_EMAIL}, headers=ops)
    assert candidate.status_code == 409 and _code(candidate) == "candidate_email"
    other = await client.post(url, json={"email": OPENAI_RECRUITER["email"]}, headers=ops)
    assert other.status_code == 409 and _code(other) == "account_conflict"
    member = await client.post(
        f"{API}/admin/organizations/{ENCORD}/invitations", json={"email": ALEX_EMAIL}, headers=ops
    )
    assert member.status_code == 409 and _code(member) == "already_member"
    bad_role = await client.post(url, json={"email": NADIA, "role": "candidate"}, headers=ops)
    assert bad_role.status_code == 422
    # A small business's owner can't be invited into a recruiting team's workspace either: one sign-in, one workspace.
    owner = supabase.sign_up("owner@corner-shop.example")
    assert (await anonymous.post(f"{API}/accounts/workspace", json=SAMS, headers=owner)).status_code == 200
    owned = await client.post(url, json={"email": "owner@corner-shop.example"}, headers=ops)
    assert owned.status_code == 409 and _code(owned) == "account_conflict"


async def test_only_platform_admins_open_the_admin_portal(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox, sessions
) -> None:
    sam = await link(sessions, "sam@samscafe.example")
    stranger = supabase.sign_up("stranger@example.org")
    for headers in ({}, stranger):
        assert (await anonymous.get(f"{API}/admin/organizations", headers=headers)).status_code in (401, 403)
    for path in (f"{API}/admin/organizations", f"{API}/admin/audit", f"{API}/admin/organizations/{ENCORD}"):
        for who in (None, sam):  # Alex (a recruiter), Sam (a workspace admin)
            assert (await client.get(path, headers=who or {})).status_code == 403, path
        assert (await client.get(path)).status_code == 403
    assert (
        await client.get(f"{API}/admin/organizations", headers={"Authorization": f"Bearer {'x'}"})
    ).status_code == 401
    sophia = await anonymous.get(f"{API}/admin/organizations", headers=bearer(SOPHIA_AUTH))
    assert sophia.status_code == 403
    writes = [
        ("POST", "/admin/organizations", {"name": "Self Made Inc", "status": "active"}),
        ("PATCH", f"/admin/organizations/{SAMS_CAFE}", {"mode": "full", "verified": True}),
        ("POST", f"/admin/organizations/{ENCORD}/invitations", {"email": "me@encord.example", "role": "admin"}),
    ]
    for method, path, body in writes:
        for who in (None, sam):
            response = await client.request(method, f"{API}{path}", json=body, headers=who or {})
            assert response.status_code == 403, (method, path, response.text)
    assert (await client.get(f"{API}/me")).json()["is_platform_admin"] is False
    assert (await client.get(f"{API}/me", headers=ops)).json()["is_platform_admin"] is True
    assert len((await client.get(f"{API}/admin/organizations", headers=ops)).json()) >= 3


async def test_nothing_a_browser_sends_raises_its_own_access(
    client: AsyncClient, anonymous: AsyncClient, supabase: Inbox, sessions
) -> None:
    sam = await link(sessions, "sam@samscafe.example")
    # A small business can't make itself a recruiting team, by any route.
    full = await client.patch(f"{API}/workspace", json={"mode": "full"}, headers=sam)
    assert full.status_code == 403 and _code(full) == "mode_change_not_allowed"
    sneaky = await client.patch(
        f"{API}/workspace",
        json={"name": "Sam's Cafe", "is_platform_admin": True, "members_can_invite": True},
        headers=sam,
    )
    assert sneaky.status_code == 200
    me = (await client.get(f"{API}/me", headers=sam)).json()
    assert (me["workspace"]["mode"], me["workspace"]["can_invite"], me["is_platform_admin"]) == ("simple", False, False)
    team = await client.post(f"{API}/workspace/invitations", json={"email": "friend@samscafe.example"}, headers=sam)
    assert team.status_code == 403 and _code(team) == "invites_not_allowed"
    # Nor reach another workspace's data.
    assert (await client.get(f"{API}/jobs/{job_id('ML Engineer')}", headers=sam)).status_code == 404
    # A new sign-in asking for a recruiting workspace gets nothing.
    newcomer = supabase.sign_up("lead@agency.example")
    asked = await anonymous.post(f"{API}/accounts/workspace", json={**SAMS, "mode": "full"}, headers=newcomer)
    assert asked.status_code == 403 and _code(asked) == "recruiters_by_invitation"
    assert _code(await anonymous.get(f"{API}/candidates", headers=newcomer)) == "account_not_linked"
    async with sessions() as session:
        assert (await session.get(Company, SAMS_CAFE)).workspace_mode == "simple"


async def test_suspended_workspaces_and_people_are_refused(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], sessions
) -> None:
    sam = await link(sessions, "sam@samscafe.example")
    board = (await anonymous.get(f"{API}/careers/search", params={"q": "Sam's Cafe", "limit": 50})).json()["total"]
    assert board > 0
    suspended = await client.patch(f"{API}/admin/organizations/{SAMS_CAFE}", json={"status": "suspended"}, headers=ops)
    assert suspended.json()["status"] == "suspended"
    refused = await client.get(f"{API}/jobs", headers=sam)
    assert refused.status_code == 403 and _code(refused) == "workspace_suspended"
    assert (await client.get(f"{API}/me", headers=sam)).json()["workspace"]["status"] == "suspended"
    assert (await anonymous.get(f"{API}/careers/search", params={"q": "Sam's Cafe", "limit": 50})).json()["total"] == 0
    await client.patch(f"{API}/admin/organizations/{SAMS_CAFE}", json={"status": "rejected"}, headers=ops)
    assert _code(await client.get(f"{API}/jobs", headers=sam)) == "workspace_rejected"
    await client.patch(f"{API}/admin/organizations/{SAMS_CAFE}", json={"status": "active"}, headers=ops)
    assert (await client.get(f"{API}/jobs", headers=sam)).status_code == 200

    async with sessions() as session:
        alex = await session.scalar(select(User).where(User.email == ALEX_EMAIL))
        ops_id = await session.scalar(select(User.id).where(User.email == OPS_EMAIL))
    off = await client.patch(f"{API}/admin/members/{alex.id}", json={"disabled": True}, headers=ops)
    assert off.json()["disabled"] is True
    blocked = await client.get(f"{API}/me")
    assert blocked.status_code == 403 and _code(blocked) == "account_disabled"
    assert (await client.get(f"{API}/candidates")).status_code == 403
    await client.patch(f"{API}/admin/members/{alex.id}", json={"disabled": False}, headers=ops)
    assert (await client.get(f"{API}/me")).status_code == 200
    own = await client.patch(f"{API}/admin/members/{ops_id}", json={"disabled": True}, headers=ops)
    assert own.status_code == 403 and _code(own) == "own_account"
    actions = [entry["action"] for entry in (await client.get(f"{API}/admin/audit", headers=ops)).json()]
    assert {"member.suspended", "member.restored", "organization.status_changed"} <= set(actions)


async def test_team_invitations_need_hirvellos_permission_and_stay_in_the_workspace(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox, sessions
) -> None:
    async with sessions() as session:
        session.add(
            User(email="ada.admin@encord.example", full_name="Ada Admin", role=UserRole.ADMIN, company_id=ENCORD)
        )
        await session.commit()
    ada = await link(sessions, "ada.admin@encord.example")
    url = f"{API}/workspace/invitations"
    assert _code(await client.post(url, json={"email": "new@encord.example"}, headers=ada)) == "invites_not_allowed"
    assert _code(await client.post(url, json={"email": "new@encord.example"})) == "invites_not_allowed"  # Alex
    allowed = await client.patch(f"{API}/admin/organizations/{ENCORD}", json={"members_can_invite": True}, headers=ops)
    assert allowed.json()["members_can_invite"] is True
    assert (await client.get(f"{API}/me", headers=ada)).json()["workspace"]["can_invite"] is True
    assert (await client.get(f"{API}/me")).json()["workspace"]["can_invite"] is False  # Alex is a recruiter
    created = await client.post(url, json={"email": "new@encord.example", "role": "admin"}, headers=ada)
    assert created.status_code == 201 and created.json()["invitation"]["role"] == "recruiter"  # admins are Hirvello's
    invitation_id = created.json()["invitation"]["id"]
    assert [item["id"] for item in (await client.get(url, headers=ada)).json()] == [invitation_id]

    # OpenAI's admin, also allowed to invite, never sees or touches Encord's.
    async with sessions() as session:
        await session.execute(update(User).where(User.email == OPENAI_RECRUITER["email"]).values(role=UserRole.ADMIN))
        await session.execute(
            update(Company).where(Company.id == seed_id("company", "openai")).values(members_can_invite=True)
        )
        await session.commit()
    julia = await link(sessions, OPENAI_RECRUITER["email"])
    assert (await client.get(url, headers=julia)).json() == []
    assert (await client.post(f"{url}/{invitation_id}/revoke", headers=julia)).status_code == 404
    new = supabase.sign_up("new@encord.example")
    joined = await anonymous.post(f"{API}/invitations/accept", json={"token": created.json()["token"]}, headers=new)
    assert (joined.json()["role"], joined.json()["workspace"]["name"]) == ("recruiter", "Encord")


async def test_an_unverified_small_business_has_three_open_public_jobs(
    client: AsyncClient, anonymous: AsyncClient, ops: dict[str, str], supabase: Inbox
) -> None:
    owner = supabase.sign_up("owner@corner-shop.example")
    me = (await anonymous.post(f"{API}/accounts/workspace", json=SAMS, headers=owner)).json()
    job = {"title": "Barista", "location": "Portland, OR", "description": "Morning shifts at the counter."}
    for number in range(3):
        posted = await anonymous.post(f"{API}/jobs", json={**job, "title": f"Barista {number}"}, headers=owner)
        assert posted.status_code == 201, posted.text
    capped = await anonymous.post(f"{API}/jobs", json=job, headers=owner)
    assert capped.status_code == 403 and _code(capped) == "publish_limit"
    draft = (await anonymous.post(f"{API}/jobs", json={**job, "status": "draft"}, headers=owner)).json()
    private = await anonymous.post(f"{API}/jobs", json={**job, "visibility": "private"}, headers=owner)
    assert draft["status"] == "draft" and private.status_code == 201
    opening = await anonymous.patch(f"{API}/jobs/{draft['id']}", json={"status": "open"}, headers=owner)
    assert opening.status_code == 403 and _code(opening) == "publish_limit"
    going_public = await anonymous.patch(
        f"{API}/jobs/{private.json()['id']}", json={"visibility": "public"}, headers=owner
    )
    assert _code(going_public) == "publish_limit"
    # Editing an open job is never limited.
    open_jobs = [
        item for item in (await anonymous.get(f"{API}/jobs", headers=owner)).json() if item["status"] == "open"
    ]
    edited = await anonymous.patch(f"{API}/jobs/{open_jobs[0]['id']}", json={"title": "Head Barista"}, headers=owner)
    assert edited.status_code == 200
    # Once Hirvello verifies the business, the limit goes.
    await client.patch(f"{API}/admin/organizations/{me['workspace']['id']}", json={"verified": True}, headers=ops)
    assert (
        await anonymous.patch(f"{API}/jobs/{draft['id']}", json={"status": "open"}, headers=owner)
    ).status_code == 200
    assert (await anonymous.get(f"{API}/me", headers=owner)).json()["workspace"]["verified"] is True


async def test_a_recruiting_workspaces_jobs_are_never_capped(client: AsyncClient, sessions) -> None:
    async with sessions() as session:
        await session.execute(update(Company).where(Company.id == ENCORD).values(verified_at=None))
        await session.commit()
        before = len((await session.scalars(select(Job).where(Job.company_id == ENCORD))).all())
    for number in range(4):
        posted = await client.post(f"{API}/jobs", json={"title": f"Engineer {number}", "description": "Build things."})
        assert posted.status_code == 201
    async with sessions() as session:
        assert len((await session.scalars(select(Job).where(Job.company_id == ENCORD))).all()) == before + 4
