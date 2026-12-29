"""The model registry: every provider and model the router may use, what each can do and what it costs.

Every fact here was read from the provider's own documentation on the date in `checked`, at the address in `source`;
docs/ai-router.md repeats the table with the same sources. Nothing is guessed: what the documentation didn't settle
ships disabled with the reason, and an operator who has checked it can switch it on (AI_ENABLED_MODELS), switch any
entry off (AI_DISABLED_MODELS) or add and replace entries (AI_REGISTRY_OVERRIDES) without a code change.

Prices are the providers' list prices in US dollars. They are Hirvello's costs, never a customer's price: customer
prices live only in app/billing/catalog.py. Bump REGISTRY_VERSION with every change, so a routing record says which
registry chose its route.
"""

from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal
from typing import Any

from app.core.config import Settings
from app.services.ai.router.contract import Task
from app.services.ai.router.tasks import Kind

REGISTRY_VERSION = "2026-12-28.1"
CHECKED = "2026-12-28"

STANDARD = "standard"
ADVANCED = "advanced"

TEXT_TASKS = frozenset(
    {
        Task.STRUCTURED_EXTRACTION,
        Task.CLARIFICATION,
        Task.EVIDENCE_MAPPING,
        Task.SUMMARIZATION,
        Task.JOB_WRITING,
        Task.ASSISTANT,
        Task.INTENT,
    }
)
SPEECH_TO_TEXT = frozenset({Task.TRANSCRIPTION})
TEXT_TO_SPEECH = frozenset({Task.SPEECH_OUTPUT})


@dataclass(frozen=True)
class Price:
    """One model's list price, in US dollars."""

    input_per_million: Decimal = Decimal(0)  # per million input tokens
    output_per_million: Decimal = Decimal(0)  # per million output tokens (reasoning tokens are output)
    # A request with more input tokens than this is billed at the `above` rates for all of it.
    threshold_tokens: int | None = None
    above_input_per_million: Decimal | None = None
    above_output_per_million: Decimal | None = None
    audio_per_hour: Decimal = Decimal(0)  # speech to text, per hour of audio
    min_audio_seconds: int = 0  # the shortest audio a request is billed for
    per_thousand_characters: Decimal = Decimal(0)  # text to speech
    # The day this price starts to apply (None: now). A later price in ModelEntry.later_prices replaces it then.
    effective_from: date | None = None


def tokens(input_usd: str, output_usd: str, **more: Any) -> Price:
    return Price(input_per_million=Decimal(input_usd), output_per_million=Decimal(output_usd), **more)


@dataclass(frozen=True)
class ModelEntry:
    provider: str
    model: str
    kind: Kind
    tasks: frozenset[Task]
    price: Price
    source: str  # where the model, its limits and its price were read
    checked: str = CHECKED
    later_prices: tuple[Price, ...] = ()
    tier: str = STANDARD  # the model class a plan must permit (billing.catalog.AI_MODEL_CLASSES)
    context_tokens: int | None = None
    max_output_tokens: int | None = None
    max_audio_bytes: int | None = None
    # How long an answer should take, in milliseconds. Hirvello's own target until an evaluation has measured it.
    latency_target_ms: int = 15_000
    # How the model is held to a JSON answer: json_schema (the schema is enforced), json_object or prompt.
    structured: str = "prompt"
    # Whether the provider's documented handling allows candidate data on this model once the provider is approved.
    candidate_data: bool = True
    data_note: str = ""
    # A model that reasons before it answers spends its cap on both, so it's given this many times the task's
    # answer cap, and the worst case assumes it uses all of it.
    output_factor: int = 1
    # The worst case multiplies by this again where the documentation doesn't say that reasoning tokens count
    # inside the cap.
    worst_factor: int = 1
    enabled: bool = True
    disabled_reason: str = ""
    # Reached only when AI_PROVIDER names its provider: the model an existing deployment already uses.
    pin_only: bool = False
    params: dict[str, Any] = field(default_factory=dict)  # request parameters the adapter adds for this model

    @property
    def key(self) -> str:
        return f"{self.provider}:{self.model}"

    def price_on(self, day: date) -> Price:
        current = self.price
        for later in self.later_prices:
            if later.effective_from is not None and later.effective_from <= day:
                current = later
        return current

    def worst_price(self) -> Price:
        """The dearest of the price now and any later one: what a worst-case estimate uses."""
        return max(
            (self.price, *self.later_prices),
            key=lambda p: (p.input_per_million, p.output_per_million, p.audio_per_hour, p.per_thousand_characters),
        )


