"""The one way an AI request spends credits: reserve, call the model, then keep the credits or give them back.

    meter = await metering.start(session, user=user, action="candidate.prep", provider=provider)
    result, model = await metering.attempt(meter, provider, lambda p: p.prepare_candidate(context))
    await metering.finish(session, meter)

or `await metering.run(...)` for all three. structured.generate does the same for the structured features.

1. start() checks the scope's plan includes the action's feature and takes the action's credits from this month's
   balance in one atomic update (billing/credits.py), committed at once so a concurrent request sees it.
2. attempt() calls the model, counting the tokens it reports (services/ai/usage.py). No database work, so several
   attempts can run side by side (a batch of drafts).
3. finish() keeps the credits when the model answered, and refunds them when it failed: a provider outage costs the
   customer nothing. It also records the request's metadata in ai_generations: whose credits, how many, the tokens
   and the estimated provider cost. Never the prompt or the answer.

When the AI isn't available to the scope (the plan doesn't include it, or this month's credits are used up), the
request gets the rule-based answer it would get without any AI provider, marked as such, never an error. Speech to
text has no rule-based version, so it's refused (403 plan_upgrade_required / ai_credits_exhausted).

The offline mock provider costs nothing: it isn't a model. While BILLING_ENFORCED is off nothing is refused, but
hosted requests still spend credits, so usage and cost are recorded from day one.

The model router (services/ai/router) needs to know what a request is before it can route it, and a provider method
is only handed a prompt. So start() and attempt() bind the request's scope (services/ai/scope.py): the feature, who
asked, the plan the server resolved and the session. The router writes back which provider and model answered and
what it cost, and finish() records that instead of the provider's own name.

Durability: on Postgres the credit and metadata writes use their own short transaction (a separate session on the
same engine), so they commit at once and never commit or roll back the caller's work, and no lock is held while the
model runs. SQLite allows one writer at a time, so there they go through the caller's session and commit it.
"""

import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import credits, entitlements
from app.billing.catalog import AIAction, action_for
from app.core.config import settings
from app.core.errors import ForbiddenError
from app.models import AIGeneration, User
from app.models.base import utcnow
from app.services.ai import scope as ai_scope
from app.services.ai import usage as ai_usage
from app.services.ai.client import AIProvider, AIProviderError

logger = logging.getLogger(__name__)

PLAN_REQUIRED = "plan_required"
CREDITS_EXHAUSTED = "credits_exhausted"
# What the response says wrote it, when the AI wasn't available to this scope.
RULES_BECAUSE = {
    PLAN_REQUIRED: "rules (AI isn't included in your plan)",
    CREDITS_EXHAUSTED: "rules (this month's AI credits are used up)",
}
# The notes structured features return, which the website turns into a line under the answer.
NOTE = {PLAN_REQUIRED: "ai_plan_required", CREDITS_EXHAUSTED: "ai_credits_exhausted"}
REFUSAL = {
    PLAN_REQUIRED: (
        "This AI feature isn't included in your plan. Upgrade in Billing to use it.",
        "plan_upgrade_required",
    ),
    CREDITS_EXHAUSTED: (
        "You've used this month's AI credits. They renew on the 1st, or upgrade in Billing for more.",
        "ai_credits_exhausted",
    ),
}


@dataclass
class Meter:
    action: AIAction
    feature_name: str  # what the AI layer calls it, recorded in ai_generations
    user_id: uuid.UUID | None
    account_id: uuid.UUID | None = None
    denied: str | None = None  # PLAN_REQUIRED or CREDITS_EXHAUSTED
    spent: credits.Spent | None = None
    usage: ai_usage.Usage = field(default_factory=ai_usage.Usage)
    started: float = field(default_factory=time.monotonic)
    outcome: str = "error"  # ok, error, rejected or fallback, set by attempt()
    attempts: int = 0
    unsupported_claims: int = 0
    provider: str = ""
    model: str = ""
    tracked: bool = False  # whether finish() has anything to record
    # What the model router knows this request as (services/ai/scope.py), and what it reports back.
    scope: ai_scope.CallScope | None = None
    cost_micros: int | None = None  # the router's own figure, when it has one

    @property
    def credits(self) -> int:
        return self.spent.credits if self.spent else 0


@asynccontextmanager
async def _durable(session: AsyncSession) -> AsyncIterator[AsyncSession]:
    """A session whose writes commit now (see the module's docstring)."""
    if session.get_bind().dialect.name == "postgresql":
        async with AsyncSession(bind=session.bind, expire_on_commit=False) as own:
            yield own
            await own.commit()
    else:
        yield session
        await session.commit()


def _hosted(provider: AIProvider) -> bool:
    return provider.name != "mock"


