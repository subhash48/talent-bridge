"""Cost arithmetic for the router, in whole millionths of a US dollar (micros). Deterministic: no model is asked.

Two numbers per request and model:

- the worst case, held before anything is sent. It is an upper bound: every byte of input counted as a token (a
  token is at least a byte), the output at everything the model is allowed (ModelEntry.output_factor, and
  worst_factor where the cap's meaning isn't documented), audio at the longest it can be
  for its size, at the dearest of the model's current and announced prices, rounded up.
- the expected cost, which only ranks models: a quarter of the bytes as input tokens and half the output cap.

After the provider answers, `actual` prices what it reported and the hold is settled to that.
"""

import math
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from fractions import Fraction

from app.services.ai.router.registry import ModelEntry, Price
from app.services.ai.router.tasks import Kind

MICROS_PER_DOLLAR = 1_000_000
# Tokens a request adds around the text it's given: roles, the JSON instruction, formatting.
TOKEN_OVERHEAD = 256
# The lowest bitrate a recording is assumed to have, in bits per second, by container. A lower one would make audio
# longer than the bound, so it is deliberately below anything a browser records (Opus speech is 16 kbps and up).
MIN_BITRATE = {"audio/wav": 64_000, "audio/x-wav": 64_000, "audio/wave": 64_000}
DEFAULT_MIN_BITRATE = 6_000


@dataclass(frozen=True)
class Demand:
    """What a request will ask of a model, as sizes. Never the content."""

    kind: Kind
    input_bytes: int = 0  # text tasks: the system prompt, the prompt and the schema, in UTF-8 bytes
    max_output_tokens: int = 0
    audio_bytes: int = 0
    content_type: str = ""
    audio_seconds: float | None = None  # the caller's measure, when it has one: ranks routes, never bounds them
    characters: int = 0  # text to speech


@dataclass(frozen=True)
class Used:
    """What a provider reported using for one answer."""

    input_tokens: int = 0
    output_tokens: int = 0
    audio_seconds: float = 0.0
    characters: int = 0


@dataclass(frozen=True)
class Estimate:
    expected_micros: int
    worst_micros: int  # for one attempt


def usd_to_micros(amount: Decimal) -> int:
    return int(amount * MICROS_PER_DOLLAR)


def _round(value: Fraction, *, up: bool) -> int:
    return math.ceil(value) if up else round(value)


def text_micros(price: Price, input_tokens: int, output_tokens: int, *, up: bool = False) -> int:
    """Dollars per million tokens is micros per token, so no scaling is needed."""
    above = price.threshold_tokens is not None and input_tokens > price.threshold_tokens
    input_rate = price.above_input_per_million if above and price.above_input_per_million else price.input_per_million
    output_rate = (
        price.above_output_per_million if above and price.above_output_per_million else price.output_per_million
    )
    return _round(
        Fraction(input_tokens) * Fraction(input_rate) + Fraction(output_tokens) * Fraction(output_rate), up=up
    )


def audio_micros(price: Price, seconds: float, *, up: bool = False) -> int:
    billed = max(Fraction(str(seconds)), Fraction(price.min_audio_seconds))
    return _round(billed * Fraction(price.audio_per_hour) * MICROS_PER_DOLLAR / 3600, up=up)


def speech_micros(price: Price, characters: int, *, up: bool = False) -> int:
    return _round(Fraction(characters) * Fraction(price.per_thousand_characters) * 1000, up=up)


def audio_seconds_bound(size_bytes: int, content_type: str) -> int:
    """The longest a recording of this size can be, at the lowest bitrate its container is assumed to carry."""
    kind = content_type.split(";")[0].strip().lower()
    return math.ceil(size_bytes * 8 / MIN_BITRATE.get(kind, DEFAULT_MIN_BITRATE))


def input_tokens_bound(input_bytes: int) -> int:
    return input_bytes + TOKEN_OVERHEAD


def estimate(entry: ModelEntry, demand: Demand, today: date) -> Estimate:
    price, worst = entry.price_on(today), entry.worst_price()
    if demand.kind == "text":
        cap = demand.max_output_tokens
        return Estimate(
            expected_micros=text_micros(price, math.ceil(demand.input_bytes / 4) + TOKEN_OVERHEAD, cap // 2, up=True),
            worst_micros=text_micros(
                worst, input_tokens_bound(demand.input_bytes), cap * entry.output_factor * entry.worst_factor, up=True
            ),
        )
    if demand.kind == "speech_to_text":
        bound = audio_seconds_bound(demand.audio_bytes, demand.content_type)
        likely = min(demand.audio_seconds, bound) if demand.audio_seconds is not None else bound
        return Estimate(audio_micros(price, likely, up=True), audio_micros(worst, bound, up=True))
    return Estimate(speech_micros(price, demand.characters, up=True), speech_micros(worst, demand.characters, up=True))


def actual(entry: ModelEntry, used: Used, today: date) -> int:
    price = entry.price_on(today)
    if entry.kind == "text":
        return text_micros(price, used.input_tokens, used.output_tokens, up=True)
    if entry.kind == "speech_to_text":
        return audio_micros(price, used.audio_seconds, up=True)
    return speech_micros(price, used.characters, up=True)


def spent(entry: ModelEntry, used: object | None, worst: int, today: date) -> int:
    """What one answer cost: what the provider reported, priced; the worst case when it reported nothing.
    `used` is an adapter's Used (tokens, seconds or characters, each possibly unreported)."""
    if used is None:
        return worst
    if entry.kind == "text":
        tokens_in, tokens_out = getattr(used, "input_tokens", None), getattr(used, "output_tokens", None)
        if tokens_in is None or tokens_out is None:
            return worst
        return actual(entry, Used(input_tokens=tokens_in, output_tokens=tokens_out), today)
    if entry.kind == "speech_to_text":
        seconds = getattr(used, "audio_seconds", None)
        return worst if seconds is None else actual(entry, Used(audio_seconds=seconds), today)
    characters = getattr(used, "characters", None)
    return actual(entry, Used(characters=characters), today) if characters else worst


def dollars(micros: int) -> str:
    """Micros as a dollar amount for people: $0.0043."""
    whole, _, fraction = f"{Decimal(micros) / MICROS_PER_DOLLAR:.6f}".rstrip("0").partition(".")
    return f"${whole}.{fraction.ljust(2, '0')}"
