"""What an administrator sees and can do with the model router: the status of every provider, a dry run of the
routing decision, the manual connection test and the evaluation run. The admin API (api/admin_ai.py) and the command
line (app/db/ai_router.py) are both thin layers over this.

Nothing here returns, prints or stores a key: a key is "set" or "not set", named by its environment variable. A
provider's error is its HTTP status and machine-readable code. The dry run and the status page send nothing to any
provider; the connection test and the evaluation do, and only when someone asks for them.
"""

import json
import statistics
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import catalog
from app.billing.credits import month_bounds
from app.core.config import AI_BASE_URLS, AI_PROVIDER_PINS, Settings
from app.core.errors import BadRequestError, NotFoundError
from app.models import AIBudgetPeriod, AIGeneration, AIModelEvaluation, AIProviderStatus
from app.models.base import utcnow
from app.schemas.ai_router import (
    AIStatus,
    Amount,
    AnsweredBy,
    BudgetRead,
    ConnectionTestRead,
    ExcludedRead,
    ModelRead,
    ProviderRead,
    QualityRead,
    RouteEstimate,
    SimulationRead,
    SimulationRequest,
    TaskRouteRead,
)
from app.services.ai.router import adapters, costs, evaluation, ledger, policy, registry, tasks
from app.services.ai.router import schema as schemas
from app.services.ai.router.adapters import base
from app.services.ai.router.adapters.fixture import MODEL as FIXTURE_MODEL
from app.services.ai.router.adapters.fixture import NAME as FIXTURE_NAME
from app.services.ai.router.contract import NOT_CONFIGURED, Payer, Task
from app.services.ai.router.service import NO_PLATFORM_BUDGET, VOICE, RoutingService

CAPABILITY = {
    "text": "Text and structured output",
    "speech_to_text": "Speech to text",
    "text_to_speech": "Text to speech",
}
BUDGETS = {
    ledger.PLATFORM: ("Hirvello's own budget (what applicants use)", "AI_PLATFORM_BUDGET_USD"),
    ledger.TOTAL: ("Every hosted AI request, in total", "AI_SPEND_CAP_USD"),
}
DRY_RUN = "A dry run: nothing was sent to a provider, held in a budget or recorded."
NO_LEDGER = "The usage ledger isn't in this database (migration 031), so the request would be refused."
# The size a simulated recording is assumed to have: speech as a browser records it.
SIMULATED_AUDIO_BITS_PER_SECOND = 16_000
HINTS = {
    base.AUTH: "The key was refused: check it in the provider's console.",
    base.BILLING: "The provider's account is out of credit or over its spend limit.",
    base.NOT_FOUND: "The address wasn't found: check the provider's base address.",
    base.RATE_LIMITED: "The provider is rate limiting this key: try again in a minute.",
    base.TRANSIENT: "The provider couldn't be reached or failed: try again.",
    base.AMBIGUOUS: "The provider didn't answer in time: try again.",
}
UNUSABLE = (base.TRUNCATED, base.REFUSED, base.MALFORMED)  # the model answered and the answer can't be used


def amount(micros: int) -> Amount:
    return Amount(micros=micros, display=costs.dollars(micros))


def _usd(value: Decimal) -> str:
    whole, _, fraction = f"{value:f}".partition(".")
    return f"${whole}.{fraction.rstrip('0').ljust(2, '0')}"


def price_lines(entry: registry.ModelEntry) -> list[str]:
    """A model's list prices in words, with any announced change and the day it starts."""
    lines = []
    for price in (entry.price, *entry.later_prices):
        parts = []
        if price.input_per_million or price.output_per_million:
            parts.append(
                f"{_usd(price.input_per_million)} in and {_usd(price.output_per_million)} out per million tokens"
            )
            if price.threshold_tokens is not None and price.above_input_per_million is not None:
                parts.append(
                    f"above {price.threshold_tokens:,} input tokens {_usd(price.above_input_per_million)} in and "
                    f"{_usd(price.above_output_per_million or price.output_per_million)} out"
                )
        if price.audio_per_hour:
            minimum = f", at least {price.min_audio_seconds} s a request" if price.min_audio_seconds else ""
            parts.append(f"{_usd(price.audio_per_hour)} per hour of audio{minimum}")
        if price.per_thousand_characters:
            parts.append(f"{_usd(price.per_thousand_characters)} per 1,000 characters")
        if not parts:
            parts.append("no price in the registry")
        prefix = f"from {price.effective_from.isoformat()}: " if price.effective_from else ""
        lines.append(prefix + "; ".join(parts))
    return lines