@dataclass(frozen=True)
class Provider:
    name: str
    label: str
    key_setting: str  # the environment variable that holds its key
    kinds: tuple[Kind, ...]
    data_handling: str  # what its documentation says happens to what it's sent
    data_source: str
    connection_test: str  # the request the manual connection test makes (it runs no model)
    console: str  # where a key is made
    needs: tuple[str, ...] = ()  # other settings it needs before it can be used


PROVIDERS: dict[str, Provider] = {
    p.name: p
    for p in (
        Provider(
            "groq",
            "Groq",
            "GROQ_API_KEY",
            ("text", "speech_to_text"),
            "Not retained by default and not used for training. Zero data retention is an organization setting.",
            "https://console.groq.com/docs/your-data",
            "GET /models",
            "https://console.groq.com/keys",
        ),
        Provider(
            "gemini",
            "Google Gemini",
            "GEMINI_API_KEY",
            ("text",),
            "Paid tier: not used to improve Google's products. Free tier: used for improvement, with human review, so "
            "approve it only with a paid-tier key. Interactions are stored (55 days on the paid tier) unless the "
            "request says store: false, which the adapter always does.",
            "https://aistudio.google.com/docs/logs-policy",
            "GET /models",
            "https://aistudio.google.com/api-keys",
        ),
        Provider(
            "openai",
            "OpenAI",
            "OPENAI_API_KEY",
            ("text",),
            "Not used for training. The Responses API keeps a response for 30 days unless the request says "
            "store: false, which the adapter always does. Zero data retention is arranged with OpenAI's sales team.",
            "https://developers.openai.com/api/docs/guides/your-data",
            "GET /models",
            "https://platform.openai.com/api-keys",
        ),
        Provider(
            "anthropic",
            "Anthropic Claude",
            "ANTHROPIC_API_KEY",
            ("text",),
            "Not used for training. Not retained by default, except the models that require 30-day retention "
            "(Claude Opus 5.6, Claude Fable 5.2), which are therefore not approved for candidate data here.",
            "https://platform.claude.com/docs/en/manage-claude/api-and-data-retention",
            "GET /models",
            "https://platform.claude.com/settings/keys",
        ),
        Provider(
            "xai",
            "xAI Grok",
            "XAI_API_KEY",
            ("text",),
            "Not used for training without permission. Requests are stored for 30 days unless the request says "
            "store: false, which the adapter always does. Zero data retention is a team setting.",
            "https://docs.grok.com/developers/faq/security",
            "GET /models",
            "https://console.x.ai",
        ),
        Provider(
            "deepgram",
            "Deepgram",
            "DEEPGRAM_API_KEY",
            ("speech_to_text",),
            "By default audio and transcripts are kept to improve Deepgram's models. Every request here is sent with "
            "mip_opt_out=true, which keeps them only while the request is processed.",
            "https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program",
            "GET /projects",
            "https://console.deepgram.com",
        ),
        Provider(
            "elevenlabs",
            "ElevenLabs",
            "ELEVENLABS_API_KEY",
            ("text_to_speech",),
            "Kept by default, and used to improve its models on non-enterprise plans unless the account's 'Improve "
            "the models for everyone' setting is off: turn it off before approving it. Zero retention is enterprise "
            "only.",
            "https://elevenlabs.io/docs/help-center/legal/is-my-data-used-to-improve-eleven-labs-ai-models",
            "GET /models",
            "https://elevenlabs.io/app/settings/api-keys",
            needs=("ELEVENLABS_VOICE_ID",),
        ),
    )
}
# The stable order ties are broken in (after cost, quality and latency), and the order the status page lists them.
PROVIDER_ORDER = tuple(PROVIDERS)

