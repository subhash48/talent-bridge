"""What a hosted model reported using, per AI request, for billing's cost monitoring (app/billing/metering.py).

The metering wrapper opens a Usage before it calls the provider; the provider adds what each response says it used
(Groq's `usage`, Gemini's `usageMetadata`). A retry adds to the same Usage, so the total is what the request cost.
A ContextVar carries it, so no provider method needs another argument, and requests running side by side (each in
its own task) never mix their counts.

Estimated cost uses MODEL_PRICES: list prices in US dollars per million tokens, as the providers published them when
this was written. They're estimates for monitoring, never a bill: AI_MODEL_PRICES overrides them, and docs/billing.md
says where to check the current ones.
"""

from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

from app.core.config import settings

# (input, output) US dollars per million tokens. The two gpt-oss prices were read on 2026-12-28 from
# console.groq.com/docs/models (they were 0.15/0.60 and 0.075/0.30 here before); the rest on 2026-12-20. See
# docs/billing.md, "AI cost". The model router prices what it routes from its own registry
# (services/ai/router/registry.py), which records a source and a date for every entry.
MODEL_PRICES: dict[str, tuple[float, float]] = {
    "openai/gpt-oss-120b": (0.33, 0.71),
    "openai/gpt-oss-20b": (0.17, 0.36),
    "llama-3.3-70b-versatile": (0.59, 0.79),
    "llama-3.1-8b-instant": (0.05, 0.08),
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.5-flash-lite": (0.10, 0.40),
    "gemini-2.5-pro": (1.25, 10.00),
}
# Speech to text, per request: Groq bills Whisper by the hour of audio, with a minimum per request. A spoken request
# is short, so this is the minimum, at whisper-large-v3-turbo's list price.
TRANSCRIPTION_COST_MICROS = 111  # $0.04 an hour, 10 seconds minimum


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    reported: bool = False  # whether any response said what it used
    transcriptions: int = 0


_current: ContextVar[Usage | None] = ContextVar("ai_usage", default=None)


def start() -> Usage:
    """Count what this task's provider calls use from now on."""
    usage = Usage()
    _current.set(usage)
    return usage


def record_response(provider: str, data: dict[str, Any]) -> None:
    """Add the token counts one response reports (nothing, when it doesn't)."""
    usage = _current.get()
    if usage is None or not isinstance(data, dict):
        return
    if provider == "gemini":
        meta = data.get("usageMetadata") or {}
        prompt, output = meta.get("promptTokenCount"), meta.get("candidatesTokenCount")
    else:  # OpenAI-compatible (Groq)
        meta = data.get("usage") or {}
        prompt, output = meta.get("prompt_tokens"), meta.get("completion_tokens")
    if isinstance(prompt, int) and isinstance(output, int):
        usage.input_tokens += max(prompt, 0)
        usage.output_tokens += max(output, 0)
        usage.reported = True


def record_transcription() -> None:
    usage = _current.get()
    if usage is not None:
        usage.transcriptions += 1


def add(input_tokens: int | None, output_tokens: int | None) -> None:
    """Add the tokens one answer used, for a provider whose answer the model router read itself."""
    usage = _current.get()
    if usage is None or input_tokens is None or output_tokens is None:
        return
    usage.input_tokens += max(input_tokens, 0)
    usage.output_tokens += max(output_tokens, 0)
    usage.reported = True


def snapshot() -> tuple[int, int] | None:
    """The counts so far, to tell afterwards what one call added (since())."""
    usage = _current.get()
    return None if usage is None else (usage.input_tokens, usage.output_tokens)


def since(before: tuple[int, int] | None) -> tuple[int, int] | None:
    """The (input, output) tokens reported since the snapshot, or None when nothing was."""
    usage = _current.get()
    if usage is None or before is None or not usage.reported:
        return None
    added = (usage.input_tokens - before[0], usage.output_tokens - before[1])
    return added if added != (0, 0) else None


def prices() -> dict[str, tuple[float, float]]:
    return {**MODEL_PRICES, **settings.ai_model_prices}


def cost_micros(model: str, usage: Usage) -> int | None:
    """Estimated provider cost in millionths of a US dollar, or None when the model or its usage is unknown."""
    if usage.transcriptions:
        return usage.transcriptions * TRANSCRIPTION_COST_MICROS
    rates = prices().get(model)
    if rates is None or not usage.reported:
        return None
    return round(usage.input_tokens * rates[0] + usage.output_tokens * rates[1])