def meaning(config: Settings) -> str:
    """What AI_PROVIDER does here, in a sentence."""
    choice = config.ai_provider
    capped = config.ai_spend_cap_usd is not None
    apart = "Application tasks are routed separately."
    if choice == "mock":
        return f"The existing AI features answer with the offline rules. {apart}"
    if choice in AI_PROVIDER_PINS:
        label, model = registry.PROVIDERS[choice].label, getattr(config, f"{choice}_model")
        if not config.ai_key(choice):
            return f"{registry.PROVIDERS[choice].key_setting} is empty, so the offline rules answer. {apart}"
        if choice not in registry.candidate_data_providers(config):
            return f"{label} isn't approved for candidate data, so the offline rules answer. {apart}"
        within = " within AI_SPEND_CAP_USD" if capped else ""
        return f"Every existing AI feature goes to {label}'s {model}{within}. {apart}"
    if choice == "auto":
        if not capped:
            return f"auto needs AI_SPEND_CAP_USD, so the offline rules answer. {apart}"
        if not any(registry.configured(config, name) for name in registry.PROVIDERS):
            return f"auto has no provider with a key, so the offline rules answer. {apart}"
        return "The router chooses a model for every request, within AI_SPEND_CAP_USD."
    return f"Not a value AI_PROVIDER knows, so the offline rules answer. {apart}"


@dataclass
class _View:
    """What the ledger says now. With the ledger missing (before migration 031) it's empty and ready is False."""

    now: datetime
    ready: bool = True
    quality: dict[tuple[str, str], policy.Measured] = field(default_factory=dict)
    used: dict[str, tuple[int, int]] = field(default_factory=dict)  # scope -> (held, spent) this month

    def remaining(self, scopes: tuple[str, ...], config: Settings) -> dict[str, int]:
        caps = ledger.limits(config)
        return {scope: max(caps[scope] - sum(self.used.get(scope, (0, 0))), 0) for scope in scopes if scope in caps}


async def _view(session: AsyncSession, config: Settings) -> _View:
    view = _View(now=utcnow())
    start, _ = month_bounds(view.now)
    try:
        view.quality = await ledger.measurements(session, live_only=config.hosted_production)
        rows = await session.execute(
            select(AIBudgetPeriod.scope_key, AIBudgetPeriod.reserved_micros, AIBudgetPeriod.spent_micros).where(
                AIBudgetPeriod.period_start == start
            )
        )
        view.used = {scope: (held, spent) for scope, held, spent in rows}
    except SQLAlchemyError:
        await session.rollback()  # the tables aren't there: read nothing more in a failed transaction
        view.ready = False
    return view


def _budgets(
    config: Settings, view: _View, scopes: tuple[str, ...] = (ledger.PLATFORM, ledger.TOTAL)
) -> list[BudgetRead]:
    caps = ledger.limits(config)
    rows = []
    for scope in scopes:
        label, setting = BUDGETS[scope]
        if scope not in caps:
            rows.append(BudgetRead(scope=scope, label=label, setting=setting, configured=False))
            continue
        held, spent = view.used.get(scope, (0, 0))
        rows.append(
            BudgetRead(
                scope=scope,
                label=label,
                setting=setting,
                configured=True,
                limit=amount(caps[scope]),
                held=amount(held),
                spent=amount(spent),
                remaining=amount(max(caps[scope] - held - spent, 0)),
            )
        )
    return rows


def _estimate(candidate: policy.Candidate) -> RouteEstimate:
    return RouteEstimate(
        provider=candidate.entry.provider,
        model=candidate.entry.model,
        model_class=candidate.entry.tier,
        expected=amount(candidate.estimate.expected_micros),
        worst_case=amount(candidate.estimate.worst_micros),
        hold=amount(candidate.hold_micros),
        quality=candidate.quality,
        latency_ms=candidate.latency_ms,
    )