_GROQ_MODELS = "https://console.groq.com/docs/models"
_OPENAI_PRICING = "https://developers.openai.com/api/docs/pricing"
_ANTHROPIC_MODELS = "https://platform.claude.com/docs/en/about-claude/models/overview"
_GEMINI_PRICING = "https://aistudio.google.com/docs/pricing"
_XAI_MODELS = "https://docs.grok.com/developers/models"
_UNVERIFIED_SCHEMA = "Structured output isn't listed on its model page, so it's off until someone has checked it."
_UNVERIFIED_XAI = (
    "Its structured-output request was assembled from two documentation pages, not one REST example: off until a "
    "live test has confirmed it."
)

DEFAULT_ENTRIES: tuple[ModelEntry, ...] = (
    # Groq. Strict JSON schema output is documented for both gpt-oss models. Whisper bills by the hour of audio.
    ModelEntry(
        "groq",
        "openai/gpt-oss-20b",
        "text",
        TEXT_TASKS,
        tokens("0.17", "0.36"),
        _GROQ_MODELS,
        context_tokens=131_072,
        max_output_tokens=65_536,
        latency_target_ms=8_000,
        structured="json_schema",
        output_factor=2,
    ),
    ModelEntry(
        "groq",
        "openai/gpt-oss-120b",
        "text",
        TEXT_TASKS,
        tokens("0.33", "0.71"),
        _GROQ_MODELS,
        context_tokens=131_072,
        max_output_tokens=65_536,
        latency_target_ms=10_000,
        structured="json_schema",
        output_factor=2,
    ),
    ModelEntry(
        "groq",
        "whisper-large-v3-turbo",
        "speech_to_text",
        SPEECH_TO_TEXT,
        Price(audio_per_hour=Decimal("0.04"), min_audio_seconds=10),
        _GROQ_MODELS,
        max_audio_bytes=25 * 1024 * 1024,
        latency_target_ms=20_000,
    ),
    ModelEntry(
        "groq",
        "whisper-large-v3",
        "speech_to_text",
        SPEECH_TO_TEXT,
        Price(audio_per_hour=Decimal("0.111"), min_audio_seconds=10),
        _GROQ_MODELS,
        max_audio_bytes=25 * 1024 * 1024,
        latency_target_ms=30_000,
    ),
    # OpenAI, over the Responses API. Above 272,000 input tokens a request costs 2x input and 1.5x output.
    ModelEntry(
        "openai",
        "gpt-6-luna",
        "text",
        TEXT_TASKS,
        tokens(
            "0.10",
            "0.50",
            threshold_tokens=272_000,
            above_input_per_million=Decimal("0.20"),
            above_output_per_million=Decimal("0.75"),
        ),
        _OPENAI_PRICING,
        context_tokens=1_050_000,
        max_output_tokens=128_000,
        latency_target_ms=8_000,
        structured="json_schema",
        params={"reasoning": {"effort": "low"}},
        output_factor=2,
    ),
    ModelEntry(
        "openai",
        "gpt-6.1-terra",
        "text",
        TEXT_TASKS,
        tokens(
            "1",
            "5",
            threshold_tokens=272_000,
            above_input_per_million=Decimal(2),
            above_output_per_million=Decimal("7.5"),
        ),
        _OPENAI_PRICING,
        tier=ADVANCED,
        context_tokens=1_050_000,
        max_output_tokens=128_000,
        latency_target_ms=15_000,
        structured="json_schema",
        output_factor=2,
    ),
    ModelEntry(
        "openai",
        "gpt-6.2-sol",
        "text",
        TEXT_TASKS,
        tokens(
            "2",
            "10",
            threshold_tokens=272_000,
            above_input_per_million=Decimal(4),
            above_output_per_million=Decimal(15),
        ),
        _OPENAI_PRICING,
        tier=ADVANCED,
        context_tokens=1_050_000,
        max_output_tokens=128_000,
        latency_target_ms=25_000,
        structured="json_schema",
        output_factor=2,
    ),
    # Anthropic, over the Messages API. Haiku costs more for a prompt over 100,000 tokens. The models that need
    # 30-day retention are listed so the status page can say why they're not offered candidate data.
    ModelEntry(
        "anthropic",
        "claude-haiku-5-5",
        "text",
        TEXT_TASKS,
        tokens(
            "0.10",
            "0.50",
            threshold_tokens=100_000,
            above_input_per_million=Decimal("0.50"),
            above_output_per_million=Decimal("2.50"),
        ),
        _ANTHROPIC_MODELS,
        context_tokens=1_000_000,
        max_output_tokens=128_000,
        latency_target_ms=8_000,
        structured="json_schema",
        params={"thinking": {"type": "disabled"}},
    ),
    ModelEntry(
        "anthropic",
        "claude-sonnet-5-6",
        "text",
        TEXT_TASKS,
        tokens("2", "10"),
        _ANTHROPIC_MODELS,
        tier=ADVANCED,
        context_tokens=1_000_000,
        max_output_tokens=128_000,
        latency_target_ms=20_000,
        structured="json_schema",
        output_factor=2,
        params={"effort": "low"},
    ),
    ModelEntry(
        "anthropic",
        "claude-opus-5-6",
        "text",
        TEXT_TASKS,
        tokens("4", "20"),
        _ANTHROPIC_MODELS,
        tier=ADVANCED,
        context_tokens=1_000_000,
        max_output_tokens=128_000,
        latency_target_ms=30_000,
        structured="json_schema",
        candidate_data=False,
        data_note="Requires 30-day retention, so it's never sent candidate data.",
        output_factor=2,
        params={"effort": "low"},
    ),
    # Google Gemini, over the Interactions API. Its documentation doesn't say that thinking tokens count inside
    # max_output_tokens, so the worst case assumes twice the cap.
    ModelEntry(
        "gemini",
        "gemini-3.1-flash-lite",
        "text",
        TEXT_TASKS,
        tokens("0.25", "1.50"),
        _GEMINI_PRICING,
        context_tokens=1_048_576,
        max_output_tokens=65_536,
        latency_target_ms=8_000,
        structured="json_schema",
        worst_factor=2,
        params={"thinking_level": "low"},
    ),
    ModelEntry(
        "gemini",
        "gemini-3.5-flash-lite",
        "text",
        TEXT_TASKS,
        tokens("0.30", "2.50"),
        _GEMINI_PRICING,
        context_tokens=1_048_576,
        max_output_tokens=65_536,
        latency_target_ms=8_000,
        structured="json_schema",
        worst_factor=2,
        params={"thinking_level": "low"},
    ),
    ModelEntry(
        "gemini",
        "gemini-3.8-flash",
        "text",
        TEXT_TASKS,
        tokens("0.75", "3.75"),
        _GEMINI_PRICING,
        later_prices=(tokens("1.50", "7.50", effective_from=date(2027, 1, 1)),),
        context_tokens=1_048_576,
        max_output_tokens=65_536,
        latency_target_ms=12_000,
        structured="json_schema",
        worst_factor=2,
        params={"thinking_level": "low"},
        enabled=False,
        disabled_reason=_UNVERIFIED_SCHEMA,
    ),
    ModelEntry(
        "gemini",
        "gemini-helium",
        "text",
        TEXT_TASKS,
        tokens("1.50", "7.50"),
        _GEMINI_PRICING,
        tier=ADVANCED,
        context_tokens=1_048_576,
        max_output_tokens=65_536,
        latency_target_ms=25_000,
        structured="json_schema",
        worst_factor=2,
        params={"thinking_level": "low"},
    ),
    # xAI, over its Responses API. Above 200,000 input tokens the price doubles. Both ship switched off: the
    # structured-output request was put together from two pages of its documentation (the REST reference and the
    # text.format shape), not copied from one REST example, and it doesn't say whether reasoning tokens count inside
    # max_output_tokens or how a 5xx answer should be retried.
    ModelEntry(
        "xai",
        "grok-4.3",
        "text",
        TEXT_TASKS,
        tokens(
            "1.25",
            "2.50",
            threshold_tokens=200_000,
            above_input_per_million=Decimal("2.50"),
            above_output_per_million=Decimal("5.00"),
        ),
        _XAI_MODELS,
        context_tokens=1_000_000,
        max_output_tokens=128_000,
        latency_target_ms=15_000,
        structured="json_schema",
        output_factor=2,
        worst_factor=2,
        enabled=False,
        disabled_reason=_UNVERIFIED_XAI,
    ),
    ModelEntry(
        "xai",
        "grok-4.7",
        "text",
        TEXT_TASKS,
        tokens(
            "2.00",
            "6.00",
            threshold_tokens=200_000,
            above_input_per_million=Decimal("4.00"),
            above_output_per_million=Decimal("12.00"),
        ),
        _XAI_MODELS,
        tier=ADVANCED,
        context_tokens=500_000,
        max_output_tokens=128_000,
        latency_target_ms=25_000,
        structured="json_schema",
        output_factor=2,
        worst_factor=2,
        enabled=False,
        disabled_reason=_UNVERIFIED_XAI,
    ),
    # Deepgram: pre-recorded speech to text with word timings. Nova-3, one language, pay as you go.
    ModelEntry(
        "deepgram",
        "nova-3",
        "speech_to_text",
        SPEECH_TO_TEXT,
        Price(audio_per_hour=Decimal("0.258")),  # $0.0043 a minute
        "https://deepgram.com/pricing",
        max_audio_bytes=2 * 1024 * 1024 * 1024,
        latency_target_ms=30_000,
        data_note="Sent with mip_opt_out=true. Whether opting out changes the price isn't documented.",
    ),
    # ElevenLabs: text to speech.
    ModelEntry(
        "elevenlabs",
        "eleven_multilingual_v2",
        "text_to_speech",
        TEXT_TO_SPEECH,
        Price(per_thousand_characters=Decimal("0.08")),
        "https://elevenlabs.io/pricing/api",
        latency_target_ms=10_000,
        params={"max_characters": 10_000},
    ),
)