async def start(
    session: AsyncSession | None,
    *,
    user: User | uuid.UUID | None,
    action: str,
    provider: AIProvider,
    scope: entitlements.Scope | None = None,
) -> Meter:
    """Check the plan and take the credits. A denied meter means: answer with the rules (or refuse, see refuse()).
    scope: whose credits, when it isn't the user's own scope (a workspace's request with no one person behind it)."""
    spec = action_for(action)
    user_id = user.id if isinstance(user, User) else user
    meter = Meter(action=spec, feature_name=action, user_id=user_id, provider=provider.name, model=provider.model)
    meter.scope = ai_scope.CallScope(feature=action, user_id=user_id, session=session)
    ai_scope.bind(meter.scope)
    hosted = _hosted(provider)
    # The mock provider isn't a model: nothing to charge, and nothing to check unless billing is enforced.
    if session is None or (user is None and scope is None) or (not hosted and not settings.billing_enforced):
        return meter
    scope = scope or await entitlements.scope_of_user(session, user)
    if scope is None:
        return meter
    entitlement = await entitlements.resolve(session, scope)
    meter.scope.plan_code = entitlement.plan_code
    if spec.feature is not None and not entitlement.allows(spec.feature):
        meter.denied = PLAN_REQUIRED
        return meter
    if not hosted:
        return meter
    async with _durable(session) as writer:
        account = await entitlements.ensure_account(writer, scope)
        meter.account_id = meter.scope.account_id = account.id
        meter.spent = await credits.spend(
            writer,
            account.id,
            spec.credits,
            allocation=entitlement.limits.ai_credits,
            enforced=entitlement.enforced,
            action=spec.key,
            user_id=user_id,
        )
    if meter.spent is None:
        meter.denied = CREDITS_EXHAUSTED
        logger.info("billing.credits_exhausted account=%s action=%s", meter.account_id, spec.key)
    meter.tracked = True
    return meter


def refuse(meter: Meter) -> None:
    """Raise the 403 for an action that has no rule-based answer to give instead."""
    if meter.denied is not None:
        message, code = REFUSAL[meter.denied]
        raise ForbiddenError(message, code=code)


async def attempt[Result](
    meter: Meter, provider: AIProvider, call: Callable[[AIProvider], Awaitable[Result]]
) -> tuple[Result, str]:
    """Call the model (or, when the AI isn't available to this scope or the model fails, the rule-based provider).
    Returns the result and what wrote it."""
    from app.services.ai.fallback import MockProvider

    if meter.denied is not None:
        if not meter.action.has_fallback:
            refuse(meter)
        meter.outcome = "fallback"
        return await call(MockProvider()), RULES_BECAUSE[meter.denied]
    meter.usage = ai_usage.start()
    meter.attempts = 1
    ai_scope.bind(meter.scope)  # several attempts may run side by side, each in its own task
    try:
        result = await call(provider)
    except AIProviderError as exc:
        meter.outcome = "error"
        if not _hosted(provider):
            raise
        logger.warning("%s failed (%s); answering with the mock provider instead.", provider.name, exc)
        return await call(MockProvider()), f"mock (fallback from {provider.name})"
    meter.outcome = "ok"
    return result, _answered_by(meter)[1] or provider.model


def _answered_by(meter: Meter) -> tuple[str, str]:
    """The provider and model that did the work: the route the model router chose, when it chose one."""
    routed = meter.scope
    if routed is not None and routed.provider and routed.model:
        return routed.provider, routed.model
    return meter.provider, meter.model


async def finish(session: AsyncSession | None, meter: Meter) -> None:
    """Keep the credits if the model answered, refund them if not, and record the request's metadata."""
    if session is None or not meter.tracked:
        return
    answered = meter.outcome == "ok"
    provider, model = _answered_by(meter)
    cost = meter.cost_micros if meter.cost_micros is not None else meter.scope.cost_micros if meter.scope else None
    async with _durable(session) as writer:
        if meter.spent is not None and not answered and meter.account_id is not None:
            await credits.refund(
                writer, meter.account_id, meter.spent, action=meter.action.key, reason=f"AI request {meter.outcome}"
            )
        writer.add(
            AIGeneration(
                id=uuid.uuid4(),
                user_id=meter.user_id,
                feature=meter.feature_name,
                provider=provider,
                model=model,
                outcome=meter.outcome if meter.denied is None else "fallback",
                attempts=meter.attempts,
                latency_ms=int((time.monotonic() - meter.started) * 1000),
                unsupported_claims=meter.unsupported_claims,
                account_id=meter.account_id,
                credits=meter.credits if answered else 0,
                input_tokens=meter.usage.input_tokens if meter.usage.reported else None,
                output_tokens=meter.usage.output_tokens if meter.usage.reported else None,
                cost_micros=cost if cost is not None else ai_usage.cost_micros(model, meter.usage),
                created_at=utcnow(),
            )
        )


async def run[Result](
    session: AsyncSession | None,
    *,
    user: User | uuid.UUID | None,
    action: str,
    provider: AIProvider,
    call: Callable[[AIProvider], Awaitable[Result]],
) -> tuple[Result, str]:
    """start(), attempt() and finish() for one request."""
    meter = await start(session, user=user, action=action, provider=provider)
    try:
        return await attempt(meter, provider, call)
    finally:
        await finish(session, meter)
