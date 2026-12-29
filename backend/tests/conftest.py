"""Each test gets a fresh in-memory SQLite database loaded with the demo pipeline.

Sign-in works as in production, except that the access tokens are signed with a key made for the
test run instead of Supabase's: the API verifies every token with the same code. Alex Chen
(recruiter) and Sophia Martinez (candidate) have linked accounts. The `client` fixture signs each
request in as the person that portal belongs to: Sophia for /candidate/*, Alex for everything else.
Send an Authorization header to act as someone else, or use `anonymous` to send none.
"""

import os

# Settings are read on import, and real environment variables win over backend/.env.
os.environ.update(
    DATABASE_URL="sqlite+aiosqlite://",
    AI_PROVIDER="mock",
    SEED_DEMO_DATA="false",
    ENVIRONMENT="test",
    BILLING_ENFORCED="false",  # tests that enforce plans say so (the `enforced` fixture)
    STRIPE_ALLOW_LIVE="false",
)

import json
import time
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import make_url, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.billing.stripe_client import get_stripe
from app.core.config import normalize_database_url, settings
from app.core.database import create_engine_for, create_tables, get_session, get_session_factory
from app.core.enums import EmailStatus
from app.core.security import JWKSCache, TokenVerifier, get_token_verifier
from app.db.seed import load_seed, seed_id
from app.db.seed_data import RECRUITER
from app.integrations.ashby.client import get_ashby_client
from app.integrations.email import DisabledEmail, EmailProvider, EmailResult, OutboundEmail, get_email_provider
from app.integrations.media_storage import LocalMediaStorage, get_media_storage
from app.integrations.supabase_admin import get_supabase_admin
from app.main import app
from app.models import Base, User
from app.services.account_service import link_account
from app.services.ai.client import get_ai_provider
from app.services.ai.fallback import MockProvider
from tests.ashby_support import SECRET, FakeSupabaseAdmin
from tests.stripe_support import PORTAL_CONFIGURATIONS, SECRET_KEY, WEBHOOK_SECRET, FakeStripe

API = "/api/v1"

ISSUER = "https://test-project.supabase.co/auth/v1"
# Fixed rather than random: tests import this module as tests.conftest while pytest loads it as
# conftest, and both copies must sign with the same key. It is trusted by nothing outside the tests.
SIGNING_KEY = ec.derive_private_key(0x7A1E_B41D_6E5C_0FFEE, ec.SECP256R1())
KEY_ID = "test-signing-key"

ALEX_EMAIL = RECRUITER["email"]
SOPHIA_EMAIL = "sophia.martinez@example.com"
ALEX_AUTH = uuid.uuid5(uuid.NAMESPACE_URL, "auth:alex")
SOPHIA_AUTH = uuid.uuid5(uuid.NAMESPACE_URL, "auth:sophia")


def application_id(key: str) -> str:
    return str(seed_id("application", key))


def candidate_id(key: str) -> str:
    return str(seed_id("candidate", key))


HISTORIC_SUMMARY = "Historic analysis: strong systems background, weaker on research."
HISTORIC_NEXT_STEP = "Historic analysis: brief the panel on research depth."


class FakeEmail(EmailProvider):
    """A configured email provider that records what it was asked to send. fail=... makes it refuse."""

    name = "fake"
    configured = True
    sender = "Hirvello <updates@example.com>"

    def __init__(self, fail: str | None = None) -> None:
        self.sent: list[OutboundEmail] = []
        self.fail = fail

    async def send(self, email: OutboundEmail) -> EmailResult:
        self.sent.append(email)
        if self.fail:
            return EmailResult(EmailStatus.FAILED, self.name, error=self.fail)
        return EmailResult(EmailStatus.SENT, self.name, f"fake-{len(self.sent)}")


def use_email(provider: EmailProvider) -> EmailProvider:
    """Send through this provider for the rest of the test."""
    app.dependency_overrides[get_email_provider] = lambda: provider
    return provider


async def seed_historic_analysis(sessions: async_sessionmaker[AsyncSession], application: str) -> None:
    """An AI analysis written before Hirvello stopped evaluating candidates: the table and its
    timeline entry are kept, and must reach neither the recruiter API nor the candidate."""
    from app.core.enums import ActivityType
    from app.models import AIAnalysis, CandidateActivity

    async with sessions() as session:
        session.add(
            AIAnalysis(
                application_id=uuid.UUID(application),
                summary=HISTORIC_SUMMARY,
                skills_matched=[],
                missing_skills=["Research"],
                strengths=["Systems"],
                concerns=["Research depth"],
                suggested_questions=[],
                recommended_next_step=HISTORIC_NEXT_STEP,
                model_name="mock",
            )
        )
        session.add(
            CandidateActivity(
                application_id=uuid.UUID(application),
                activity_type=ActivityType.AI_ANALYSIS_GENERATED,
                title="AI analysis generated",
            )
        )
        await session.commit()


