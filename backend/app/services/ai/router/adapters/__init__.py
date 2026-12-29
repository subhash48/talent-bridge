"""The provider adapters, and the one place they're built from the settings.

A key is read from the settings here and handed to the adapter that sends it; it goes nowhere else. The address is
Settings.ai_base_url(), which in production is always the provider's real one.
"""

import re
from typing import Any

import httpx

from app.core.config import Settings
from app.services.ai.router.adapters.base import Adapter, TextRequest
from app.services.ai.router.adapters.speech import DeepgramAdapter, ElevenLabsAdapter, GroqWhisperAdapter
from app.services.ai.router.adapters.text import AnthropicAdapter, GeminiAdapter, GroqAdapter, OpenAIAdapter, XAIAdapter

TEXT = {"openai": OpenAIAdapter, "xai": XAIAdapter, "groq": GroqAdapter}
SPEECH_TO_TEXT = {"deepgram": DeepgramAdapter, "groq": GroqWhisperAdapter}
TEXT_TO_SPEECH = {"elevenlabs": ElevenLabsAdapter}


def build(config: Settings, provider: str, kind: str, transport: httpx.AsyncBaseTransport | None = None) -> Adapter:
    """The adapter for a provider and a kind of work. Raises KeyError for a pair that has none, and ValueError
    when the provider's key isn't set (the policy never routes to one)."""
    key = config.ai_key(provider)
    if not key:
        raise ValueError(f"{provider} has no API key")
    base_url = config.ai_base_url(provider)
    if kind == "text" and provider == "anthropic":
        return AnthropicAdapter(api_key=key, base_url=base_url, version=config.anthropic_version, transport=transport)
    if kind == "text" and provider == "gemini":
        return GeminiAdapter(api_key=key, base_url=base_url, revision=config.gemini_api_revision, transport=transport)
    table = {"text": TEXT, "speech_to_text": SPEECH_TO_TEXT, "text_to_speech": TEXT_TO_SPEECH}[kind]
    return table[provider](api_key=key, base_url=base_url, transport=transport)


def text_request(
    entry: Any, system: str, prompt: str, cap: int, timeout: float, strict: dict[str, Any] | None, name: str
) -> TextRequest:
    """The request for one registry entry (registry.ModelEntry): the answer cap times what the model spends on
    reasoning inside it, the strict schema where the model enforces one, and the model's own parameters."""
    return TextRequest(
        model=entry.model,
        system=system,
        prompt=prompt,
        max_output_tokens=cap * entry.output_factor,
        timeout=timeout,
        schema=strict if entry.structured == "json_schema" else None,
        schema_name=re.sub(r"[^A-Za-z0-9_-]", "_", name)[:64] or "answer",
        params={key: value for key, value in entry.params.items() if key != "max_characters"},
    )


def any_adapter(config: Settings, provider: str, transport: httpx.AsyncBaseTransport | None = None) -> Adapter:
    """Any adapter of the provider, for the connection test (they share the key and the address)."""
    for kind in ("text", "speech_to_text", "text_to_speech"):
        try:
            return build(config, provider, kind, transport)
        except KeyError:
            continue
    raise KeyError(provider)