# What the deployment already uses when AI_PROVIDER names groq or gemini with no *_MODEL set. Their prices are the
# ones services/ai/usage.MODEL_PRICES has carried since 2026-12-20; they were not read again on 2026-12-28, and the
# Gemini documentation now lists gemini-2.5-flash as deprecated. Reached by a pin only, never chosen by the router.
LEGACY_ENTRIES: tuple[ModelEntry, ...] = (
    ModelEntry(
        "groq",
        "llama-3.3-70b-versatile",
        "text",
        TEXT_TASKS,
        tokens("0.59", "0.79"),
        "services/ai/usage.MODEL_PRICES",
        checked="2026-12-20",
        structured="json_object",
        pin_only=True,
        disabled_reason="Not read again on 2026-12-28: used only when AI_PROVIDER=groq names it.",
    ),
    ModelEntry(
        "gemini",
        "gemini-2.5-flash",
        "text",
        TEXT_TASKS,
        tokens("0.30", "2.50"),
        "services/ai/usage.MODEL_PRICES",
        checked="2026-12-20",
        structured="json_object",
        pin_only=True,
        disabled_reason="Listed as deprecated on 2026-12-28: used only when AI_PROVIDER=gemini names it.",
    ),
)


def _from_override(raw: dict[str, Any], base: ModelEntry | None) -> ModelEntry:
    """An AI_REGISTRY_OVERRIDES item: {"provider", "model", "tasks"?, "input_per_million"?, "output_per_million"?,
    "audio_per_hour"?, "per_thousand_characters"?, "tier"?, "enabled"?, "candidate_data"?, "latency_target_ms"?,
    "max_output_tokens"?, "context_tokens"?, "structured"?, "source"?, "checked"?}. A model the registry already
    has keeps what the override doesn't mention; a new one must say what it does and what it costs."""
    provider, model = str(raw["provider"]).lower(), str(raw["model"])
    if provider not in PROVIDERS:
        raise ValueError(f"AI_REGISTRY_OVERRIDES names an unknown provider {provider!r}")
    price_fields = {
        name: Decimal(str(raw[name]))
        for name in ("input_per_million", "output_per_million", "audio_per_hour", "per_thousand_characters")
        if name in raw
    }
    if base is None:
        tasks = frozenset(Task(task) for task in raw.get("tasks", ()))
        if not tasks or not price_fields:
            raise ValueError(f"AI_REGISTRY_OVERRIDES adds {provider}:{model} without its tasks or its price")
        kind: Kind = (
            "speech_to_text" if tasks <= SPEECH_TO_TEXT else "text_to_speech" if tasks <= TEXT_TO_SPEECH else "text"
        )
        base = ModelEntry(
            provider,
            model,
            kind,
            tasks,
            Price(),
            str(raw.get("source", "AI_REGISTRY_OVERRIDES")),
            checked=str(raw.get("checked", "")),
            structured="json_schema" if kind == "text" else "prompt",
        )
    changes: dict[str, Any] = {"price": replace(base.price, **price_fields)} if price_fields else {}
    if "tasks" in raw:
        changes["tasks"] = frozenset(Task(task) for task in raw["tasks"])
    for name in ("tier", "structured", "source", "checked"):
        if name in raw:
            changes[name] = str(raw[name])
    for name in ("enabled", "candidate_data"):
        if name in raw:
            changes[name] = bool(raw[name])
    for name in ("latency_target_ms", "max_output_tokens", "context_tokens"):
        if name in raw:
            changes[name] = int(raw[name])
    return replace(base, **changes)