def job_id(title: str) -> str:
    return str(seed_id("job", title))


def public_jwks(*keys: tuple[ec.EllipticCurvePrivateKey, str]) -> dict[str, Any]:
    entries = []
    for private_key, kid in keys:
        entry = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(private_key.public_key()))
        entries.append({**entry, "kid": kid, "alg": "ES256", "use": "sig"})
    return {"keys": entries}


class StaticJWKS(JWKSCache):
    """Supabase's signing keys, replaced by the test key. Never fetches anything."""

    def __init__(self, jwks: dict[str, Any]) -> None:
        super().__init__("https://test-project.supabase.co/auth/v1/.well-known/jwks.json")
        self._keys = {key.key_id: key for key in jwt.PyJWKSet.from_dict(jwks).keys if key.key_id}
        self._fetched_at = float("inf")


def make_token(
    subject: uuid.UUID | str,
    *,
    key: Any = SIGNING_KEY,
    kid: str = KEY_ID,
    algorithm: str = "ES256",
    expires_in: int = 3600,
    **claims: Any,
) -> str:
    """An access token shaped like Supabase's. Override any claim to make it invalid."""
    now = int(time.time())
    payload = {
        "sub": str(subject),
        "iss": ISSUER,
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + expires_in,
        "session_id": str(uuid.uuid4()),
        **claims,
    }
    return jwt.encode(payload, key, algorithm=algorithm, headers={"kid": kid})


def bearer(subject: uuid.UUID | str, **claims: Any) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(subject, **claims)}"}


async def link(sessions: async_sessionmaker[AsyncSession], email: str) -> dict[str, str]:
    """Link a new Supabase Auth account to the person with this email; returns their auth header."""
    auth_user_id = uuid.uuid5(uuid.NAMESPACE_URL, f"auth:{email}")
    async with sessions() as session:
        await link_account(session, email, auth_user_id)
    return bearer(auth_user_id)


POSTGRES_URL = os.environ.get("TALENT_BRIDGE_TEST_POSTGRES_URL")
# These tests drop and recreate every table (and the migration tests create and drop databases), so they only ever
# run against a server on this machine or CI's own service container. A real database is refused, whatever its name.
LOCAL_TEST_HOSTS = {"localhost", "127.0.0.1", "::1", "postgres"}
if POSTGRES_URL and (host := make_url(POSTGRES_URL).host or "localhost") not in LOCAL_TEST_HOSTS:
    raise RuntimeError(
        f"TALENT_BRIDGE_TEST_POSTGRES_URL points at {host}: the tests wipe that database, so only a throwaway local "
        f"server is allowed ({', '.join(sorted(LOCAL_TEST_HOSTS))})."
    )
# The part of Supabase's auth schema the API reads (services/account_service.find_auth_account).
AUTH_SCHEMA = (
    "create schema if not exists auth",
    (
        "create table if not exists auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,"
        " confirmation_sent_at timestamptz, invited_at timestamptz, deleted_at timestamptz, last_sign_in_at timestamptz)"
    ),
    (
        "create table if not exists auth.identities (id uuid primary key default gen_random_uuid(),"
        " user_id uuid, provider text, identity_data jsonb, email text)"
    ),
)


async def fresh_engine() -> AsyncEngine:
    """In-memory SQLite, or with TALENT_BRIDGE_TEST_POSTGRES_URL a throwaway Postgres database whose
    tables are dropped and recreated for every test (never point it at a database you need)."""
    if not POSTGRES_URL:
        engine = create_engine_for("sqlite+aiosqlite://")
        await create_tables(engine)
        return engine
    engine = create_engine_for(normalize_database_url(POSTGRES_URL))
    async with engine.begin() as connection:
        for statement in AUTH_SCHEMA:
            await connection.execute(text(statement))
        await connection.execute(text("truncate auth.users"))
        await connection.execute(text("truncate auth.identities"))
        await connection.run_sync(Base.metadata.drop_all)
        await connection.run_sync(Base.metadata.create_all)
    return engine


