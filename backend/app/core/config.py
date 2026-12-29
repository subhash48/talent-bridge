"""Runtime settings from the environment and backend/.env.

Every setting has a safe default, so the API boots with no .env at all: a local SQLite file
instead of Supabase, the mock AI provider instead of a hosted model, and no Ashby connection.
Sign-in is the exception: without SUPABASE_URL no access token can be verified, so every route
except /health refuses the request. Secrets are SecretStr so they never show up in logs or reprs, and none of them are ever sent
to the frontend.
"""

from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import make_url

from app.core.enums import ApplicationStage

API_PREFIX = "/api/v1"
SQLITE_DEV_URL = "sqlite+aiosqlite:///./talent_bridge.db"
# A deploy from GitHub Actions writes the commit it built into the image here (docs/CI-CD.md); it's never in git.
BUILD_COMMIT_FILE = Path(__file__).resolve().parents[1] / "BUILD_COMMIT"
# Where each AI provider's API lives (docs/ai-router.md has the source and the date of each). A *_BASE_URL setting
# replaces one outside production only, for the e2e stand-in server and local experiments: Settings.ai_base_url.
AI_BASE_URLS = {
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "xai": "https://api.grok.com/v1",
    "groq": "https://api.groq.com/openai/v1",
    "deepgram": "https://api.deepgram.com/v1",
    "elevenlabs": "https://api.elevenlabs.io/v1",
}
# What AI_PROVIDER may be. mock: the offline rules. A provider's name: every existing AI feature goes to that one
# provider's *_MODEL. auto: the model router picks per request (docs/ai-router.md).
AI_PROVIDER_PINS = ("gemini", "groq", "openai", "anthropic", "xai")


