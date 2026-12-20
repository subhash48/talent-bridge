"""Supabase migrations for the pipelines and for people: check them, see what a database lacks, apply what it lacks.

    python scripts/db/migrate.py lint [--base origin/main ...]  # static checks, no database
    python scripts/db/migrate.py status    [--env DATABASE_URL]  # applied and pending (read-only)
    python scripts/db/migrate.py integrity [--env DATABASE_URL]  # invalid constraints and indexes (read-only)
    python scripts/db/migrate.py apply     [--env DATABASE_URL] --expect-host <host> [--ref <git ref>] [--dry-run]
    python scripts/db/migrate.py baseline  [--env DATABASE_URL] --expect-host <host> --through 029

The database URL is read from the environment variable --env names (default DATABASE_URL), never from the command
line, and only its host is ever printed. `apply` and `baseline` refuse to run unless --expect-host matches that host,
so a URL for the wrong database can't be used by accident.

The ledger is supabase_migrations.schema_migrations, the table the Supabase CLI uses (`supabase migration list`), one
row per applied file (version "029", name "onboarding_access"). Each migration runs in its own transaction together
with its ledger row: it is applied completely or not at all. A database whose migrations were applied by hand before
this ledger existed needs `baseline` once (docs/CI-CD.md, Database migrations).

`lint` enforces the rules in docs/CI-CD.md:
  - files are NNN_name.sql, numbered 001 upwards without gaps or repeats;
  - a migration that is already in a --base branch (main: production; staging) never changes and is never removed;
    any other migration is new;
  - a new migration enables row-level security on every table it creates (tests/test_rls.py checks the result);
  - a new migration has no BEGIN/COMMIT (the runner adds the transaction) and no CREATE INDEX CONCURRENTLY;
  - a new migration that drops, truncates, deletes, renames, retypes or tightens existing data carries a line
    `-- migration-review: <why it's safe and how the running code copes>`: the reviewed exception.

Exit codes: 0 fine, 1 a check failed, 3 `status --fail-on-pending` found pending migrations.
"""

import argparse
import asyncio
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "supabase" / "migrations"
RELATIVE = "supabase/migrations"
NAME = re.compile(r"^(\d{3})_([a-z0-9_]+)\.sql$")
LEDGER = """
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text not null primary key, statements text[], name text);
"""
REVIEWED = re.compile(r"^\s*--\s*migration-review:\s*\S", re.IGNORECASE | re.MULTILINE)
NEEDS_REVIEW = [
    (
        "drops a table, column, schema, type, view or constraint",
        r"\bdrop\s+(table|column|schema|type|view|constraint)\b",
    ),
    ("truncates a table", r"\btruncate\b"),
    ("deletes rows", r"\bdelete\s+from\b"),
    ("changes a column's type", r"\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b"),
    ("renames a table or column", r"\brename\s+(column\s+)?\S+\s+to\b|\brename\s+to\b"),
    ("makes a column required", r"\bset\s+not\s+null\b"),
]
FORBIDDEN = [
    (
        "has its own BEGIN or COMMIT (the runner wraps each migration in a transaction)",
        r"^\s*(begin|commit|rollback)\s*;",
    ),
    (
        "uses CREATE INDEX CONCURRENTLY, which can't run in the migration's transaction",
        r"\bconcurrently\b",
    ),
]
CREATE_TABLE = re.compile(
    r"\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?\"?([a-z_][a-z0-9_]*)\"?",
    re.IGNORECASE,
)


def fail(message: str) -> None:
    print(f"::error::{message}", flush=True)


def strip_comments(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", " ", sql)


def files_here() -> dict[str, str]:
    return {p.name: p.read_text(encoding="utf-8") for p in sorted(MIGRATIONS.glob("*.sql"))}


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    ).stdout


def files_at(ref: str) -> dict[str, str]:
    names = [line.rsplit("/", 1)[-1] for line in git("ls-tree", "--name-only", f"{ref}:{RELATIVE}").splitlines()]
    return {name: git("show", f"{ref}:{RELATIVE}/{name}") for name in names if name.endswith(".sql")}


def normalized(text: str) -> str:
    return text.replace("\r\n", "\n").strip()