@pytest.fixture(autouse=True)
def fresh_rate_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every test starts with the public forms' limits unused, as a new visitor would."""
    from app.api import copilot, invitations
    from app.billing import service as billing
    from app.core.rate_limit import RateLimiter
    from app.services import careers, contact_service, signup_service
    from app.services.ai import structured
    from app.services.gigs import service as gigs
    from app.services.intake import media as intake_media
    from app.services.intake import pipeline as intake_pipeline
    from app.services.screening import candidate as screening_candidate

    for module, name in (
        (careers, "limiter"),
        (careers, "candidate_limiter"),
        (careers, "links"),
        (contact_service, "limiter"),
        (copilot, "limiter"),
        (invitations, "lookups"),
        (signup_service, "workspace_limiter"),
        (structured, "_limiter"),
        (gigs, "creating"),
        (gigs, "responding"),
        (gigs, "messaging"),
        (screening_candidate, "submissions_limiter"),
        (billing, "sessions_limiter"),
        (intake_media, "upload_limiter"),
        (intake_pipeline, "process_limiter"),
    ):
        limit = getattr(module, name)
        monkeypatch.setattr(module, name, RateLimiter(limit.limit, limit.window_seconds, limit.message, limit.code))


@pytest.fixture
async def sessions() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = await fresh_engine()
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        await load_seed(session)
        await link_account(session, ALEX_EMAIL, ALEX_AUTH)
        await link_account(session, SOPHIA_EMAIL, SOPHIA_AUTH)
    yield factory
    await engine.dispose()


@pytest.fixture
async def anonymous(sessions: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncClient]:
    async def session_override() -> AsyncIterator[AsyncSession]:
        async with sessions() as session:
            yield session

    verifier = TokenVerifier(StaticJWKS(public_jwks((SIGNING_KEY, KEY_ID))), ISSUER)
    app.dependency_overrides[get_session] = session_override
    app.dependency_overrides[get_session_factory] = lambda: sessions  # background tasks use the test database
    app.dependency_overrides[get_ai_provider] = MockProvider
    app.dependency_overrides[get_token_verifier] = lambda: verifier
    # Never the real Ashby or Supabase: tests that need them install fakes.
    app.dependency_overrides[get_ashby_client] = lambda: None
    app.dependency_overrides[get_supabase_admin] = lambda: None
    app.dependency_overrides[get_email_provider] = DisabledEmail  # never real email; tests that send install a fake
    app.dependency_overrides[get_stripe] = lambda: None  # never the real Stripe; the `stripe` fixture installs a fake
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()


@pytest.fixture
async def client(anonymous: AsyncClient) -> AsyncIterator[AsyncClient]:
    async def sign_in(request: httpx.Request) -> None:
        if "Authorization" not in request.headers:
            portal = request.url.path.startswith(f"{API}/candidate/")
            request.headers["Authorization"] = f"Bearer {make_token(SOPHIA_AUTH if portal else ALEX_AUTH)}"

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test", event_hooks={"request": [sign_in]}
    ) as http:
        yield http


@pytest.fixture
def ashby(anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> FakeSupabaseAdmin:
    """Ashby webhooks configured with the test secret, and portal invitations going to an in-memory
    Supabase. Returns that fake, to inspect or to make fail."""
    admin = FakeSupabaseAdmin()
    monkeypatch.setattr(settings, "ashby_webhook_secret", SecretStr(SECRET))
    monkeypatch.setattr(settings, "portal_invites_enabled", True)
    monkeypatch.setattr(settings, "ashby_stage_title_map", {})
    app.dependency_overrides[get_supabase_admin] = lambda: admin
    return admin


async def user_by_email(sessions: async_sessionmaker[AsyncSession], email: str) -> User | None:
    async with sessions() as session:
        return await session.scalar(select(User).where(User.email == email))


@pytest.fixture
def stripe(anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> FakeStripe:
    """Payments switched on in Stripe test mode, against the in-memory FakeStripe (tests/stripe_support.py)."""
    fake = FakeStripe()
    monkeypatch.setattr(settings, "stripe_secret_key", SecretStr(SECRET_KEY))
    monkeypatch.setattr(settings, "stripe_webhook_secret", SecretStr(WEBHOOK_SECRET))
    monkeypatch.setattr(settings, "stripe_portal_configurations", dict(PORTAL_CONFIGURATIONS))
    app.dependency_overrides[get_stripe] = lambda: fake.client
    return fake


@pytest.fixture
def guided(anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> LocalMediaStorage:
    """Applying by describing your experience switched on (VIDEO_APPLICATIONS_ENABLED), with recordings kept in a
    folder made for this test. Returns that store, to look inside. Without this fixture the feature is off, as it
    is everywhere by default."""
    store = LocalMediaStorage(tmp_path / "recordings")
    monkeypatch.setattr(settings, "video_applications_enabled", True)
    monkeypatch.setattr(settings, "media_storage", "local")
    app.dependency_overrides[get_media_storage] = lambda: store
    return store


@pytest.fixture
def enforced(monkeypatch: pytest.MonkeyPatch) -> None:
    """Plans enforced (BILLING_ENFORCED=true): limits and features block, AI credits run out."""
    monkeypatch.setattr(settings, "billing_enforced", True)