def _demand(body: SimulationRequest, profile: tasks.TaskProfile, cap: int | None = None) -> costs.Demand:
    if profile.kind == "text":
        asked = cap or min(body.max_output_tokens or profile.max_output_tokens or 1500, 8000)
        return costs.Demand("text", input_bytes=body.input_characters, max_output_tokens=asked)
    if profile.kind == "speech_to_text":
        size = int(body.audio_seconds * SIMULATED_AUDIO_BITS_PER_SECOND / 8)
        return costs.Demand(
            "speech_to_text", audio_bytes=size, content_type=body.audio_content_type, audio_seconds=body.audio_seconds
        )
    return costs.Demand("text_to_speech", characters=body.characters)


@dataclass
class _Existing:
    """How an existing AI feature's request would travel, as AI_PROVIDER has it (services/ai/client.py and
    RoutingService.complete)."""

    pin: tuple[str, str] | None = None
    blocked: tuple[str, str] | None = None  # why nothing would be sent, whatever qualifies
    cap: int | None = None  # the output bound to assume, when it isn't the task's own
    extra: list[registry.ModelEntry] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def _existing(service: RoutingService, kind: str) -> _Existing:
    config, found = service.config, _Existing(pin=service.pin())
    choice, capped = config.ai_provider, config.ai_spend_cap_usd is not None
    if choice != "auto" and found.pin is None:
        found.blocked = (NOT_CONFIGURED, f"AI_PROVIDER is {choice}: the offline rules answer and nothing is sent.")
        return found
    if found.pin is None:
        if not capped:
            found.blocked = (NOT_CONFIGURED, "AI_PROVIDER=auto needs a spend cap (AI_SPEND_CAP_USD).")
        return found
    if kind == "speech_to_text":
        if found.pin[0] != "groq":
            label = registry.PROVIDERS[found.pin[0]].label
            found.blocked = (NOT_CONFIGURED, f"AI_PROVIDER is {found.pin[0]}, and {label} has no speech to text here.")
            return found
        found.pin = ("groq", config.groq_transcription_model)
    entry = registry.find(config, *found.pin)
    legacy_text = found.pin[0] in ("groq", "gemini") and kind == "text"
    if not capped:
        found.notes.append("No spend cap is set, so the request is sent as it always was: nothing is held.")
        if entry is None:
            found.extra.append(service.unlisted(*found.pin))
            found.notes.append(f"{found.pin[1]} isn't in the registry, so there is no price to estimate it with.")
    elif entry is None or (legacy_text and entry.max_output_tokens is None):
        reason = (
            f"AI_SPEND_CAP_USD is set and {found.pin[1]} has no price and output limit in the registry, so it can't "
            "be budgeted. AI_REGISTRY_OVERRIDES can add them."
        )
        found.blocked = (NOT_CONFIGURED, reason)
    elif legacy_text:
        found.cap = entry.max_output_tokens
        found.notes.append(
            "The existing request to this provider carries no output cap, so the hold assumes all the model can write."
        )
    return found


