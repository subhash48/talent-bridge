"""Run Hirvello's platform from the command line. For Hirvello's operators, never the public.

    python -m app.db.platform grant EMAIL [--name "Full Name"]   make someone a platform admin (the admin portal)
    python -m app.db.platform revoke EMAIL                       take that away
    python -m app.db.platform list                               platform admins and every organization
    python -m app.db.platform organization "Acme Corp" [--location "Austin, TX"] [--website URL] [--active]
    python -m app.db.platform status SLUG pending|active|suspended|rejected
    python -m app.db.platform invite EMAIL --organization SLUG [--admin] [--name "Full Name"]

Platform admin access is granted only here, never through the API. `grant` needs the person to have a Supabase sign-in
already (Authentication > Users, or they signed up); a candidate can't be granted it. The rest is also in the admin
portal (/admin), which is the usual way: `organization` makes a recruiting organization's workspace (pending unless
--active), and `invite` prints the invitation link (it's emailed too when an email provider or the Supabase secret key
is configured). Links use FRONTEND_URL. Every change is in the audit trail as the operator's.
"""

import argparse
import asyncio
import sys

from sqlalchemy import func, select

from app.core.config import settings
from app.core.database import dispose_engine, get_sessionmaker
from app.core.enums import CompanyStatus, UserRole
from app.core.errors import AppError
from app.integrations.email import get_email_provider
from app.integrations.supabase_admin import get_supabase_admin
from app.models import Company, User
from app.schemas.invitations import OrganizationCreate, OrganizationUpdate
from app.services import account_service, audit, invitation_service, organization_service

OPERATOR = "operator"  # the actor_role of changes made here


async def grant(email: str, name: str | None) -> int:
    email = email.strip().lower()
    async with get_sessionmaker()() as session:
        user = await session.scalar(select(User).where(User.email == email))
        if user is not None and user.role == UserRole.CANDIDATE:
            print(f"{email} is a candidate's account. Platform admins use a Hirvello staff address.")
            return 1
        if user is None:
            account = await account_service.find_auth_account(session, email=email)
            if account is None:
                print(f"No Supabase sign-in uses {email}. Add it under Authentication > Users, then try again.")
                return 1
            if await session.scalar(select(User.id).where(User.auth_user_id == account.id)):
                print("That Supabase sign-in is already linked to someone else in Hirvello.")
                return 1
            user = User(
                email=email, full_name=name or email.split("@")[0], role=UserRole.ADMIN, auth_user_id=account.id
            )
            session.add(user)
        user.is_platform_admin = True
        await session.flush()
        await audit.record(
            session, "platform.admin_granted", actor=None, actor_role=OPERATOR, entity_type="user", entity_id=user.id
        )
        await session.commit()
    print(f"{email} is a platform admin: they sign in as usual and open /admin.")
    return 0


async def revoke(email: str) -> int:
    async with get_sessionmaker()() as session:
        user = await session.scalar(select(User).where(User.email == email.strip().lower()))
        if user is None or not user.is_platform_admin:
            print(f"{email} isn't a platform admin.")
            return 1
        user.is_platform_admin = False
        await audit.record(
            session, "platform.admin_revoked", actor=None, actor_role=OPERATOR, entity_type="user", entity_id=user.id
        )
        await session.commit()
    print(f"{email} is no longer a platform admin.")
    return 0


async def list_all() -> int:
    async with get_sessionmaker()() as session:
        admins = (
            await session.scalars(select(User.email).where(User.is_platform_admin.is_(True)).order_by(User.email))
        ).all()
        print("Platform admins: " + (", ".join(admins) or "nobody yet"))
        for org in await organization_service.list_organizations(session):
            verified = "verified" if org.verified else "unverified"
            print(
                f"  {org.slug:<30} {org.mode.value:<7} {org.status.value:<10} {verified:<11} {org.members} people  {org.name}"
            )
    return 0


async def organization(name: str, location: str | None, website: str | None, active: bool) -> int:
    async with get_sessionmaker()() as session:
        data = OrganizationCreate(
            name=name, location=location, website=website, status="active" if active else "pending"
        )
        org = await organization_service.create(session, None, data, actor_role=OPERATOR)
    print(f"Added {org.name} ({org.status.value}): slug {org.slug}. Invite its people with `invite`.")
    return 0


async def status(slug: str, value: str) -> int:
    async with get_sessionmaker()() as session:
        company = await session.scalar(select(Company).where(func.lower(Company.slug) == slug.lower()))
        if company is None:
            print(f"No organization has the slug {slug}. `list` shows them.")
            return 1
        data = OrganizationUpdate(status=CompanyStatus(value))
        org = await organization_service.update(session, None, company.id, data, actor_role=OPERATOR)
    print(f"{org.name} is now {org.status.value}.")
    return 0


async def invite(email: str, slug: str, as_admin: bool, name: str | None) -> int:
    async with get_sessionmaker()() as session:
        company = await session.scalar(select(Company).where(func.lower(Company.slug) == slug.lower()))
        if company is None:
            print(f"No organization has the slug {slug}. `list` shows them.")
            return 1
        try:
            created = await invitation_service.create(
                session,
                company=company,
                email=email,
                role=UserRole.ADMIN if as_admin else UserRole.RECRUITER,
                full_name=name,
                inviter=None,
                inviter_role=OPERATOR,
                email_provider=get_email_provider(),
                supabase_admin=get_supabase_admin(),
            )
        except AppError as exc:
            print(exc.message)
            return 1
    sent = {"email": "Emailed.", "supabase": "Emailed by Supabase.", "not_sent": "Not emailed: send them the link."}
    print(f"Invited {email} to {company.name}. {sent[created.delivery]}")
    print(f"Link (works once, until {created.invitation.expires_at:%Y-%m-%d %H:%M} UTC): {created.link}")
    if "localhost" in settings.frontend_url:
        print("FRONTEND_URL is a localhost address here: set it to the live site before inviting real people.")
    return 0


async def _main(args: argparse.Namespace) -> int:
    try:
        if args.command == "grant":
            return await grant(args.email, args.name)
        if args.command == "revoke":
            return await revoke(args.email)
        if args.command == "list":
            return await list_all()
        if args.command == "organization":
            return await organization(args.name, args.location, args.website, args.active)
        if args.command == "status":
            return await status(args.slug, args.status)
        return await invite(args.email, args.organization, args.admin, args.name)
    finally:
        await dispose_engine()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Hirvello's platform: admins, organizations, invitations.")
    commands = parser.add_subparsers(dest="command", required=True)
    granting = commands.add_parser("grant")
    granting.add_argument("email")
    granting.add_argument("--name")
    commands.add_parser("revoke").add_argument("email")
    commands.add_parser("list")
    org = commands.add_parser("organization")
    org.add_argument("name")
    org.add_argument("--location")
    org.add_argument("--website")
    org.add_argument("--active", action="store_true")
    status_parser = commands.add_parser("status")
    status_parser.add_argument("slug")
    status_parser.add_argument("status", choices=[status.value for status in CompanyStatus])
    inviting = commands.add_parser("invite")
    inviting.add_argument("email")
    inviting.add_argument("--organization", required=True)
    inviting.add_argument("--admin", action="store_true")
    inviting.add_argument("--name")
    sys.exit(asyncio.run(_main(parser.parse_args())))


if __name__ == "__main__":
    main()
