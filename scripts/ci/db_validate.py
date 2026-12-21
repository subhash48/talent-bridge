"""Database validation: the migrations on a fresh database and on an upgraded one with data in it (docs/CI-CD.md).

    E2E_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres python scripts/ci/db_validate.py --base origin/staging \
        --released origin/main --released origin/staging

1. Lint: scripts/db/migrate.py lint --base <each released ref> (naming, released migrations unchanged, RLS on new
   tables, reviewed exceptions for destructive statements). --released defaults to --base.
2. Fresh: an empty database (with the slice of Supabase's auth schema the migrations need), every migration applied
   through the ledger, applied again to prove it's a no-op, then the integrity checks.
3. Upgrade: a database at <ref>'s migrations, loaded with <ref>'s demo data (supabase/seed.sql), then this branch's
   migrations on top, then the integrity checks: what applying a release to a database with data in it does.

Only a local server is accepted (the databases are dropped and recreated). Needs asyncpg (backend/requirements.txt).
"""

import argparse
import asyncio
import os
import subprocess
import sys
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import asyncpg

ROOT = Path(__file__).resolve().parents[2]
MIGRATE = [sys.executable, str(ROOT / "scripts" / "db" / "migrate.py")]
LOCAL = {"localhost", "127.0.0.1", "::1", "postgres"}
# The part of Supabase's auth schema the migrations and the backend read (backend/tests/conftest.py AUTH_SCHEMA).
AUTH_STUB = """
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,
  confirmation_sent_at timestamptz, invited_at timestamptz, deleted_at timestamptz, last_sign_in_at timestamptz);
create table if not exists auth.identities (id uuid primary key default gen_random_uuid(),
  user_id uuid, provider text, identity_data jsonb, email text);
"""
summary: list[str] = []


def step(ok: bool, what: str) -> bool:
    summary.append(f"- {'✅' if ok else '❌'} {what}")
    print(("PASS " if ok else "FAIL ") + what, flush=True)
    return ok


def migrate(*args: str, url: str | None = None) -> subprocess.CompletedProcess:
    env = {**os.environ, **({"DATABASE_URL": url} if url else {})}
    result = subprocess.run(
        [*MIGRATE, *args],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    print(result.stdout + result.stderr, end="", flush=True)
    return result


async def scratch_database(admin: str, label: str) -> str:
    name = f"tb_validate_{label}_{uuid.uuid4().hex[:6]}"
    connection = await asyncpg.connect(admin)
    await connection.execute(f'create database "{name}"')
    await connection.close()
    url = admin.rsplit("/", 1)[0] + f"/{name}"
    connection = await asyncpg.connect(url)
    await connection.execute(AUTH_STUB)
    await connection.close()
    return url


async def drop(admin: str, url: str) -> None:
    connection = await asyncpg.connect(admin)
    await connection.execute(f'drop database if exists "{url.rsplit("/", 1)[1]}" with (force)')
    await connection.close()


async def load_seed(url: str, sql: str) -> dict:
    connection = await asyncpg.connect(url)
    try:
        await connection.execute(sql)
        row = await connection.fetchrow(
            "select (select count(*) from users) u, (select count(*) from jobs) j, (select count(*) from applications) a"
        )
        return dict(row)
    finally:
        await connection.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--base",
        default="origin/main",
        help="the branch to upgrade from: the one this change goes into, e.g. origin/staging",
    )
    parser.add_argument(
        "--released",
        action="append",
        default=[],
        help="a branch whose migrations are applied somewhere and may not change (repeatable; default: --base)",
    )
    args = parser.parse_args()
    released = args.released or [args.base]
    admin = os.environ.get("E2E_ADMIN_URL", "postgresql://postgres@127.0.0.1:5432/postgres")
    if (urlsplit(admin).hostname or "localhost") not in LOCAL:
        print("::error::db_validate.py only runs on a local Postgres server: it creates and drops databases.")
        return 1
    host = urlsplit(admin).hostname or "localhost"
    ok = True

    ok &= step(
        migrate("lint", *[arg for ref in released for arg in ("--base", ref)]).returncode == 0,
        f"lint: migrations against {' and '.join(released)}",
    )

    fresh = asyncio.run(scratch_database(admin, "fresh"))
    try:
        ok &= step(
            migrate("apply", "--expect-host", host, url=fresh).returncode == 0,
            "fresh database: every migration applies",
        )
        again = migrate("apply", "--expect-host", host, url=fresh)
        ok &= step(
            again.returncode == 0 and "up to date" in again.stdout,
            "fresh database: applying again changes nothing",
        )
        ok &= step(
            migrate("status", "--fail-on-pending", url=fresh).returncode == 0,
            "fresh database: nothing pending",
        )
        ok &= step(
            migrate("integrity", url=fresh).returncode == 0,
            "fresh database: integrity checks",
        )
    finally:
        asyncio.run(drop(admin, fresh))

    upgraded = asyncio.run(scratch_database(admin, "upgrade"))
    try:
        base_ok = migrate("apply", "--expect-host", host, "--ref", args.base, url=upgraded).returncode == 0
        ok &= step(base_ok, f"upgrade: {args.base}'s migrations apply")
        seed = subprocess.run(
            ["git", "show", f"{args.base}:supabase/seed.sql"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if base_ok and seed.returncode == 0:
            counts = asyncio.run(load_seed(upgraded, seed.stdout))
            ok &= step(
                counts["u"] > 0 and counts["j"] > 0,
                f"upgrade: {args.base}'s demo data loaded ({counts})",
            )
        else:
            ok &= step(False, f"upgrade: {args.base}'s demo data (supabase/seed.sql) loads")
        result = migrate("apply", "--expect-host", host, url=upgraded)
        ok &= step(
            result.returncode == 0,
            "upgrade: this branch's new migrations apply on top, with data in place",
        )
        ok &= step(
            migrate("integrity", url=upgraded).returncode == 0,
            "upgrade: integrity checks",
        )
    finally:
        asyncio.run(drop(admin, upgraded))

    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as handle:
            handle.write("### Database migrations\n\n" + "\n".join(summary) + "\n\n")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