def build_commit() -> str | None:
    """The commit written into the image at deploy time, or None (local runs, and platform-built deploys)."""
    try:
        return BUILD_COMMIT_FILE.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def normalize_database_url(raw: str) -> str:
    """Accept a connection string exactly as Supabase shows it and select the async driver."""
    url = make_url(raw)
    if url.drivername in {"postgres", "postgresql", "postgresql+psycopg", "postgresql+psycopg2"}:
        url = url.set(drivername="postgresql+asyncpg")
    elif url.drivername == "sqlite":
        url = url.set(drivername="sqlite+aiosqlite")
    if url.drivername == "postgresql+asyncpg" and "sslmode" in url.query:
        # asyncpg spells libpq's sslmode as ssl.
        query = dict(url.query)
        query["ssl"] = query.pop("sslmode")
        url = url.set(query=query)
    return url.render_as_string(hide_password=False)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    app_name: str = "Hirvello API"
    environment: Literal["development", "test", "production"] = "development"
    organization_name: str = "Encord"
    # The commit this process runs, shown on /health so a deploy check can tell which version is live
    # (docs/CI-CD.md). Railway sets RAILWAY_GIT_COMMIT_SHA when it builds from git; a GitHub Actions deploy
    # writes app/BUILD_COMMIT instead. Locally it's unset.
    git_commit_sha: str | None = Field(
        default_factory=lambda: build_commit(),
        validation_alias=AliasChoices("RAILWAY_GIT_COMMIT_SHA", "GIT_COMMIT_SHA"),
    )

    # Supabase Postgres connection string (Project Settings > Database). Empty: local SQLite.
    database_url: str = SQLITE_DEV_URL
    database_echo: bool = False
    # Load the demo pipeline into an empty database on startup.
    seed_demo_data: bool = True

    # Supabase Auth. Access tokens are verified with the project's public signing keys (JWKS), so
    # sign-in needs no secret. SUPABASE_JWKS_URL defaults to SUPABASE_URL's.
    supabase_url: str | None = None
    supabase_jwks_url: str | None = None

    frontend_url: str = "http://localhost:3000"
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000"]

    # Company-approved facts the candidate assistant may share. It never invents company details.
    organization_overview: str = (
        "Encord builds the data development platform AI teams use to curate, annotate and evaluate "
        "multimodal training data, from images and video to documents and 3D sensor data."
    )

    # Which model answers the existing AI features: mock | gemini | groq | openai | anthropic | xai | auto. The tasks
    # behind an application (speech to text, extraction, clarification, speech) are always routed, whatever this is.
    ai_provider: str = "mock"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-2.5-flash"
    groq_api_key: SecretStr | None = None
    groq_model: str = "llama-3.3-70b-versatile"
    # Speech to text for the recruiter assistant's voice input when AI_PROVIDER is groq. Without it, the workspace
    # uses the browser's own speech recognition where there is one.
    groq_transcription_model: str = "whisper-large-v3-turbo"
    openai_api_key: SecretStr | None = None
    openai_model: str = "gpt-6-luna"
    anthropic_api_key: SecretStr | None = None
    anthropic_model: str = "claude-haiku-5-5"
    anthropic_version: str = "2026-10-21"
    gemini_api_revision: str = "2026-05-20"  # the Api-Revision header its documented examples send
    xai_api_key: SecretStr | None = None
    xai_model: str = "grok-4.3"
    # Speech to text (Deepgram) and optional text to speech (ElevenLabs). ElevenLabs needs a voice: there is no
    # default, so without ELEVENLABS_VOICE_ID nothing is spoken.
    deepgram_api_key: SecretStr | None = None
    elevenlabs_api_key: SecretStr | None = None
    elevenlabs_voice_id: str | None = None
    # Replace a provider's address outside production (the e2e stand-in). Ignored in production: ai_base_url().
    openai_base_url: str | None = None
    anthropic_base_url: str | None = None
    gemini_base_url: str | None = None
    xai_base_url: str | None = None
    groq_base_url: str | None = None
    deepgram_base_url: str | None = None
    elevenlabs_base_url: str | None = None
    # Which providers may be sent candidate data (applications, résumés, recordings, transcripts). Unset: only the
    # provider AI_PROVIDER already names (groq or gemini), which processes it today. A provider new to this deployment
    # gets none until it's listed here.
    ai_candidate_data_providers: Annotated[list[str] | None, NoDecode] = None
    # Hirvello's own monthly budget, in US dollars, for the AI it pays for (the AI behind an application). Unset: no
    # hosted request is made for those tasks. AI_SPEND_CAP_USD caps every hosted AI request in a month, whoever pays;
    # it's optional while AI_PROVIDER names one provider and required for auto.
    ai_platform_budget_usd: Decimal | None = Field(default=None, ge=0)
    ai_spend_cap_usd: Decimal | None = Field(default=None, ge=0)
    # Registry entries switched on or off by hand, as provider:model, and entries added or replaced, as JSON
    # (services/ai/router/registry.py). An entry that ships disabled says why.
    ai_enabled_models: Annotated[list[str], NoDecode] = []
    ai_disabled_models: Annotated[list[str], NoDecode] = []
    ai_registry_overrides: list[dict[str, Any]] = []
    # The local fixture provider: deterministic answers with no provider at all. Never in production.
    ai_fixture_provider: bool = False
    # TEST SETTING, ignored in production: treat a route with no measured quality as having this score, so the e2e
    # stand-in and local experiments can route before `python -m app.db.ai_router evaluate` has run.
    ai_test_assumed_quality: float | None = Field(default=None, ge=0, le=1)
    # How often one route is tried on a transient error, the longest wait between tries, and how long one routed
    # request may take in all, fallbacks included. AI_MAX_ROUTES is how many routes one request may try: the first
    # choice and the fallbacks after it.
    ai_route_attempts: int = Field(default=2, ge=1, le=3)
    ai_max_routes: int = Field(default=3, ge=1, le=10)
    ai_retry_max_wait_seconds: float = Field(default=4.0, ge=0, le=30)
    ai_router_deadline_seconds: float = Field(default=90.0, gt=0, le=600)
    # The longest one attempt at one provider may take. Unset: the task's own limit (services/ai/router/tasks.py:
    # 60 seconds for speech to text, 10 to 30 for the rest). Lower it to leave time for a fallback.
    ai_attempt_timeout_seconds: float | None = Field(default=None, gt=0, le=600)
    # TEST SETTING, ignored in production: how long a provider is paused after it refuses the key, runs out of
    # credit or fails three times in a row (300 and 60 seconds otherwise). The e2e stack sets 0, so what one journey
    # made a provider do doesn't decide where the next journey's request goes.
    ai_test_provider_pause_seconds: float | None = Field(default=None, ge=0, le=300)
    ai_max_audio_bytes: int = Field(default=25 * 1024 * 1024, gt=0)
    ai_max_speech_characters: int = Field(default=1200, gt=0, le=10_000)
    # A reservation still open after this long is counted as spent by `python -m app.db.ai_router sweep`.
    ai_reservation_ttl_seconds: int = Field(default=900, ge=60)
    # Railway names the environment a service runs in. "production" there counts as production for the AI guards
    # even when ENVIRONMENT was left unset.
    railway_environment_name: str | None = Field(
        default=None, validation_alias=AliasChoices("RAILWAY_ENVIRONMENT_NAME", "RAILWAY_ENVIRONMENT")
    )
    ai_timeout_seconds: float = 30.0
    # How many AI requests one person may make in an hour across the Career Copilot, gig drafts and screening
    # (services/ai/structured.py). Past it they get the rule-based answer, never an error.
    ai_requests_per_hour: int = 60

    # Collect the enabled employer job feeds every this many minutes from the API process (services/job_feeds.py).
    # 0, the default, leaves it to `python -m app.db.job_sources run` on a scheduler.
    job_feed_refresh_minutes: int = 0

    # The audit trail (services/audit.py) keeps screening decisions this long, then `python -m app.db.audit_purge`
    # (run on a scheduler) removes them.
    audit_retention_days: int = 730

    # How long an invitation to a workspace works (services/invitation_service.py). It works once either way.
    invitation_ttl_hours: int = Field(default=168, ge=1, le=720)

    # Email to candidates (Resend). Recruiter-approved messages always reach the candidate portal; with
    # both of these set they're also emailed. EMAIL_FROM is a sender on a domain verified in Resend,
    # e.g. "Hirvello <updates@yourcompany.com>".
    resend_api_key: SecretStr | None = None
    email_from: str | None = None
    email_timeout_seconds: float = 10.0
    # Where the website's contact form delivers (with an email provider): Hirvello's two Zoho distribution
    # groups. They only ever receive: the From address is EMAIL_FROM, and the visitor is the Reply-To.
    contact_business_email: str = "business@hirvello.com"
    contact_support_email: str = "support@hirvello.com"

    # Supabase Auth admin access, for the one-time links applicants get into the candidate portal (an
    # activation or sign-in link). Server-side; never sent to the browser. Either name works (the dashboard
    # calls it the secret or the service role key).
    supabase_secret_key: SecretStr | None = Field(
        default=None, validation_alias=AliasChoices("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY")
    )
    # Invite Ashby applicants to the candidate portal at the email they applied with.
    portal_invites_enabled: bool = True

    ashby_api_key: SecretStr | None = None
    ashby_webhook_secret: SecretStr | None = None
    ashby_api_url: str = "https://api.ashbyhq.com"
    ashby_timeout_seconds: float = 20.0
    # The reconciliation sync invites applicants it finds only if they applied this recently, so a
    # first sync never emails a backlog of past candidates.
    ashby_sync_invite_max_age_days: int = 14
    # Custom Ashby stage titles to Hirvello stages, as JSON: {"Take-home": "screening"}.
    # Stages not listed map by their Ashby type (integrations/ashby/mapping.py).
    ashby_stage_title_map: dict[str, ApplicationStage] = {}
    # Development only: recruiter-created demo jobs and the public demo careers site (/demo/careers),
    # whose applications reach Hirvello through the Ashby simulator. Every demo route answers 404
    # unless this is true, and always when ENVIRONMENT=production.
    enable_ashby_demo: bool = False

    # Guided applications (docs/video-applications.md): applying by describing your experience in a short recording,
    # by voice or in writing. Off until the owner turns it on: with it off no route offers it and nothing changes
    # for any job, candidate or recruiter.
    video_applications_enabled: bool = False
    # Where recordings are kept. "local": a folder on this machine (development, tests and the e2e run; never used
    # in production, where the API's disk doesn't last). "supabase": a private Supabase Storage bucket, reached by
    # the backend with SUPABASE_URL and SUPABASE_SECRET_KEY. A browser never gets a storage address or a signed link
    # either way: recordings are read through the API, which checks the request every time.
    media_storage: Literal["local", "supabase"] = "local"
    media_storage_dir: str = "./media_storage"
    media_bucket: str = "application-media"
    media_max_seconds: int = Field(default=180, ge=30, le=600)
    media_max_video_mb: int = Field(default=60, ge=1, le=500)
    media_max_audio_mb: int = Field(default=12, ge=1, le=100)
    # Retention (python -m app.db.media sweep). A recording is deleted this many days after its application was
    # submitted, and what the candidate said (the frozen submission) after submission_retention_days; an unfinished
    # draft and its recordings after draft_retention_days without a change; an upload that never finished after
    # orphan_upload_hours. A candidate's approval to open their recording lasts media_grant_days. A retention hold
    # on a recording or a submission stops its deletion until the hold is released.
    media_retention_days: int = Field(default=180, ge=1, le=3650)
    submission_retention_days: int = Field(default=730, ge=1, le=3650)
    draft_retention_days: int = Field(default=14, ge=1, le=90)
    orphan_upload_hours: int = Field(default=24, ge=1, le=720)
    media_grant_days: int = Field(default=14, ge=1, le=90)

    # Billing (docs/billing.md). BILLING_ENFORCED off (the default) computes and shows every plan, limit and credit
    # balance and records AI usage, but blocks nothing: every account keeps the access it has. Turning it on is the
    # owner's decision, after the production activation checklist.
    billing_enforced: bool = False
    # Stripe Billing. A test key (sk_test_ or rk_test_) unless STRIPE_ALLOW_LIVE is true: a live key is otherwise
    # refused, so nobody is charged by accident. Without a key and a webhook secret, billing pages show the plans and
    # say payments aren't switched on.
    stripe_secret_key: SecretStr | None = None
    stripe_webhook_secret: SecretStr | None = None
    stripe_allow_live: bool = False
    stripe_api_url: str = "https://api.stripe.com"
    # Every request pins this version, and the webhook endpoint must be created with the same one
    # (python -m app.db.billing stripe-setup does), so the payloads always have the shape the code reads.
    stripe_api_version: str = "2025-03-31.basil"
    stripe_timeout_seconds: float = 20.0
    # The customer portal configuration for each category, as JSON ({"candidate": "bpc_...", ...}). Each lets its
    # customers switch only between their own category's prices (stripe-setup creates them).
    stripe_portal_configurations: dict[str, str] = {}
    # Stripe Tax on checkout. Off until the owner approves tax collection and registers where it's due.
    stripe_automatic_tax: bool = False
    # Promotion codes (founding-customer offers) on the checkout page.
    billing_allow_promotion_codes: bool = True
    # How long a subscription whose payment failed keeps its plan while Stripe retries the card.
    billing_grace_days: int = Field(default=7, ge=0, le=30)
    # A no-card trial a candidate or small business may start once, from its billing page. 0 (the default): only
    # Hirvello's administrators give trials.
    billing_trial_days: int = Field(default=0, ge=0, le=90)
    # Overrides app/services/ai/usage.MODEL_PRICES, as JSON: {"model": [input_usd_per_million, output_usd_per_million]}.
    ai_model_prices: dict[str, tuple[float, float]] = {}

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("ashby_stage_title_map")
    @classmethod
    def _normalize_titles(cls, value: dict[str, ApplicationStage]) -> dict[str, ApplicationStage]:
        return {title.strip().lower(): stage for title, stage in value.items() if title.strip()}

    @field_validator("database_url")
    @classmethod
    def _async_driver(cls, value: str) -> str:
        return normalize_database_url(value)

    @field_validator("ai_provider")
    @classmethod
    def _lowercase_provider(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("ai_candidate_data_providers", "ai_enabled_models", "ai_disabled_models", mode="before")
    @classmethod
    def _split_names(cls, value: object) -> object:
        if isinstance(value, str):
            return [name.strip().lower() for name in value.split(",") if name.strip()]
        return value

    @property
    def hosted_production(self) -> bool:
        """Production for the AI guards: ENVIRONMENT=production, or a Railway environment named production."""
        return self.environment == "production" or (self.railway_environment_name or "").lower() == "production"

    def ai_base_url(self, provider: str) -> str:
        """Where a provider's API is. In production always the real one: a *_BASE_URL setting can't redirect it."""
        override = None if self.hosted_production else getattr(self, f"{provider}_base_url", None)
        return (override or AI_BASE_URLS[provider]).rstrip("/")

    def ai_key(self, provider: str) -> str | None:
        """A provider's API key, for the adapter that sends it. Never logged, stored or returned by an API."""
        secret: SecretStr | None = getattr(self, f"{provider}_api_key", None)
        return secret.get_secret_value() if secret else None

    @property
    def ai_fixtures_enabled(self) -> bool:
        """The local fixture provider is on: AI_FIXTURE_PROVIDER=true, outside production."""
        return self.ai_fixture_provider and not self.hosted_production

    @property
    def ai_assumed_quality(self) -> float | None:
        """The test setting AI_TEST_ASSUMED_QUALITY, which production ignores."""
        return None if self.hosted_production else self.ai_test_assumed_quality

    @property
    def ai_provider_pause_seconds(self) -> float | None:
        """The test setting AI_TEST_PROVIDER_PAUSE_SECONDS, which production ignores."""
        return None if self.hosted_production else self.ai_test_provider_pause_seconds

    @property
    def jwt_issuer(self) -> str | None:
        """Supabase Auth's issuer (iss claim): https://<project>.supabase.co/auth/v1."""
        if self.supabase_url:
            return f"{self.supabase_url.rstrip('/')}/auth/v1"
        if self.supabase_jwks_url:
            return self.supabase_jwks_url.removesuffix("/.well-known/jwks.json").rstrip("/")
        return None

    @property
    def jwks_url(self) -> str | None:
        if self.supabase_jwks_url:
            return self.supabase_jwks_url
        return f"{self.jwt_issuer}/.well-known/jwks.json" if self.jwt_issuer else None

    @property
    def portal_invite_redirect_url(self) -> str:
        """Where Supabase sends an invited candidate once it has verified the invitation link.

        Supabase's default invitation email links to its own /auth/v1/verify, which redirects here
        with the new session in the URL fragment (#access_token=...). Only the browser can read a
        fragment, so this is a page, not a server route: it keeps the session, clears the tokens
        from the address bar and continues to /welcome to choose a password. A customised template
        that appends &token_hash=...&type=invite also works: the page hands those to /auth/confirm.
        """
        return f"{self.frontend_url.rstrip('/')}/auth/callback?next=/welcome"

    @property
    def portal_sign_in_redirect_url(self) -> str:
        """Where an emailed sign-in link lands: straight into the candidate portal."""
        return f"{self.frontend_url.rstrip('/')}/auth/callback?next=/candidate"

    @property
    def ashby_demo_enabled(self) -> bool:
        """Demo jobs and the demo careers site are on: ENABLE_ASHBY_DEMO=true, outside production."""
        return self.enable_ashby_demo and self.environment != "production"

    @property
    def guided_applications_on(self) -> bool:
        """Guided applications are offered: the flag is on and there is somewhere private that lasts to keep a
        recording. In production that is the Supabase bucket, never the API's own disk: production as the AI guards
        know it, so a Railway environment named production counts even if ENVIRONMENT was left unset."""
        if not self.video_applications_enabled:
            return False
        if self.media_storage == "supabase":
            return bool(self.supabase_url and self.supabase_secret_key)
        return not self.hosted_production

    @property
    def stripe_mode(self) -> Literal["test", "live"] | None:
        """Which Stripe the key reaches: test mode, live mode, or None without a key."""
        if self.stripe_secret_key is None:
            return None
        key = self.stripe_secret_key.get_secret_value()
        if key.startswith(("sk_test_", "rk_test_")):
            return "test"
        if key.startswith(("sk_live_", "rk_live_")):
            return "live"
        return None

    @property
    def stripe_enabled(self) -> bool:
        """Payments are switched on: a Stripe key Hirvello may use (test, or live with STRIPE_ALLOW_LIVE) and the
        webhook secret that makes Stripe's events trustworthy."""
        mode = self.stripe_mode
        allowed = mode == "test" or (mode == "live" and self.stripe_allow_live)
        return allowed and self.stripe_webhook_secret is not None

    @property
    def allowed_origins(self) -> list[str]:
        """CORS origins: CORS_ORIGINS plus FRONTEND_URL, without duplicates."""
        origins = [*self.cors_origins, self.frontend_url]
        return list(dict.fromkeys(origin.rstrip("/") for origin in origins if origin))


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