def _decide(service: RoutingService, body: SimulationRequest, view: _View) -> SimulationRead:
    """The decision the service would make, by the same policy, without the ledger writes and without a request."""
    config = service.config
    if not tasks.known(body.feature):
        raise BadRequestError("That isn't an AI feature in the billing catalog.", code="unknown_feature")
    allowed = tasks.tasks_of(body.feature)
    task = body.task or allowed[0]
    if task not in allowed:
        raise BadRequestError(f"{body.feature} can't ask for {task.value}.", code="task_not_allowed")
    if body.as_plan is not None and body.as_plan not in catalog.PLANS:
        raise BadRequestError("That isn't a plan in the billing catalog.", code="unknown_plan")
    profile, payer = tasks.PROFILES[task], tasks.payer_of(body.feature)
    action = catalog.action_for(body.feature)
    evidence = tasks.is_evidence(body.feature)
    capped = config.ai_spend_cap_usd is not None
    scopes = ledger.scopes_for(payer, config)
    notes = [DRY_RUN]
    # The application tasks come through the router's contract. Everything else comes through the provider
    # interface, where AI_PROVIDER decides: the rules, one named model, or the router.
    contract = action.key.startswith("application.")
    existing = _Existing() if contract else _existing(service, profile.kind)
    blocked = existing.blocked
    notes += existing.notes
    if contract and scopes is None:
        blocked = (NOT_CONFIGURED, NO_PLATFORM_BUDGET)
    if not view.ready and blocked is None and (contract or capped):
        blocked = (NOT_CONFIGURED, NO_LEDGER)
    classes: frozenset[str] | None
    if evidence:
        classes = None
        notes.append("Applicant evidence: the plan plays no part in which model is chosen.")
    elif contract:
        classes = frozenset({registry.STANDARD})
    else:
        classes = catalog.model_classes(body.as_plan)
        if existing.pin is None:
            notes.append(f"Model classes the plan permits ({body.as_plan or 'no plan'}): {', '.join(sorted(classes))}.")
    request = policy.Request(
        feature=body.feature,
        task=task,
        payer=payer,
        demand=_demand(body, profile, existing.cap),
        candidate_data=body.candidate_data,
        model_classes=classes,
        pin=existing.pin,
    )
    state = service.state(view.quality, view.remaining(scopes or (), config), view.now)
    decision = policy.decide(request, state, [*registry.entries(config), *existing.extra])

    if payer is Payer.PLATFORM:
        payer_note = "Hirvello pays, out of AI_PLATFORM_BUDGET_USD. No plan is checked and nobody's credits are spent."
    else:
        also = " The request also counts against AI_SPEND_CAP_USD." if capped else ""
        payer_note = (
            f"The account that asks pays {action.credits} AI credit{'s' if action.credits != 1 else ''} from its "
            f"plan's monthly allowance, refunded if no model answers.{also}"
        )
    ranked = [_estimate(candidate) for candidate in decision.ranked]
    code, reason = decision.code, decision.reason
    chosen: RouteEstimate | None = None
    if contract and config.ai_fixtures_enabled:
        nothing = amount(0)
        chosen = RouteEstimate(
            provider=FIXTURE_NAME,
            model=FIXTURE_MODEL,
            model_class=registry.STANDARD,
            expected=nothing,
            worst_case=nothing,
            hold=nothing,
            latency_ms=0,
        )
        notes.append("AI_FIXTURE_PROVIDER is on: the local fixture provider answers and nothing is sent to a provider.")
    elif blocked is not None:
        code, reason = blocked
        if ranked:
            notes.append("The routes listed as fallbacks are what would qualify once that is put right.")
    elif ranked:
        chosen, ranked = ranked[0], ranked[1:]
    return SimulationRead(
        feature=body.feature,
        task=task.value,
        path="contract" if contract else "existing",
        payer=payer.value,
        payer_note=payer_note,
        chosen=chosen,
        fallbacks=ranked,
        excluded=[
            ExcludedRead(provider=item.provider, model=item.model, code=item.code, reason=item.reason)
            for item in decision.excluded
            if item.code != policy.UNSUPPORTED
        ],
        code=None if chosen is not None else code,
        reason="" if chosen is not None else reason,
        budgets=_budgets(config, view, scopes or ((ledger.PLATFORM,) if payer is Payer.PLATFORM else ())),
        notes=notes,
    )


async def simulate(session: AsyncSession, service: RoutingService, body: SimulationRequest) -> SimulationRead:
    """What the router would do with a request of this size, and why every other route was left out. Sends nothing
    and writes nothing."""
    return _decide(service, body, await _view(session, service.config))


def _models(config: Settings, provider: str, view: _View, entries: list[registry.ModelEntry]) -> list[ModelRead]:
    rows = []
    for entry in entries:
        if entry.provider != provider:
            continue
        plans = [code for code in catalog.PLANS if entry.tier in catalog.model_classes(code)]
        quality = []
        for task in sorted(entry.tasks, key=lambda item: item.value):
            measured = view.quality.get((entry.key, task.value))
            if measured is not None:
                floor = tasks.PROFILES[task].quality_floor
                quality.append(
                    QualityRead(
                        task=task.value,
                        score=measured.score,
                        source=measured.source,
                        latency_ms=measured.latency_ms,
                        floor=floor,
                        meets_floor=measured.score >= floor,
                    )
                )
        rows.append(
            ModelRead(
                model=entry.model,
                kind=entry.kind,
                tasks=sorted(task.value for task in entry.tasks),
                model_class=entry.tier,
                state="pinned_only" if entry.pin_only else "enabled" if entry.enabled else "disabled",
                reason=entry.disabled_reason,
                structured_output=entry.structured,
                context_tokens=entry.context_tokens,
                max_output_tokens=entry.max_output_tokens,
                latency_target_ms=entry.latency_target_ms,
                candidate_data=entry.candidate_data,
                data_note=entry.data_note,
                prices=price_lines(entry),
                source=entry.source,
                checked=entry.checked,
                allowed_plans=plans,
                quality=quality,
            )
        )
    return rows