def lint(bases: list[str]) -> int:
    files = files_here()
    problems = 0
    versions = []
    for name in files:
        match = NAME.match(name)
        if not match:
            fail(f"{RELATIVE}/{name}: name it NNN_lowercase_words.sql")
            problems += 1
            continue
        versions.append(int(match.group(1)))
    if sorted(versions) != list(range(1, len(versions) + 1)):
        fail(f"migration numbers must run 001, 002, ... without gaps or repeats: {sorted(versions)}")
        problems += 1

    released: dict[str, str] = {}
    for ref in bases:
        at_ref = files_at(ref)
        for name, text in at_ref.items():
            if name not in files:
                fail(
                    f"{RELATIVE}/{name} is in {ref} (already applied there) and was removed: add a new migration instead"
                )
                problems += 1
            elif normalized(files[name]) != normalized(text):
                fail(
                    f"{RELATIVE}/{name} is in {ref} (already applied there) and was edited: add a new migration instead"
                )
                problems += 1
        released.update(at_ref)

    new = [name for name in files if name not in released]
    for name in new:
        text = files[name]
        code = strip_comments(text)
        for table in sorted({t.lower() for t in CREATE_TABLE.findall(code)}):
            rls = re.compile(
                rf"\balter\s+table\s+(?:public\.)?\"?{table}\"?\s+enable\s+row\s+level\s+security",
                re.IGNORECASE,
            )
            if not rls.search(code):
                fail(
                    f"{RELATIVE}/{name} creates {table} without `alter table public.{table} enable row level security`"
                )
                problems += 1
        for what, pattern in FORBIDDEN:
            if re.search(pattern, code, re.IGNORECASE | re.MULTILINE):
                fail(f"{RELATIVE}/{name} {what}")
                problems += 1
        risky = [what for what, pattern in NEEDS_REVIEW if re.search(pattern, code, re.IGNORECASE)]
        if risky and not REVIEWED.search(text):
            fail(
                f"{RELATIVE}/{name} {', '.join(risky)}. If that is intended, add a line `-- migration-review: <why it's "
                "safe and how the code that's running copes>` (docs/CI-CD.md, Database migrations)."
            )
            problems += 1
        elif risky:
            print(f"{name}: reviewed exception ({', '.join(risky)}): {REVIEWED.search(text).group(0).strip()}")
    scope = f"{len(new)} new since {' and '.join(bases)}" if bases else "all of them treated as new"
    print(f"{len(files)} migrations checked ({scope}): {'no problems' if not problems else f'{problems} problem(s)'}.")
    return 1 if problems else 0


# Databases


def database_url(env: str) -> str:
    url = os.environ.get(env, "").strip()
    if not url:
        fail(f"{env} isn't set.")
        sys.exit(1)
    return re.sub(r"^postgres(ql)?\+\w+://", "postgresql://", url)


def host_of(url: str) -> str:
    return urlsplit(url).hostname or "localhost"


async def connect(url: str):
    import asyncpg  # the backend's requirements; only the database commands need it

    return await asyncpg.connect(url, timeout=30)


async def applied_versions(connection) -> dict[str, str]:
    exists = await connection.fetchval("select to_regclass('supabase_migrations.schema_migrations') is not null")
    if not exists:
        return {}
    rows = await connection.fetch(
        "select version, coalesce(name, '') as name from supabase_migrations.schema_migrations"
    )
    return {row["version"]: row["name"] for row in rows}


def plan(files: dict[str, str], applied: dict[str, str]) -> tuple[list[str], list[str]]:
    pending = [name for name in sorted(files) if NAME.match(name) and NAME.match(name).group(1) not in applied]
    unknown = sorted(v for v in applied if not any(n.startswith(f"{v}_") for n in files))
    return pending, unknown


async def status(env: str, fail_on_pending: bool) -> int:
    url = database_url(env)
    connection = await connect(url)
    try:
        applied = await applied_versions(connection)
    finally:
        await connection.close()
    pending, unknown = plan(files_here(), applied)
    print(f"{host_of(url)}: {len(applied)} migrations recorded as applied, {len(pending)} pending.")
    if not applied:
        print("No ledger: this database's migrations were applied by hand. Run `baseline` once (docs/CI-CD.md).")
    for name in pending:
        print(f"  pending: {name}")
    for version in unknown:
        fail(f"the database records migration {version}, which this branch doesn't have: is it ahead of this code?")
    write_output("pending", ",".join(pending))
    if unknown:
        return 1
    return 3 if pending and fail_on_pending else 0


def write_output(key: str, value: str) -> None:
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as handle:
            handle.write(f"{key}={value}\n")


