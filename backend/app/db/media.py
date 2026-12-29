"""Recordings and what was read from them: retention, holds and the private bucket. For operators.

    python -m app.db.media sweep [--all-strays]               delete what is past its date (run it on a scheduler)
    python -m app.db.media status                             how much is kept, by state. Counts only
    python -m app.db.media hold <application id> --reason ... keep an application's recordings and submission
    python -m app.db.media release <application id>           end that hold
    python -m app.db.media ensure-bucket                      create the private bucket (MEDIA_STORAGE=supabase)

Nothing runs the sweep on its own: how long hiring records are kept is the employer's and the law's to say, so the
periods are settings (MEDIA_RETENTION_DAYS, SUBMISSION_RETENTION_DAYS, DRAFT_RETENTION_DAYS, ORPHAN_UPLOAD_HOURS)
and the schedule is the operator's. It never prints a candidate's name, words or a storage key.

Run it against the database the recording store belongs to, one store per environment: a file in the store that
this database has no record of is removed. When that would be most of the store the sweep leaves them all and
says so, because the likelier cause is the wrong DATABASE_URL; --all-strays removes them anyway.
"""

import argparse
import asyncio
import uuid

from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.database import dispose_engine, get_sessionmaker
from app.integrations.media_storage import MediaStorageError, SupabaseMediaStorage, get_media_storage
from app.models import ApplicationDraft, ApplicationMedia, ApplicationSubmission, MediaAccessGrant
from app.services.intake import retention


async def _sweep(all_strays: bool = False) -> None:
    async with get_sessionmaker()() as session:
        done = await retention.sweep(session, get_media_storage(), all_strays=all_strays)
    for name, count in done.items():
        print(f"{name.replace('_', ' ')}: {count}")
    if done.get("stray_objects_left"):
        print(
            "Most of the recording store has no record in this database, so none of those files were removed. "
            "Check that DATABASE_URL and the store belong to the same environment; if they do, run the sweep "
            "again with --all-strays."
        )


async def _status() -> None:
    settings = get_settings()
    async with get_sessionmaker()() as session:
        print(f"guided applications: {'on' if settings.guided_applications_on else 'off'}")
        store = get_media_storage()
        print(f"recording store: {store.name if store else 'none'}")
        for label, column, model in (
            ("recordings", ApplicationMedia.status, ApplicationMedia),
            ("drafts", ApplicationDraft.status, ApplicationDraft),
            ("access requests", MediaAccessGrant.status, MediaAccessGrant),
        ):
            rows = await session.execute(select(column, func.count()).select_from(model).group_by(column))
            counts = ", ".join(f"{status} {count}" for status, count in sorted(rows.all())) or "none"
            print(f"{label}: {counts}")
        held = await session.scalar(
            select(func.count()).select_from(ApplicationMedia).where(ApplicationMedia.retention_hold.is_(True))
        )
        emptied = await session.scalar(
            select(func.count())
            .select_from(ApplicationSubmission)
            .where(ApplicationSubmission.redacted_at.is_not(None))
        )
        print(f"recordings on hold: {held or 0}")
        print(f"submissions emptied by retention: {emptied or 0}")
        print(
            f"periods: recordings {settings.media_retention_days} days, submissions "
            f"{settings.submission_retention_days} days, drafts {settings.draft_retention_days} days, unfinished "
            f"uploads {settings.orphan_upload_hours} hours, approvals {settings.media_grant_days} days"
        )


async def _hold(application_id: uuid.UUID, reason: str | None) -> None:
    async with get_sessionmaker()() as session:
        changed = await retention.hold(session, application_id, reason)
    print(f"{'Held' if reason else 'Released'}: {changed} records.")


async def _ensure_bucket() -> None:
    store = get_media_storage()
    if not isinstance(store, SupabaseMediaStorage):
        raise SystemExit("MEDIA_STORAGE isn't supabase (or SUPABASE_URL / SUPABASE_SECRET_KEY are missing).")
    try:
        print(f"Bucket: {await store.ensure_bucket()} (private).")
    except MediaStorageError as error:
        raise SystemExit(str(error)) from None


async def main() -> None:
    parser = argparse.ArgumentParser(description="Retention of application recordings and submissions.")
    commands = parser.add_subparsers(dest="command", required=True)
    sweep = commands.add_parser("sweep", help="delete what is past its date")
    sweep.add_argument(
        "--all-strays",
        action="store_true",
        help="remove files with no record here even when that is most of the store (check the database first)",
    )
    commands.add_parser("status", help="how much is kept (counts only)")
    hold = commands.add_parser("hold", help="keep an application's recordings and submission")
    hold.add_argument("application", type=uuid.UUID)
    hold.add_argument("--reason", required=True, help="why it must be kept (for example a legal claim's reference)")
    release = commands.add_parser("release", help="end a hold")
    release.add_argument("application", type=uuid.UUID)
    commands.add_parser("ensure-bucket", help="create the private bucket")
    args = parser.parse_args()
    try:
        if args.command == "sweep":
            await _sweep(args.all_strays)
        elif args.command == "status":
            await _status()
        elif args.command == "hold":
            await _hold(args.application, args.reason.strip()[:300])
        elif args.command == "release":
            await _hold(args.application, None)
        else:
            await _ensure_bucket()
    finally:
        await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