async def status(session: AsyncSession, service: RoutingService) -> AIStatus:
    """Everything the admin page shows. Reads the settings, the registry and the ledger; sends nothing."""
    config = service.config
    view = await _view(session, config)
    start, _ = month_bounds(view.now)
    entries = registry.entries(config)
    approved = registry.candidate_data_providers(config)
    paused = service.health.blocked()

    usage: dict[str, tuple[int, int]] = {}
    rows = await session.execute(
        select(AIGeneration.provider, func.count(AIGeneration.id), func.coalesce(func.sum(AIGeneration.cost_micros), 0))
        .where(AIGeneration.created_at >= start)
        .group_by(AIGeneration.provider)
    )
    for name, count, cost in rows:
        usage[name] = (count, int(cost))
    recorded: dict[str, AIProviderStatus] = {}
    if view.ready:
        try:
            recorded = {row.provider: row for row in await session.scalars(select(AIProviderStatus))}
        except SQLAlchemyError:
            await session.rollback()
            view.ready = False

    providers = []
    for name, described in registry.PROVIDERS.items():
        missing = registry.missing_settings(config, name)
        usable = [entry for entry in entries if entry.provider == name and entry.enabled and not entry.pin_only]
        state: Any
        if missing:
            state, detail = "missing", f"Not set: {', '.join(missing)}."
        elif not usable and config.ai_provider != name:
            reasons = sorted({e.disabled_reason for e in entries if e.provider == name and e.disabled_reason})
            state, detail = "disabled", reasons[0] if reasons else "Every model of this provider is switched off."
        elif name not in approved:
            state = "disabled"
            detail = (
                "Its key is set, but it isn't approved for candidate data (AI_CANDIDATE_DATA_PROVIDERS), so nothing "
                "about an applicant or a candidate is sent to it."
            )
        else:
            state, detail = "configured", "Ready."
        row = recorded.get(name)
        count, cost = usage.get(name, (0, 0))
        providers.append(
            ProviderRead(
                provider=name,
                label=described.label,
                state=state,
                detail=detail,
                key_setting=described.key_setting,
                missing_settings=missing,
                capabilities=[CAPABILITY[kind] for kind in described.kinds],
                candidate_data_approved=name in approved,
                data_handling=described.data_handling,
                data_source=described.data_source,
                console_url=described.console,
                connection_test=described.connection_test,
                answers_from=source_of(service, name),
                paused=paused.get(name),
                requests_this_month=count,
                cost_this_month=amount(cost),
                last_ok_at=row.last_ok_at if row else None,
                last_error_at=row.last_error_at if row else None,
                last_error_code=row.last_error_code if row else None,
                last_error=row.last_error if row else None,
                consecutive_failures=row.consecutive_failures if row else 0,
                last_test_at=row.last_test_at if row else None,
                last_test_ok=row.last_test_ok if row else None,
                last_test_detail=row.last_test_detail if row else None,
                models=_models(config, name, view, entries),
            )
        )

    routes = []
    for feature in sorted(tasks.FEATURE_TASKS, key=lambda name: (not name.startswith("application."), name)):
        for task in tasks.FEATURE_TASKS[feature]:
            decided = _decide(service, SimulationRequest(feature=feature, task=task), view)
            routes.append(
                TaskRouteRead(
                    task=task.value,
                    feature=feature,
                    payer=decided.payer,
                    available=decided.chosen is not None,
                    chosen=f"{decided.chosen.provider}:{decided.chosen.model}" if decided.chosen else None,
                    reason=decided.reason,
                )
            )

    return AIStatus(
        registry_version=registry.REGISTRY_VERSION,
        evaluation_version=evaluation.VERSION,
        production=config.hosted_production,
        ai_provider=config.ai_provider,
        ai_provider_meaning=meaning(config),
        fixture_provider=config.ai_fixtures_enabled,
        assumed_quality=config.ai_assumed_quality,
        ledger_ready=view.ready,
        period_start=start.date(),
        candidate_data_providers=sorted(approved),
        budgets=_budgets(config, view),
        providers=providers,
        tasks=routes,
        warnings=_warnings(config, view, entries),
    )