async def apply(env: str, expect_host: str, ref: str | None, dry_run: bool) -> int:
    url = database_url(env)
    if host_of(url) != expect_host:
        fail(f"{env} points at {host_of(url)}, not {expect_host}: refusing to change it.")
        return 1
    files = files_at(ref) if ref else files_here()
    connection = await connect(url)
    try:
        await connection.execute(LEDGER)
        applied = await applied_versions(connection)
        pending, unknown = plan(files, applied)
        if unknown:
            fail(
                f"the database records migrations this code doesn't have ({', '.join(unknown)}): not applying anything."
            )
            return 1
        if not pending:
            print(f"{host_of(url)}: up to date ({len(applied)} migrations).")
            return 0
        print(f"{host_of(url)}: {'would apply' if dry_run else 'applying'} {len(pending)}: {', '.join(pending)}")
        if dry_run:
            return 0
        for name in pending:
            version, label = NAME.match(name).groups()
            async with connection.transaction():
                await connection.execute(files[name])
                await connection.execute(
                    "insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)",
                    version,
                    [files[name]],
                    label,
                )
            print(f"  applied {name}", flush=True)
    finally:
        await connection.close()
    write_output("applied", ",".join(pending))
    return 0


async def baseline(env: str, expect_host: str, through: str) -> int:
    url = database_url(env)
    if host_of(url) != expect_host:
        fail(f"{env} points at {host_of(url)}, not {expect_host}: refusing to change it.")
        return 1
    files = {n: t for n, t in files_here().items() if NAME.match(n) and NAME.match(n).group(1) <= through}
    connection = await connect(url)
    try:
        await connection.execute(LEDGER)
        applied = await applied_versions(connection)
        async with connection.transaction():
            for name in sorted(files):
                version, label = NAME.match(name).groups()
                if version not in applied:
                    await connection.execute(
                        "insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)",
                        version,
                        [files[name]],
                        label,
                    )
    finally:
        await connection.close()
    print(f"{host_of(url)}: recorded {len(files)} migrations through {through} as applied (none were run).")
    return 0


INTEGRITY = {
    "constraints that were never validated": """
        select conrelid::regclass::text || '.' || conname from pg_constraint
        where not convalidated and connamespace = 'public'::regnamespace""",
    "invalid indexes (a failed CREATE INDEX)": """
        select indexrelid::regclass::text from pg_index i join pg_class c on c.oid = i.indrelid
        where not i.indisvalid and c.relnamespace = 'public'::regnamespace""",
    "tables without a primary key": """
        select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')""",
    "tables without row-level security": """
        select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and not c.relrowsecurity""",
}


async def integrity(env: str) -> int:
    url = database_url(env)
    connection = await connect(url)
    problems = 0
    try:
        await connection.execute("set default_transaction_read_only = on")
        for label, query in INTEGRITY.items():
            found = [row[0] for row in await connection.fetch(query)]
            if found:
                fail(f"{host_of(url)}: {label}: {', '.join(found)}")
                problems += 1
            else:
                print(f"ok: no {label}")
    finally:
        await connection.close()
    return 1 if problems else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("lint")
    p.add_argument(
        "--base",
        action="append",
        default=[],
        help="a git ref whose migrations are applied somewhere and may not change (repeatable: origin/main, origin/staging)",
    )
    for name in ("status", "integrity", "apply", "baseline"):
        p = sub.add_parser(name)
        p.add_argument(
            "--env",
            default="DATABASE_URL",
            help="the environment variable holding the database URL",
        )
        if name == "status":
            p.add_argument("--fail-on-pending", action="store_true")
        if name in ("apply", "baseline"):
            p.add_argument(
                "--expect-host",
                required=True,
                help="the database host this must be, as a safety check",
            )
        if name == "apply":
            p.add_argument(
                "--ref",
                help="apply the migrations as they are in this git ref instead of the working tree",
            )
            p.add_argument("--dry-run", action="store_true")
        if name == "baseline":
            p.add_argument(
                "--through",
                required=True,
                help="the last migration already applied by hand, e.g. 029",
            )
    args = parser.parse_args()
    if args.command == "lint":
        return lint(args.base)
    if args.command == "status":
        return asyncio.run(status(args.env, args.fail_on_pending))
    if args.command == "integrity":
        return asyncio.run(integrity(args.env))
    if args.command == "apply":
        return asyncio.run(apply(args.env, args.expect_host, args.ref, args.dry_run))
    return asyncio.run(baseline(args.env, args.expect_host, args.through))


if __name__ == "__main__":
    sys.exit(main())
