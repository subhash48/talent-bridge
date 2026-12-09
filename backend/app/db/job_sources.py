"""Manage the employer job feeds Hirvello collects. For operators, not the public.

    python -m app.db.job_sources list
    python -m app.db.job_sources add greenhouse acme "Acme" --basis employer_authorized \\
        --note "Jane Doe (Head of Talent) agreed by email on 2026-12-01" [--website https://acme.com] [--region eu]
    python -m app.db.job_sources enable <source id>     start collecting (and listing) it
    python -m app.db.job_sources disable <source id>    stop: its postings leave the board at once
    python -m app.db.job_sources run [<source id>]      collect now: every enabled source, or one

Public access to a feed is not permission to republish its jobs. A source can only be added with the basis for
listing it: the employer authorised it (and the note says who and when), or the feed is the deployment's own
company's. Sources are added disabled; enabling one is a separate, deliberate step. Run `run` from a scheduler
(cron) to keep postings verified, or set JOB_FEED_REFRESH_MINUTES to collect from the API process itself.
"""

import argparse
import asyncio
import sys
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import FeedProvider, FeedRegion, PermissionBasis
from app.models import JobSource
from app.services import job_feeds


async def add(
    session: AsyncSession,
    provider: FeedProvider,
    board: str,
    company: str,
    basis: PermissionBasis,
    note: str,
    *,
    website: str | None = None,
    logo: str | None = None,
    region: FeedRegion = FeedRegion.GLOBAL,
) -> JobSource:
    if not note.strip():
        raise ValueError("Record who gave permission and when (--note).")
    for url in (website, logo):
        if url is not None and not url.startswith("https://"):
            raise ValueError("Website and logo addresses must start with https://")
    source = JobSource(
        id=uuid.uuid4(),
        provider=provider,
        board=board.strip(),
        region=region,
        company_name=company.strip(),
        company_website=website,
        company_logo_url=logo,
        enabled=False,
        permission_basis=basis,
        permission_note=note.strip(),
    )
    session.add(source)
    await session.flush()
    return source


def describe(source: JobSource) -> str:
    state = "enabled" if source.enabled else "disabled"
    last = (
        f"last run {source.last_run_at:%Y-%m-%d %H:%M} UTC: {source.last_status}"
        + (f" ({source.last_job_count} postings)" if source.last_status == "ok" else f" ({source.last_error})")
        if source.last_run_at
        else "never run"
    )
    return (
        f"{source.id}  {source.provider.label:<10} {source.board:<24} {source.company_name}  [{state}]\n"
        f"    permission: {source.permission_basis.value}: {source.permission_note}\n    {last}"
    )


async def _main(args: argparse.Namespace) -> int:
    from app.core.database import dispose_engine, get_sessionmaker

    factory = get_sessionmaker()
    try:
        if args.command == "run":
            if args.id:
                async with factory() as session:
                    source = await session.get(JobSource, uuid.UUID(args.id))
                    if source is None:
                        print("No such source.")
                        return 1
                    import httpx

                    async with httpx.AsyncClient(timeout=job_feeds.FEED_TIMEOUT_SECONDS) as client:
                        results = [await job_feeds.run_source(session, source, client)]
                    await session.commit()
            else:
                results = await job_feeds.run_enabled(factory)
            for result in results:
                outcome = (
                    f"{result.listed} in the feed, {result.added} new, {result.expired} expired"
                    if result.ok
                    else result.error
                )
                print(f"{result.source_id}: {'ok' if result.ok else 'failed'}: {outcome}")
            return 0 if all(result.ok for result in results) else 1

        async with factory() as session:
            if args.command == "list":
                sources = list(await session.scalars(select(JobSource).order_by(JobSource.created_at)))
                print("\n".join(describe(source) for source in sources) or "No job sources yet.")
                return 0
            if args.command == "add":
                try:
                    source = await add(
                        session,
                        FeedProvider(args.provider),
                        args.board,
                        args.company,
                        PermissionBasis(args.basis),
                        args.note,
                        website=args.website,
                        logo=args.logo,
                        region=FeedRegion(args.region),
                    )
                except ValueError as exc:
                    print(exc)
                    return 1
                await session.commit()
                print(f"Added (disabled): {describe(source)}")
                return 0
            source = await session.get(JobSource, uuid.UUID(args.id))
            if source is None:
                print("No such source.")
                return 1
            source.enabled = args.command == "enable"
            await session.commit()
            print(describe(source))
            return 0
    finally:
        await dispose_engine()


def main() -> None:
    parser = argparse.ArgumentParser(description="Manage the employer job feeds Hirvello collects.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="every source, its permission and its last run")
    adding = commands.add_parser("add", help="register a feed (added disabled)")
    adding.add_argument("provider", choices=[provider.value for provider in FeedProvider])
    adding.add_argument("board", help="the board's name in the provider's URL")
    adding.add_argument("company", help="the employer's name as it should appear")
    adding.add_argument("--basis", required=True, choices=[basis.value for basis in PermissionBasis])
    adding.add_argument("--note", required=True, help="who gave permission, and when")
    adding.add_argument("--website")
    adding.add_argument("--logo")
    adding.add_argument("--region", default=FeedRegion.GLOBAL.value, choices=[region.value for region in FeedRegion])
    for name in ("enable", "disable"):
        commands.add_parser(name).add_argument("id")
    commands.add_parser("run", help="collect now").add_argument("id", nargs="?")
    sys.exit(asyncio.run(_main(parser.parse_args())))


if __name__ == "__main__":
    main()