def _warnings(config: Settings, view: _View, entries: list[registry.ModelEntry]) -> list[str]:
    found = []
    if not view.ready:
        found.append(
            "The router's tables aren't in this database (migration 031): every request it would have to budget is "
            "refused. A deployment whose AI_PROVIDER names one provider, with no spend cap, works as before."
        )
    if config.ai_platform_budget_usd is None:
        found.append(
            "AI_PLATFORM_BUDGET_USD isn't set, so nothing Hirvello pays for is sent to a provider: applicants type "
            "their answers instead of recording them."
        )
    overridden = [
        f"{name.upper()}_BASE_URL" for name in registry.PROVIDERS if getattr(config, f"{name}_base_url", None)
    ]
    if config.hosted_production:
        ignored = list(overridden)
        if config.ai_fixture_provider:
            ignored.append("AI_FIXTURE_PROVIDER")
        if config.ai_test_assumed_quality is not None:
            ignored.append("AI_TEST_ASSUMED_QUALITY")
        if config.ai_test_provider_pause_seconds is not None:
            ignored.append("AI_TEST_PROVIDER_PAUSE_SECONDS")
        if ignored:
            found.append(f"Set here and ignored in production: {', '.join(ignored)}. Remove them.")
        if config.environment != "production":
            found.append("Railway says this is production but ENVIRONMENT isn't: set ENVIRONMENT=production.")
    else:
        if overridden:
            found.append(f"Requests go to a stand-in, not the real provider, for: {', '.join(overridden)}.")
        if config.ai_fixtures_enabled:
            found.append("The local fixture provider answers the application tasks: nothing is sent to a provider.")
        if config.ai_assumed_quality is not None:
            found.append(
                "AI_TEST_ASSUMED_QUALITY is in effect: a model with no measured quality is assumed good enough. "
                "Production ignores it."
            )
        if config.ai_provider_pause_seconds is not None:
            found.append(
                f"AI_TEST_PROVIDER_PAUSE_SECONDS is in effect: a failing provider is paused for "
                f"{config.ai_provider_pause_seconds:g} s, not for five minutes or one. Production ignores it."
            )
    if config.ai_assumed_quality is None:
        ready = {name for name in registry.PROVIDERS if registry.configured(config, name)}
        unmeasured = sum(
            1
            for entry in entries
            if entry.enabled and not entry.pin_only and entry.provider in ready
            for task in entry.tasks
            if (entry.key, task.value) not in view.quality
        )
        if unmeasured:
            found.append(
                f"{unmeasured} model and task pair{'s have' if unmeasured != 1 else ' has'} no measured quality, so "
                "the router won't choose them. Measure with: python -m app.db.ai_router evaluate --provider <name> "
                "--max-usd <cap>"
            )
    return found


async def check_connection(
    session: AsyncSession, service: RoutingService, provider: str, by: uuid.UUID | None = None
) -> ConnectionTestRead:
    """The optional manual connection test: one authenticated read that runs no model, with its result recorded for
    the status page. A provider with no key is never contacted."""
    if provider not in registry.PROVIDERS:
        raise NotFoundError("There is no such AI provider.")
    described, now = registry.PROVIDERS[provider], utcnow()
    if not service.config.ai_key(provider):
        return ConnectionTestRead(
            provider=provider,
            ok=False,
            detail=f"{described.key_setting} isn't set, so there is nothing to test.",
            source=source_of(service, provider),
            tested_at=now,
        )
    code, source = None, source_of(service, provider)
    try:
        await service.check(provider)
        ok, detail = True, connection_detail(provider, source, None)
    except base.ProviderError as error:
        service.health.failed(provider, error)
        ok, detail, code = False, connection_detail(provider, source, error), error.code or error.kind
    try:
        async with ledger.durable(session) as writer:
            await ledger.save_status(writer, provider, now, ok=ok, code=code, message=detail, test=True, by=by)
    except SQLAlchemyError:
        await session.rollback()
        detail += " (Not recorded: the router's tables aren't in this database.)"
    return ConnectionTestRead(provider=provider, ok=ok, detail=detail, source=source, tested_at=now)


