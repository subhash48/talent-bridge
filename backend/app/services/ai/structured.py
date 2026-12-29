"""One way to ask a hosted model for structured output, for every feature added since the provider methods in
client.py: the Career Copilot, gig and Simple Hire drafts, and the screening extractor.

    result = await structured.generate(provider, feature="copilot.drafts", system=..., prompt=...,
                                       schema=Drafts, fallback=lambda: rule_based_drafts(...), check=...)

- The answer must be one JSON object that validates against schema. check() may then refuse it (raise
  Rejected), for instance when a quoted passage isn't in the résumé.
- A failed, malformed or refused answer is retried once; then the rule-based fallback answers. A timeout counts
  as a failure. The fallback always works with no AI provider at all, so no feature depends on one.
- Each person has AI_REQUESTS_PER_HOUR across these features; past it they get the fallback, never an error.
- Each request spends its scope's AI credits (app/billing/metering.py): a plan without the feature, or a month's
  credits used up, gets the fallback with a note saying why; a failed request's credits are refunded.
- Only metadata is kept (ai_generations): the feature, provider, model, outcome, attempts, latency, credits and the
  tokens the provider reported. Never the prompt or the answer.

Prompts that carry user or third-party text fence it with untrusted.fence(), and every system prompt here ends
with untrusted.UNTRUSTED_RULE.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import metering
from app.core.config import settings
from app.core.rate_limit import RateLimiter
from app.models import AIGeneration
from app.services.ai import usage as ai_usage
from app.services.ai.client import AIProvider, AIProviderError
from app.services.ai.untrusted import UNTRUSTED_RULE

logger = logging.getLogger(__name__)

ATTEMPTS = 2


class Rejected(Exception):
    """check() refused a model's answer: it broke a rule the schema can't express."""

    def __init__(self, reason: str, unsupported: int = 0) -> None:
        super().__init__(reason)
        self.unsupported = unsupported


@dataclass(frozen=True)
class Generated[Result]:
    value: Result
    source: Literal["ai", "rules"]  # the model's answer, or the rule-based one
    model: str
    notes: tuple[str, ...] = field(default=())


_limiter = RateLimiter(settings.ai_requests_per_hour, 3600, "You've used the AI a lot this hour.")


def system_prompt(*lines: str) -> str:
    """A system prompt: the feature's own lines, then the rule about untrusted text and the JSON instruction."""
    return "\n".join([*lines, f"- {UNTRUSTED_RULE}", "- Respond with a single JSON object only."])


async def generate[Result: BaseModel](
    provider: AIProvider,
    *,
    feature: str,
    system: str,
    prompt: str,
    schema: type[Result],
    fallback: Callable[[], Result],
    check: Callable[[Result], Result] | None = None,
    user_id: uuid.UUID | None = None,
    session: AsyncSession | None = None,
) -> Generated[Result]:
    started = time.monotonic()
    if not provider.supports_structured:
        return _fallback(fallback, "rules", ())
    if user_id is not None and not _limiter.allow(str(user_id)):
        await _record(session, user_id, feature, provider, "fallback", 0, started)
        return _fallback(fallback, f"rules (AI limit reached for {provider.name})", ("ai_limit_reached",))

    meter = await metering.start(session, user=user_id, action=feature, provider=provider)
    if meter.denied is not None:
        meter.outcome = "fallback"
        await metering.finish(session, meter)
        return _fallback(fallback, metering.RULES_BECAUSE[meter.denied], (metering.NOTE[meter.denied],))
    meter.usage = ai_usage.start()
    if meter.scope is not None:
        meter.scope.schema = schema  # so a routed model is held to the answer's shape (services/ai/router)

    unsupported = 0
    outcome = "error"
    for attempt in range(1, ATTEMPTS + 1):
        try:
            text = await asyncio.wait_for(provider.complete_json(system, prompt), settings.ai_timeout_seconds)
            value = provider.parse_json(text, schema)
            if check is not None:
                value = check(value)
        except Rejected as exc:
            unsupported += exc.unsupported
            outcome = "rejected"
            logger.info("ai.%s rejected on attempt %d: %s", feature, attempt, exc)
            continue
        except (AIProviderError, TimeoutError) as exc:
            outcome = "error"
            logger.warning("ai.%s failed on attempt %d: %s", feature, attempt, exc.__class__.__name__)
            continue
        await _finish(session, meter, user_id, feature, provider, "ok", attempt, started, unsupported)
        return Generated(value=value, source="ai", model=provider.model)

    await _finish(session, meter, user_id, feature, provider, outcome, ATTEMPTS, started, unsupported)
    return _fallback(fallback, f"rules (fallback from {provider.name})", ("ai_unavailable",))


async def _finish(
    session: AsyncSession | None,
    meter: metering.Meter,
    user_id: uuid.UUID | None,
    feature: str,
    provider: AIProvider,
    outcome: str,
    attempts: int,
    started: float,
    unsupported: int,
) -> None:
    """Keep or refund the request's credits and record it; a request no scope pays for is only recorded."""
    if not meter.tracked:
        await _record(session, user_id, feature, provider, outcome, attempts, started, unsupported, meter)
        return
    meter.outcome, meter.attempts, meter.unsupported_claims = outcome, attempts, unsupported
    await metering.finish(session, meter)


def _fallback[Result](fallback: Callable[[], Result], model: str, notes: tuple[str, ...]) -> Generated[Result]:
    return Generated(value=fallback(), source="rules", model=model, notes=notes)


async def _record(
    session: AsyncSession | None,
    user_id: uuid.UUID | None,
    feature: str,
    provider: AIProvider,
    outcome: str,
    attempts: int,
    started: float,
    unsupported: int = 0,
    meter: metering.Meter | None = None,
) -> None:
    if session is None:
        return
    routed = meter.scope if meter is not None else None  # the route the model router chose, when it chose one
    session.add(
        AIGeneration(
            id=uuid.uuid4(),
            user_id=user_id,
            feature=feature,
            provider=routed.provider if routed and routed.provider else provider.name,
            model=routed.model if routed and routed.model else provider.model,
            outcome=outcome,
            attempts=attempts,
            latency_ms=int((time.monotonic() - started) * 1000),
            unsupported_claims=unsupported,
        )
    )
