"""Review Hirvello Gigs requests held for moderation. For operators, not the public.

    python -m app.db.gig_moderation list                 requests under review, with their reports
    python -m app.db.gig_moderation approve <gig id>     list it (its reports are marked reviewed)
    python -m app.db.gig_moderation remove <gig id> "why"   take it down for good; the owner sees why

A request is held when its budget is unusual for its unit, or when three different people report it
(services/gigs/service.py). Holding never deletes anything.
"""

import argparse
import asyncio
import sys
import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Gig, GigReport
from app.models.base import utcnow


async def held(session: AsyncSession) -> list[tuple[Gig, list[GigReport]]]:
    gigs = list(await session.scalars(select(Gig).where(Gig.status == "under_review").order_by(Gig.updated_at)))
    out = []
    for gig in gigs:
        reports = list(
            await session.scalars(select(GigReport).where(GigReport.gig_id == gig.id).order_by(GigReport.created_at))
        )
        out.append((gig, reports))
    return out


async def decide(session: AsyncSession, gig_id: uuid.UUID, *, approve: bool, why: str | None = None) -> Gig:
    gig = await session.get(Gig, gig_id)
    if gig is None:
        raise LookupError("No such request.")
    if approve:
        gig.status, gig.moderation_note, gig.published_at = "published", None, gig.published_at or utcnow()
    else:
        gig.status, gig.moderation_note = "removed", why or "Removed by Hirvello's moderators."
    gig.updated_at = utcnow()
    await session.execute(update(GigReport).where(GigReport.gig_id == gig.id).values(status="reviewed"))
    await session.commit()
    return gig


async def _main(args: argparse.Namespace) -> int:
    from app.core.database import dispose_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as session:
            if args.command == "list":
                rows = await held(session)
                for gig, reports in rows:
                    print(f"{gig.id}  {gig.title}  [{gig.category}]  {gig.moderation_note or ''}")
                    for report in reports:
                        print(f"    report: {report.reason}: {report.details or ''}")
                print("Nothing waiting for review." if not rows else f"{len(rows)} waiting.")
                return 0
            try:
                gig = await decide(
                    session, uuid.UUID(args.id), approve=args.command == "approve", why=getattr(args, "why", None)
                )
            except LookupError as exc:
                print(exc)
                return 1
            print(f"{gig.id}: {gig.status}")
            return 0
    finally:
        await dispose_engine()


def main() -> None:
    parser = argparse.ArgumentParser(description="Review Hirvello Gigs requests held for moderation.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    commands.add_parser("approve").add_argument("id")
    removing = commands.add_parser("remove")
    removing.add_argument("id")
    removing.add_argument("why", nargs="?")
    sys.exit(asyncio.run(_main(parser.parse_args())))


if __name__ == "__main__":
    main()