def connection_detail(provider: str, source: AnsweredBy, error: base.ProviderError | None) -> str:
    """What a connection test says. When something other than the provider answered (a stand-in at an overridden
    address, a test's fixture), it says so first: that result is never reported as the provider's."""
    label = registry.PROVIDERS[provider].label
    if source != "live":
        what = "A test fixture" if source == "fixture" else "A stand-in"
        if error is None:
            return f"{what} answered, not {label}: it accepted the key it was given. Not a live result."
        # "openai returned HTTP 401 (invalid_api_key)" without the provider's name
        return f"{what} answered, not {label}: it{str(error)[len(provider) :]}. Not a live result."
    if error is None:
        return f"Connected: {label} accepted the key."
    said = label + str(error)[len(provider) :]  # "OpenAI returned HTTP 401 (invalid_api_key)"
    return f"{said}. {HINTS.get(error.kind, '')}".strip()


# ----- measuring quality -----------------------------------------------------------------------------------------


@dataclass
class Measurement:
    """One model on one task: how many of the evaluation's cases it got right, and what asking cost."""

    provider: str
    model: str
    task: str
    source: str  # live, stand-in or fixture: source_of()
    passed: int = 0
    total: int = 0
    score: float = 0.0
    latency_ms: int | None = None
    micros: int = 0
    failures: list[str] = field(default_factory=list)  # case names and error codes, never an answer
    stopped: str = ""  # why the run isn't a measurement

    @property
    def complete(self) -> bool:
        return not self.stopped and self.total > 0


def source_of(service: RoutingService, provider: str) -> AnsweredBy:
    """What answers for this provider: the provider itself (live), a stand-in when its address is overridden, or a
    fixture when the service was built on an injected transport, as the tests' is. Only live counts in production."""
    if service.transport is not None:
        return "fixture"
    overridden = service.config.ai_base_url(provider) != AI_BASE_URLS[provider].rstrip("/")
    return "stand-in" if overridden else "live"


def _work(task: Task, audio: bytes | None, content_type: str, limit: int | None) -> list[tuple[str, costs.Demand, Any]]:
    """Each request the evaluation makes: a name, its size and what to send."""
    profile = tasks.PROFILES[task]
    if profile.kind == "text":
        work: list[tuple[str, costs.Demand, Any]] = []
        for case in evaluation.TEXT_CASES[task][:limit]:
            try:
                strict: dict[str, Any] | None = schemas.strict(case.schema)
            except schemas.Unsupported:
                strict = None
            size = len(case.system.encode()) + len(case.prompt.encode())
            size += len(json.dumps(strict).encode()) if strict else 0
            demand = costs.Demand("text", input_bytes=size, max_output_tokens=profile.max_output_tokens)
            work.append((case.name, demand, (case, strict)))
        return work
    if profile.kind == "speech_to_text":
        demand = costs.Demand("speech_to_text", audio_bytes=len(audio or b""), content_type=content_type)
        return [("recording", demand, None)]
    return [
        (f"line-{number}", costs.Demand("text_to_speech", characters=len(line)), line)
        for number, line in enumerate(evaluation.SPEECH_LINES[:limit], start=1)
    ]