def entries(config: Settings) -> list[ModelEntry]:
    """The registry as this deployment sees it: the defaults, then the operator's overrides and switches."""
    by_key = {entry.key: entry for entry in (*DEFAULT_ENTRIES, *LEGACY_ENTRIES)}
    for raw in config.ai_registry_overrides:
        entry = _from_override(raw, by_key.get(f"{str(raw.get('provider', '')).lower()}:{raw.get('model')}"))
        by_key[entry.key] = entry
    for key in config.ai_enabled_models:
        if key in by_key and not by_key[key].pin_only:
            by_key[key] = replace(by_key[key], enabled=True, disabled_reason="")
    for key in config.ai_disabled_models:
        if key in by_key:
            by_key[key] = replace(by_key[key], enabled=False, disabled_reason="Switched off by AI_DISABLED_MODELS.")
    return list(by_key.values())


def find(config: Settings, provider: str, model: str) -> ModelEntry | None:
    return next((entry for entry in entries(config) if entry.provider == provider and entry.model == model), None)


def missing_settings(config: Settings, provider: str) -> list[str]:
    """The settings a provider still needs before it can be used, by name. Empty: it's configured."""
    info = PROVIDERS[provider]
    missing = [] if config.ai_key(provider) else [info.key_setting]
    missing += [name for name in info.needs if not getattr(config, name.lower(), None)]
    return missing


def configured(config: Settings, provider: str) -> bool:
    return not missing_settings(config, provider)


def candidate_data_providers(config: Settings) -> frozenset[str]:
    """The providers that may be sent candidate data. AI_CANDIDATE_DATA_PROVIDERS when it's set; otherwise only the
    provider AI_PROVIDER already sends it to today (groq or gemini). Nothing else, and nothing by default."""
    if config.ai_candidate_data_providers is not None:
        return frozenset(name for name in config.ai_candidate_data_providers if name in PROVIDERS)
    return frozenset({config.ai_provider}) if config.ai_provider in ("groq", "gemini") else frozenset()
