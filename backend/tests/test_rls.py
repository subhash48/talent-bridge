"""Row-level security, as Supabase's Data API sees the database (supabase/migrations/009_rls.sql).

Browsers hold Supabase's publishable key, and with it Supabase's REST API answers as the `anon` role, or as
`authenticated` with a signed-in person's token. Supabase grants both roles every privilege on public tables by
default, so the one thing keeping Hirvello's tables private is row-level security with no policy that lets them in.
The backend connects as the owner and bypasses it.

These tests build a database from the migrations the way Supabase does (its roles and default grants first), load the
demo data, then act as anon and authenticated: every table must have RLS on, no policy, view or callable function may
exist unless it's listed here with a reason, and neither role may read, change or add a single row. A migration that
creates a table without `enable row level security` fails here, before it reaches Supabase.

Postgres only: set TALENT_BRIDGE_TEST_POSTGRES_URL (see tests/conftest.py).
"""

import json
import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio
from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import normalize_database_url
from app.core.database import create_engine_for
from app.db.seed import load_seed
from tests.conftest import AUTH_SCHEMA, POSTGRES_URL

pytestmark = pytest.mark.skipif(not POSTGRES_URL, reason="needs TALENT_BRIDGE_TEST_POSTGRES_URL")

MIGRATIONS = sorted((Path(__file__).parents[2] / "supabase" / "migrations").glob("*.sql"))
CLIENT_ROLES = ("anon", "authenticated")
# Policies that let a Supabase client role in, each with its reason. None today: the browser only talks to the API.
ALLOWED_POLICIES: dict[tuple[str, str], str] = {}
# Supabase's roles, as a new project has them. Roles belong to the whole server, so they're made once and kept.
SUPABASE_ROLES = """
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;
"""
# Supabase's default grants on the public schema: every table a migration creates is open to the client roles,
# except where row-level security says otherwise.
SUPABASE_GRANTS = """
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
"""


def _dsn(database: str) -> str:
    return (
        make_url(normalize_database_url(POSTGRES_URL or ""))
        .set(drivername="postgresql", database=database)
        .render_as_string(hide_password=False)
    )


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def supabase_like() -> AsyncIterator[asyncpg.Connection]:
    """A database built like a Supabase project's, through every migration, with the demo data loaded."""
    name = f"tb_rls_{uuid.uuid4().hex[:8]}"
    admin = await asyncpg.connect(_dsn("postgres"))
    await admin.execute(SUPABASE_ROLES)
    await admin.execute(f'create database "{name}"')
    connection = await asyncpg.connect(_dsn(name))
    engine = create_engine_for(normalize_database_url(_dsn(name)))
    try:
        await connection.execute(SUPABASE_GRANTS)
        for statement in AUTH_SCHEMA:
            await connection.execute(statement)
        for path in MIGRATIONS:
            async with connection.transaction():
                await connection.execute(path.read_text(encoding="utf-8"))
        async with async_sessionmaker(engine, expire_on_commit=False)() as session:
            await load_seed(session)
            await session.commit()
        yield connection
    finally:
        await engine.dispose()
        await connection.close()
        await admin.execute(f'drop database "{name}" with (force)')
        await admin.close()


async def _tables(connection: asyncpg.Connection) -> list[str]:
    rows = await connection.fetch(
        """select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname"""
    )
    return [row["relname"] for row in rows]


@pytest.mark.asyncio(loop_scope="module")
async def test_every_table_has_row_level_security(supabase_like: asyncpg.Connection) -> None:
    tables = await _tables(supabase_like)
    assert len(tables) >= 40, tables  # the migrations ran
    open_tables = await supabase_like.fetch(
        """select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity"""
    )
    assert [row["relname"] for row in open_tables] == [], "add `alter table ... enable row level security` for these"


@pytest.mark.asyncio(loop_scope="module")
async def test_no_policy_view_or_callable_function_opens_a_way_in(supabase_like: asyncpg.Connection) -> None:
    policies = await supabase_like.fetch("select tablename, policyname from pg_policies where schemaname = 'public'")
    unexplained = [
        (p["tablename"], p["policyname"]) for p in policies if (p["tablename"], p["policyname"]) not in ALLOWED_POLICIES
    ]
    assert unexplained == [], "list each policy in ALLOWED_POLICIES with why a browser needs it"
    # A view runs as its owner, so it would read past row-level security (unless security_invoker, which none needs).
    views = await supabase_like.fetch("select table_name from information_schema.views where table_schema = 'public'")
    assert [v["table_name"] for v in views] == []
    # Supabase's REST API calls any public function a client role may execute (/rest/v1/rpc/...). Trigger functions
    # can't be called that way; anything else would be a door.
    callable_functions = await supabase_like.fetch(
        """select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype"""
    )
    assert [f["proname"] for f in callable_functions] == []


@pytest.mark.asyncio(loop_scope="module")
@pytest.mark.parametrize("role", CLIENT_ROLES)
async def test_a_client_role_reads_no_row_of_any_table(supabase_like: asyncpg.Connection, role: str) -> None:
    tables = await _tables(supabase_like)
    seeded = {t: await supabase_like.fetchval(f'select count(*) from public."{t}"') for t in tables}
    assert seeded["users"] and seeded["jobs"] and seeded["candidates"], "the demo data loaded"
    for table in tables:
        async with supabase_like.transaction():
            await supabase_like.execute(f"set local role {role}")
            # Supabase granted the privilege, so it's row-level security alone that hides the rows.
            assert await supabase_like.fetchval("select has_table_privilege($1, $2, 'select')", role, f"public.{table}")
            visible = await supabase_like.fetchval(f'select count(*) from public."{table}"')
        assert visible == 0, f"{role} sees {visible} of {seeded[table]} rows in {table}"


@pytest.mark.asyncio(loop_scope="module")
@pytest.mark.parametrize("role", CLIENT_ROLES)
async def test_a_client_role_changes_and_adds_nothing(supabase_like: asyncpg.Connection, role: str) -> None:
    before = await supabase_like.fetchval("select count(*) from public.users")
    row = json.loads(await supabase_like.fetchval("select row_to_json(u) from public.users u limit 1"))
    row.update(id=str(uuid.uuid4()), email=f"intruder-{uuid.uuid4().hex[:6]}@example.com", auth_user_id=None)
    async with supabase_like.transaction():
        await supabase_like.execute(f"set local role {role}")
        assert await supabase_like.execute("update public.users set full_name = 'changed'") == "UPDATE 0"
        assert await supabase_like.execute("delete from public.jobs") == "DELETE 0"
    with pytest.raises(asyncpg.InsufficientPrivilegeError, match="row-level security"):
        async with supabase_like.transaction():
            await supabase_like.execute(f"set local role {role}")
            await supabase_like.execute(
                "insert into public.users select * from json_populate_record(null::public.users, $1::json)",
                json.dumps(row),
            )
    assert await supabase_like.fetchval("select count(*) from public.users") == before
    assert await supabase_like.fetchval("select count(*) from public.users where full_name = 'changed'") == 0