async def measure(
    service: RoutingService,
    entry: registry.ModelEntry,
    task: Task,
    *,
    budget_micros: int | None,
    audio: bytes | None = None,
    content_type: str = "audio/wav",
    reference: str | None = None,
    limit: int | None = None,
    shape_only: bool = False,
) -> Measurement:
    """Run the task's synthetic cases against one model, through its adapter, and mark the answers.

    budget_micros is what this run may still spend: before each request its worst case is compared with what's
    left, and the run stops rather than pass it. None means no cap, which the command line allows only against a
    stand-in. The cases are synthetic, so a provider can be measured before it's approved for candidate data. The
    spend isn't counted in the application's budgets: the cap given here is its only limit.

    shape_only (the live test) marks an answer by its shape alone: valid for the schema, a transcript, audio.
    That shows the request and the answer are what the adapter expects; it isn't a measurement of quality.
    """
    config, profile = service.config, tasks.PROFILES[task]
    result = Measurement(entry.provider, entry.model, task.value, source_of(service, entry.provider))
    missing = registry.missing_settings(config, entry.provider)
    voice = config.elevenlabs_voice_id or ""
    if task not in entry.tasks or entry.kind != profile.kind:
        result.stopped = f"{entry.key} doesn't do {task.value}."
    elif missing:
        result.stopped = f"Not set: {', '.join(missing)}."
    elif profile.kind == "speech_to_text" and (not audio or not (reference or shape_only)):
        result.stopped = "Speech to text is measured against a recording and its reference text (--audio, --reference)."
    elif profile.kind == "text_to_speech" and not VOICE.match(voice):
        result.stopped = "ELEVENLABS_VOICE_ID isn't a voice id."
    if result.stopped:
        return result

    adapter: Any = adapters.build(config, entry.provider, entry.kind, service.transport)
    timeout = profile.latency_budget_ms / 1000
    latencies: list[float] = []
    marks = 0.0
    errors: list[str] = []  # requests that failed at the provider: they say nothing about the model's answers
    for name, demand, payload in _work(task, audio, content_type, limit):
        today = utcnow().date()
        worst = costs.estimate(entry, demand, today).worst_micros
        if budget_micros is not None and result.micros + worst > budget_micros:
            left = max(budget_micros - result.micros, 0)
            result.stopped = (
                f"The next request could cost up to {costs.dollars(worst)} and the cap leaves {costs.dollars(left)}: "
                "nothing more was sent."
            )
            break
        started = time.monotonic()
        try:
            if profile.kind == "text":
                case, strict = payload
                request = adapters.text_request(
                    entry, case.system, case.prompt, demand.max_output_tokens, timeout, strict, case.schema.__name__
                )
                answer = await adapter.complete(request)
                result.micros += costs.spent(entry, answer.used, worst, today)
                try:
                    parsed = schemas.parse(answer.text, case.schema)
                    mark = 1.0 if shape_only or case.passes(parsed) else 0.0
                except ValueError:
                    mark = 0.0
                good = mark == 1.0
            elif profile.kind == "speech_to_text":
                heard = await adapter.transcribe(
                    model=entry.model, audio=audio, content_type=content_type, language="en", timeout=timeout
                )
                result.micros += costs.spent(entry, heard.used, worst, today)
                rate = 0.0 if shape_only else evaluation.word_error_rate(reference or "", heard.transcript.text)
                mark = max(0.0, 1.0 - rate)
                good = mark >= profile.quality_floor
            else:
                spoken = await adapter.speak(model=entry.model, text=payload, voice=voice, timeout=timeout)
                result.micros += costs.spent(entry, spoken.used, worst, today)
                good = len(spoken.audio) > 100
                mark = 1.0 if good else 0.0
        except base.ProviderError as error:
            if error.ambiguous:
                result.micros += worst
            elif error.used is not None or error.kind in UNUSABLE:
                result.micros += costs.spent(entry, error.used, worst, today)
            if error.kind in UNUSABLE:
                result.total += 1  # the model answered and the answer can't be used: that is its quality
                result.failures.append(f"{name}: {error}")
                continue
            errors.append(f"{name}: {error}")
            if error.kind in (base.AUTH, base.BILLING, base.NOT_FOUND, base.INVALID_REQUEST):
                break  # the next request would fail the same way
            continue
        latencies.append((time.monotonic() - started) * 1000)
        result.total += 1
        marks += mark
        if good:
            result.passed += 1
        else:
            result.failures.append(f"{name}: the answer isn't what the case supports")
    if errors and not result.stopped:
        plural = "s" if len(errors) != 1 else ""
        result.stopped = f"Not a measurement: {len(errors)} request{plural} failed at the provider ({errors[0]})."
    result.failures += errors
    result.score = round(marks / result.total, 4) if result.total else 0.0
    result.latency_ms = round(statistics.median(latencies)) if latencies else None
    return result


async def record(session: AsyncSession, measured: Measurement, by: uuid.UUID | None = None) -> None:
    """Keep a complete measurement, with what answered, so the policy can use it."""
    if not measured.complete:
        raise ValueError("A run that stopped early isn't a measurement.")
    async with ledger.durable(session) as writer:
        writer.add(
            AIModelEvaluation(
                id=uuid.uuid4(),
                provider=measured.provider,
                model=measured.model,
                task=measured.task,
                score=measured.score,
                passed=measured.passed,
                total=measured.total,
                latency_ms=measured.latency_ms,
                fixtures_version=evaluation.VERSION,
                source=measured.source,
                measured_by=by,
                measured_at=utcnow(),
            )
        )
