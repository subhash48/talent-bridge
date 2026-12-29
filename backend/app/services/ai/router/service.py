"""The routing service: the one place a hosted AI request is decided, budgeted, sent, checked and recorded.

It serves two kinds of caller with the same machinery:

- the contract (contract.ModelRouter): transcribe(), structured() and speak(), for the tasks behind an application;
- the existing AI features, through provider.RoutedProvider: complete() and transcribe_text(). They name only a
  prompt; billing's metering wrapper has bound the rest (services/ai/scope.py).

One request, in order:

1. Classify. The feature must be in the billing catalog and the task one the feature may ask for (tasks.py). Who
   pays comes from the catalog. Nothing in the request can name a plan, a provider, a model or a price.
2. Decide (policy.decide): every registry entry is a candidate or excluded with a reason.
3. Take the idempotency key (ledger.claim). A key already taken answers in_progress or duplicate and sends nothing.
4. For each candidate, cheapest first: hold its worst case in every budget the request spends from, in one
   conditional UPDATE each (ledger.hold); send; settle the hold to what the provider reported.
   - A transient error (rate limit, 5xx, a connection that never opened) is retried on the same route after a
     bounded wait, AI_ROUTE_ATTEMPTS times in all. A refused key, a spend limit or an invalid request never is,
     and after a refused key or a spend limit none of that provider's other models is asked in this request.
   - A timeout or a gateway error is ambiguous: the provider may have billed. The worst case is counted as spent
     and the same route isn't tried again.
   - An answer that isn't valid for the schema, or that the caller's check refuses, is billed and retried once.
   - Then the next candidate, AI_MAX_ROUTES in all. Every candidate already passed the data policy, and gets its
     own hold, so a fallback never reaches an unapproved provider or spends past a budget.
5. Record: the reservation (status, sanitized reasons, the routes tried, tokens, cost) and ai_generations. Never
   the prompt, the recording or the answer.

Nothing is ever invented: when no route qualifies the answer is contract.unavailable(code, reason), and for the
existing features an AIProviderError, which their callers already turn into the rule-based answer.
"""

import asyncio
import json
import logging
import random
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import httpx
from pydantic import BaseModel
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import catalog, metering
from app.billing.credits import month_bounds
from app.core.config import AI_PROVIDER_PINS, Settings
from app.core.database import get_session_factory
from app.models import AIGeneration, Company
from app.models.base import utcnow
from app.services.ai import scope as ai_scope
from app.services.ai import usage as ai_usage
from app.services.ai.client import AIProviderError
from app.services.ai.router import adapters, costs, ledger, policy, redact, registry, tasks
from app.services.ai.router import schema as schemas
from app.services.ai.router.adapters import base
from app.services.ai.router.adapters.fixture import MODEL as FIXTURE_MODEL
from app.services.ai.router.adapters.fixture import NAME as FIXTURE_NAME
from app.services.ai.router.adapters.fixture import FixtureProvider
from app.services.ai.router.contract import (
    CANCELLED,
    DUPLICATE,
    IN_PROGRESS,
    INVALID_OUTPUT,
    NO_ROUTE,
    NOT_CONFIGURED,
    OVER_BUDGET,
    PROVIDER_FAILED,
    Payer,
    RouteContext,
    Routed,
    Speech,
    Task,
    Transcript,
    unavailable,
)
from app.services.ai.router.health import Health
from app.services.ai.untrusted import UNTRUSTED_RULE

logger = logging.getLogger(__name__)

MAX_OUTPUT_TOKENS = 8_000  # the most any structured request may ask for, whatever the caller says
QUALITY_CACHE_SECONDS = 30.0
VOICE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
LEDGER_DOWN = "The AI usage ledger isn't available (migration 031), so nothing is sent to a provider."
NO_PLATFORM_BUDGET = (
    "Hirvello's own AI budget isn't set (AI_PLATFORM_BUDGET_USD), so nothing is sent to a provider for this."
)
REASONS = {
    IN_PROGRESS: "A request with this key is already running.",
    DUPLICATE: "A request with this key has already finished. A new attempt needs a new key.",
}


class _Invalid(Exception):
    """A provider answered, and the answer isn't usable: not the schema's shape, or refused by the caller's check."""

    def __init__(self, reason: str, used: base.Used | None, unsupported: int = 0) -> None:
        super().__init__(reason)
        self.used, self.unsupported = used, unsupported


@dataclass
class _Outcome[Result]:
    """What one route did with the request."""

    value: Result | None = None
    micros: int = 0  # counted as spent on this route, the worst case where it isn't known
    attempts: int = 0
    ambiguous: bool = False
    code: str = PROVIDER_FAILED
    reason: str = ""
    detail: str | None = None  # the provider's error code or the kind of failure, for the record
    unsupported: int = 0
    used: base.Used | None = None
    last: bool = False  # don't try another route
    shut: bool = False  # the key was refused or the account can't pay: none of its models is asked again


@dataclass(frozen=True)
class _Label:
    """What billing's metering needs to know of a provider: that it's hosted, and what to call it."""

    name: str
    model: str


@dataclass
class _Job[Result]:
    """One request on its way through _run."""

    feature: str
    task: Task
    payer: Payer
    key: str
    request: policy.Request
    call: Callable[[policy.Candidate, float], Awaitable[tuple[Result, base.Used | None]]]
    user_id: uuid.UUID | None = None
    company_id: uuid.UUID | None = None
    subject: str | None = None
    # A contract call paid by an account: this service spends and refunds the account's credits itself. The
    # existing features are metered by their own callers.
    metered: bool = False
    # A contract call: ai_generations gets its row here (unless metering writes it).
    contract: bool = True
    # How long the whole request may take, when it's less than AI_ROUTER_DEADLINE_SECONDS.
    deadline_seconds: float | None = None
    session: AsyncSession | None = None
    routes: list[dict[str, Any]] = field(default_factory=list)


class RoutingService:
    def __init__(
        self,
        config: Settings,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        now: Callable[[], datetime] = utcnow,
        jitter: Callable[[], float] = random.random,
    ) -> None:
        self.config = config
        self.health = Health(pause_seconds=config.ai_provider_pause_seconds)
        self._transport = transport
        self._sleep, self._now, self._jitter = sleep, now, jitter
        self._quality: tuple[float, dict[tuple[str, str], policy.Measured]] | None = None
        redact.install(config)

    # ----- configuration ---------------------------------------------------------------------------------------

    def pin(self) -> tuple[str, str] | None:
        """The one provider and model AI_PROVIDER names for the existing features, or None (auto, mock)."""
        choice = self.config.ai_provider
        return (choice, getattr(self.config, f"{choice}_model")) if choice in AI_PROVIDER_PINS else None

    @property
    def transport(self) -> httpx.AsyncBaseTransport | None:
        """The transport every adapter of this service is built on (None: the network)."""
        return self._transport

    async def check(self, provider: str, timeout: float = 10.0) -> None:
        """The manual connection test: one authenticated read at the provider that runs no model. Raises
        ProviderError; a success lifts a pause."""
        await adapters.any_adapter(self.config, provider, self._transport).check(timeout)
        self.health.clear(provider)

    def _configured(self) -> frozenset[str]:
        return frozenset(name for name in registry.PROVIDERS if registry.configured(self.config, name))

    def available(self, task: Task) -> bool:
        """Whether the task has a route as this deployment is configured. Reads no database and no network, so it
        doesn't know what's left of a budget or whether a model's quality has been measured."""
        if self.config.ai_fixtures_enabled:
            return True
        # The contract's callers are the applicant-evidence features; who pays for the task follows from them.
        features = [feature for feature in sorted(tasks.EVIDENCE_FEATURES) if task in tasks.tasks_of(feature)]
        features = features or [feature for feature, allowed in tasks.FEATURE_TASKS.items() if task in allowed]
        return any(self._has_route(task, tasks.payer_of(feature)) for feature in features)

    def _has_route(self, task: Task, payer: Payer) -> bool:
        if payer is Payer.PLATFORM and self.config.ai_platform_budget_usd is None:
            return False  # Hirvello pays and has set no budget: nothing would be sent
        configured, approved = self._configured(), registry.candidate_data_providers(self.config)
        return any(
            task in entry.tasks
            and entry.enabled
            and not entry.pin_only
            and entry.provider in configured
            and entry.provider in approved
            and entry.candidate_data
            for entry in registry.entries(self.config)
        )

    # ----- the contract ----------------------------------------------------------------------------------------

    async def transcribe(
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        audio: bytes,
        content_type: str,
        duration_ms: int | None = None,
        language: str | None = None,
    ) -> Routed[Transcript]:
        refusal = self._classify(context, "speech_to_text")
        if refusal is not None:
            return refusal
        if not audio:
            return unavailable(NO_ROUTE, "There is no recording to transcribe.")
        if len(audio) > self.config.ai_max_audio_bytes:
            return unavailable(NO_ROUTE, "The recording is larger than this deployment accepts (AI_MAX_AUDIO_BYTES).")
        if self.config.ai_fixtures_enabled:
            return Routed(FixtureProvider(self.config).transcript(), "fixture", FIXTURE_NAME, FIXTURE_MODEL)

        async def call(candidate: policy.Candidate, timeout: float) -> tuple[Transcript, base.Used | None]:
            adapter = adapters.build(self.config, candidate.entry.provider, "speech_to_text", self._transport)
            result = await adapter.transcribe(  # type: ignore[attr-defined]
                model=candidate.entry.model, audio=audio, content_type=content_type, language=language, timeout=timeout
            )
            return result.transcript, result.used

        demand = costs.Demand(
            "speech_to_text",
            audio_bytes=len(audio),
            content_type=content_type,
            audio_seconds=None if duration_ms is None else duration_ms / 1000,
        )
        return await self._run(session, self._job(context, demand, call))

    async def structured[Model: BaseModel](
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        system: str,
        prompt: str,
        schema: type[Model],
        check: Callable[[Model], Model] | None = None,
        max_output_tokens: int = 1500,
    ) -> Routed[Model]:
        refusal = self._classify(context, "text")
        if refusal is not None:
            return refusal
        if self.config.ai_fixtures_enabled:
            # An answer on file fits the fixture's own transcript. For any other request (an answer someone typed,
            # say) the caller's checks reject it, and the smallest value with the schema's shape stands in: nothing
            # read, which is true of every input.
            for answer in (FixtureProvider(self.config).structured(context.feature, schema), schemas.minimal(schema)):
                try:
                    value = self._validated(json.dumps(answer), schema, check, None)
                except _Invalid:
                    continue
                return Routed(value, "fixture", FIXTURE_NAME, FIXTURE_MODEL)
            return unavailable(
                INVALID_OUTPUT,
                f"The fixture provider has no answer for this schema (fixtures/{context.feature}.json).",
            )
        cap = max(1, min(max_output_tokens, MAX_OUTPUT_TOKENS))
        system = system if UNTRUSTED_RULE in system else f"{system}\n- {UNTRUSTED_RULE}"
        try:
            strict: dict[str, Any] | None = schemas.strict(schema)
        except schemas.Unsupported:
            strict = None

        async def call(candidate: policy.Candidate, timeout: float) -> tuple[Model, base.Used | None]:
            result = await self._complete(candidate.entry, system, prompt, cap, timeout, strict, schema.__name__)
            return self._validated(result.text, schema, check, result.used), result.used

        size = len(system.encode()) + len(prompt.encode()) + (len(json.dumps(strict).encode()) if strict else 0)
        return await self._run(
            session, self._job(context, costs.Demand("text", input_bytes=size, max_output_tokens=cap), call)
        )

    async def speak(
        self, session: AsyncSession, context: RouteContext, *, text: str, voice: str | None = None
    ) -> Routed[Speech]:
        refusal = self._classify(context, "text_to_speech")
        if refusal is not None:
            return refusal
        text = text.strip()
        if not text:
            return unavailable(NO_ROUTE, "There is nothing to say.")
        if len(text) > self.config.ai_max_speech_characters:
            return unavailable(NO_ROUTE, "The text is longer than this deployment speaks (AI_MAX_SPEECH_CHARACTERS).")
        if self.config.ai_fixtures_enabled:
            return Routed(FixtureProvider(self.config).speech(text), "fixture", FIXTURE_NAME, FIXTURE_MODEL)
        chosen_voice = voice or self.config.elevenlabs_voice_id or ""
        if not VOICE.match(chosen_voice):
            return unavailable(NOT_CONFIGURED, "No voice is set up for speech (ELEVENLABS_VOICE_ID).")

        async def call(candidate: policy.Candidate, timeout: float) -> tuple[Speech, base.Used | None]:
            adapter = adapters.build(self.config, candidate.entry.provider, "text_to_speech", self._transport)
            result = await adapter.speak(model=candidate.entry.model, text=text, voice=chosen_voice, timeout=timeout)  # type: ignore[attr-defined]
            return Speech(audio=result.audio, content_type=result.content_type, characters=len(text)), result.used

        return await self._run(session, self._job(context, costs.Demand("text_to_speech", characters=len(text)), call))

    # ----- the existing features (RoutedProvider) --------------------------------------------------------------

    async def complete(self, system: str, prompt: str) -> str:
        """One system and user turn for an existing AI feature; the model's text, a JSON object. Raises
        AIProviderError when no route qualifies or every route failed: the caller answers with its rules."""
        current, pin = ai_scope.current(), self.pin()
        capped = bool(ledger.scopes_for(Payer.ACCOUNT, self.config))
        if pin is not None and not capped:
            return await self._pinned(pin, system, prompt, current)
        if pin is None and not capped:
            raise AIProviderError("AI_PROVIDER=auto needs a spend cap (AI_SPEND_CAP_USD)")
        feature = current.feature if current is not None else None
        task = tasks.default_task(feature) if feature is not None and tasks.known(feature) else None
        if feature is None or task is None or tasks.PROFILES[task].kind != "text":
            raise AIProviderError("the request isn't a known AI feature, so it can't be routed")
        profile = tasks.PROFILES[task]
        answer_schema = current.schema if current is not None else None
        try:
            strict = schemas.strict(answer_schema) if answer_schema is not None else None
        except schemas.Unsupported:
            strict = None
        legacy = self._legacy_provider(pin[0]) if pin is not None and pin[0] in ("groq", "gemini") else None

        async def call(candidate: policy.Candidate, timeout: float) -> tuple[str, base.Used | None]:
            if legacy is not None:  # the request this deployment has always sent, unchanged
                before = ai_usage.snapshot()
                text = await legacy.complete_json(system, prompt)
                reported = ai_usage.since(before)
                return text, None if reported is None else base.Used(
                    input_tokens=reported[0], output_tokens=reported[1]
                )
            name = answer_schema.__name__ if answer_schema is not None else "answer"
            result = await self._complete(
                candidate.entry, system, prompt, profile.max_output_tokens, timeout, strict, name
            )
            if not _is_json_object(result.text):
                raise _Invalid("The answer isn't a JSON object.", result.used)
            ai_usage.add(result.used.input_tokens, result.used.output_tokens)
            return result.text, result.used

        size = len(system.encode()) + len(prompt.encode()) + (len(json.dumps(strict).encode()) if strict else 0)
        cap = profile.max_output_tokens
        if legacy is not None and pin is not None:
            # No cap is sent on this path, so the bound is the most the model can write at all.
            entry = registry.find(self.config, *pin)
            if entry is None or entry.max_output_tokens is None:
                raise AIProviderError(
                    f"AI_SPEND_CAP_USD is set and {pin[1]} has no price and output limit in the registry"
                )
            cap = entry.max_output_tokens
        job = _Job(
            feature=feature,
            task=task,
            payer=tasks.payer_of(feature),
            key=f"feature:{uuid.uuid4()}",
            request=policy.Request(
                feature=feature,
                task=task,
                payer=tasks.payer_of(feature),
                demand=costs.Demand("text", input_bytes=size, max_output_tokens=cap),
                candidate_data=True,
                model_classes=None if tasks.is_evidence(feature) else self._model_classes(current),
                pin=pin,
            ),
            call=call,
            user_id=current.user_id if current is not None else None,
            contract=False,
            deadline_seconds=self._legacy_deadline(),
        )
        routed = await self._run(current.session if current is not None else None, job)
        return self._report(current, routed, job)

    @property
    def can_transcribe(self) -> bool:
        pin = self.pin()
        if pin is not None:
            return pin[0] == "groq"  # as before the router: the recruiter assistant's voice input is Groq's Whisper
        return self._has_route(Task.TRANSCRIPTION, Payer.ACCOUNT)

    async def transcribe_text(self, audio: bytes, content_type: str, vocabulary: str = "") -> str:
        """Speech to text for the recruiter assistant's voice input. The words only: it needs no timings."""
        current, pin = ai_scope.current(), self.pin()
        capped = bool(ledger.scopes_for(Payer.ACCOUNT, self.config))
        if pin is not None and pin[0] != "groq":
            raise AIProviderError(f"{pin[0]} has no speech transcription")
        if pin is not None and not capped:
            return await self._legacy_provider("groq").transcribe(audio, content_type, vocabulary)
        if pin is None and not capped:
            raise AIProviderError("AI_PROVIDER=auto needs a spend cap (AI_SPEND_CAP_USD)")
        feature = current.feature if current is not None and tasks.known(current.feature) else "assistant.transcribe"

        async def call(candidate: policy.Candidate, timeout: float) -> tuple[str, base.Used | None]:
            if pin is not None:  # Groq's Whisper as before; it doesn't report the duration, so the bound is spent
                return await self._legacy_provider("groq").transcribe(audio, content_type, vocabulary), None
            adapter = adapters.build(self.config, candidate.entry.provider, "speech_to_text", self._transport)
            result = await adapter.transcribe(  # type: ignore[attr-defined]
                model=candidate.entry.model, audio=audio, content_type=content_type, language="en", timeout=timeout
            )
            ai_usage.record_transcription()
            return result.transcript.text, result.used

        job = _Job(
            feature=feature,
            task=Task.TRANSCRIPTION,
            payer=tasks.payer_of(feature),
            key=f"feature:{uuid.uuid4()}",
            request=policy.Request(
                feature=feature,
                task=Task.TRANSCRIPTION,
                payer=tasks.payer_of(feature),
                demand=costs.Demand("speech_to_text", audio_bytes=len(audio), content_type=content_type),
                candidate_data=True,  # the vocabulary and the request can name candidates
                model_classes=self._model_classes(current),
                pin=("groq", self.config.groq_transcription_model) if pin is not None else None,
            ),
            call=call,
            user_id=current.user_id if current is not None else None,
            contract=False,
            deadline_seconds=self._legacy_deadline(),
        )
        routed = await self._run(current.session if current is not None else None, job)
        return self._report(current, routed, job)

    def _legacy_deadline(self) -> float:
        """The existing features give a model AI_TIMEOUT_SECONDS (structured.generate); a routed request of theirs,
        retries and fallbacks included, ends just inside that, so it's the router that closes the books."""
        return max(self.config.ai_timeout_seconds - 1.0, 1.0)

    def _report[Result](self, current: ai_scope.CallScope | None, routed: Routed[Result], job: _Job[Result]) -> Result:
        """Tell billing's metering what answered and what the request cost (failed routes included, across a
        feature's own retries), then hand back the answer or raise what the existing callers expect."""
        if current is not None:
            current.cost_micros = (current.cost_micros or 0) + sum(route.get("micros", 0) for route in job.routes)
            if routed.value is not None:
                current.provider, current.model = routed.provider, routed.model
        if routed.value is None:
            raise AIProviderError(redact.sanitize(routed.reason or routed.code or "no AI route"))
        return routed.value

    async def _pinned(self, pin: tuple[str, str], system: str, prompt: str, current: ai_scope.CallScope | None) -> str:
        """AI_PROVIDER names a provider and no spend cap is set: what the deployment did before the router. Groq and
        Gemini get exactly the request they always got; nothing is read from or written to the database."""
        provider, model = pin
        if provider not in registry.candidate_data_providers(self.config):
            raise AIProviderError(f"{provider} isn't approved for candidate data (AI_CANDIDATE_DATA_PROVIDERS)")
        blocked = self.health.blocked().get(provider)
        if blocked is not None:
            raise AIProviderError(f"{provider} is paused: {blocked}")
        try:
            if provider in ("groq", "gemini"):
                text = await self._legacy_provider(provider).complete_json(system, prompt)
            else:
                entry = registry.find(self.config, provider, model) or self.unlisted(provider, model)
                cap = tasks.PROFILES[Task.ASSISTANT].max_output_tokens
                result = await self._complete(
                    entry, system, prompt, cap, self.config.ai_timeout_seconds, None, "answer"
                )
                ai_usage.add(result.used.input_tokens, result.used.output_tokens)
                text = result.text
        except AIProviderError as error:
            self.health.failed(provider, _as_provider_error(provider, error))
            await self._note(current.session if current else None, provider, error)
            raise
        if self.health.succeeded(provider):
            await self._note(current.session if current else None, provider, None)
        return text

    # ----- the machinery ---------------------------------------------------------------------------------------

    def _classify(self, context: RouteContext, kind: str) -> Routed[Any] | None:
        """Refuse a request the catalog doesn't know, or whose task isn't one its feature may ask for."""
        if not tasks.known(context.feature) or context.task not in tasks.tasks_of(context.feature):
            logger.warning(
                "ai.router refused feature=%s task=%s: not a task of that feature", context.feature, context.task
            )
            return unavailable(NO_ROUTE, "This AI request isn't one the catalog allows.")
        if tasks.PROFILES[context.task].kind != kind:
            return unavailable(NO_ROUTE, "This task can't be asked for this way.")
        if not context.idempotency_key or len(context.idempotency_key) > 200:
            return unavailable(NO_ROUTE, "The request needs an idempotency key of at most 200 characters.")
        return None

    def _job[Result](
        self,
        context: RouteContext,
        demand: costs.Demand,
        call: Callable[[policy.Candidate, float], Awaitable[tuple[Result, base.Used | None]]],
    ) -> _Job[Result]:
        payer = tasks.payer_of(context.feature)
        return _Job(
            feature=context.feature,
            task=context.task,
            payer=payer,
            key=context.idempotency_key,
            request=policy.Request(
                feature=context.feature,
                task=context.task,
                payer=payer,
                demand=demand,
                candidate_data=context.candidate_data,
                # Every contract feature is applicant evidence today, so the plan plays no part in the model.
                model_classes=None if tasks.is_evidence(context.feature) else frozenset({registry.STANDARD}),
            ),
            call=call,
            user_id=context.user_id,
            company_id=context.company_id,
            subject=context.subject,
            metered=payer is Payer.ACCOUNT,
        )

    def _model_classes(self, current: ai_scope.CallScope | None) -> frozenset[str]:
        """The model classes the payer's plan permits, from the plan the server resolved. Never from the request."""
        return catalog.model_classes(current.plan_code if current is not None else None)

    def unlisted(self, provider: str, model: str) -> registry.ModelEntry:
        """A model AI_PROVIDER names that the registry doesn't have: usable when pinned, with no price."""
        return registry.ModelEntry(
            provider, model, "text", registry.TEXT_TASKS, registry.Price(), "the deployment's settings", pin_only=True
        )

    def _legacy_provider(self, provider: str) -> Any:
        from app.services.ai.gemini import GeminiProvider
        from app.services.ai.groq import GroqProvider

        build = {"groq": GroqProvider, "gemini": GeminiProvider}[provider]
        return build(
            api_key=self.config.ai_key(provider) or "",
            model=getattr(self.config, f"{provider}_model"),
            timeout=self.config.ai_timeout_seconds,
            transport=self._transport,
        )

    async def _complete(
        self,
        entry: registry.ModelEntry,
        system: str,
        prompt: str,
        cap: int,
        timeout: float,
        strict: dict[str, Any] | None,
        name: str,
    ) -> base.TextResult:
        adapter = adapters.build(self.config, entry.provider, "text", self._transport)
        request = adapters.text_request(entry, system, prompt, cap, timeout, strict, name)
        return await adapter.complete(request)  # type: ignore[attr-defined]

    def _validated[Model: BaseModel](
        self, text: str, model: type[Model], check: Callable[[Model], Model] | None, used: base.Used | None
    ) -> Model:
        from app.services.ai.structured import Rejected

        try:
            value = schemas.parse(text, model)
        except ValueError:  # not JSON, or not the schema's shape (pydantic's ValidationError is a ValueError)
            raise _Invalid("The answer doesn't have the shape that was asked for.", used) from None
        if check is not None:
            try:
                value = check(value)
            except Rejected as refused:
                raise _Invalid(
                    "The answer was refused by the feature's own check.", used, refused.unsupported
                ) from None
        return value

    @asynccontextmanager
    async def _writer(self, session: AsyncSession | None) -> AsyncIterator[AsyncSession]:
        """A session for one step of ledger work that commits at once (ledger.durable). SQLite has one writer and a
        feature may run several requests side by side on one session, so there the steps take turns."""
        if session is None:
            async with get_session_factory()() as own, ledger.durable(own) as writer:
                yield writer
        elif session.get_bind().dialect.name == "postgresql":
            async with ledger.durable(session) as writer:
                yield writer
        else:
            lock = session.info.setdefault("ai_ledger_lock", asyncio.Lock())
            async with lock, ledger.durable(session) as writer:
                yield writer

    async def _measurements(self, writer: AsyncSession) -> dict[tuple[str, str], policy.Measured]:
        if self._quality is not None and time.monotonic() - self._quality[0] < QUALITY_CACHE_SECONDS:
            return self._quality[1]
        found = await ledger.measurements(writer, live_only=self.config.hosted_production)
        self._quality = (time.monotonic(), found)
        return found

    def state(
        self, quality: dict[tuple[str, str], policy.Measured], remaining: dict[str, int], now: datetime
    ) -> policy.State:
        return policy.State(
            today=now.date(),
            configured=self._configured(),
            missing={name: registry.missing_settings(self.config, name) for name in registry.PROVIDERS},
            approved=registry.candidate_data_providers(self.config),
            quality=quality,
            assumed_quality=self.config.ai_assumed_quality,
            blocked=self.health.blocked(),
            remaining=remaining,
            attempts=self.config.ai_route_attempts,
        )

    async def _note(self, session: AsyncSession | None, provider: str, error: AIProviderError | None) -> None:
        """Write a provider's last answer or error for the admin page. Never fails the request."""
        if session is None:
            return
        try:
            async with self._writer(session) as writer:
                await ledger.save_status(
                    writer,
                    provider,
                    self._now(),
                    ok=error is None,
                    code=getattr(error, "code", None) or getattr(error, "kind", None),
                    message=str(error) if error is not None else None,
                )
        except SQLAlchemyError:
            logger.warning("ai.router could not record %s's status (migration 031?)", provider)

    async def _run[Result](self, session: AsyncSession | None, job: _Job[Result]) -> Routed[Result]:
        config, now = self.config, self._now()
        job.session = session
        scopes = ledger.scopes_for(job.payer, config)
        if scopes is None:
            logger.info("ai.router refused feature=%s: no platform budget is configured", job.feature)
            return unavailable(NOT_CONFIGURED, NO_PLATFORM_BUDGET)
        try:
            async with self._writer(session) as writer:
                quality = await self._measurements(writer)
                left = await ledger.remaining(writer, scopes, config, now)
                decision = policy.decide(job.request, self.state(quality, left, now), registry.entries(config))
                reservation, taken = await ledger.claim(
                    writer,
                    key=job.key,
                    feature=job.feature,
                    task=job.task.value,
                    payer=job.payer.value,
                    user_id=job.user_id,
                    company_id=job.company_id,
                    subject=job.subject,
                    now=now,
                    ttl_seconds=config.ai_reservation_ttl_seconds,
                )
                if reservation is not None and not decision.ranked:
                    await ledger.amend(
                        writer,
                        reservation,
                        now,
                        status=ledger.REFUSED,
                        code=decision.code,
                        reason=decision.reason,
                        routes=_excluded(decision),
                        settled_at=now,
                    )
        except SQLAlchemyError:
            logger.exception("ai.router ledger unavailable for feature=%s", job.feature)
            return unavailable(NOT_CONFIGURED, LEDGER_DOWN)
        if taken is not None or reservation is None:
            return unavailable(taken or DUPLICATE, REASONS[taken or DUPLICATE])
        if not decision.ranked:
            logger.info("ai.router no route feature=%s code=%s: %s", job.feature, decision.code, decision.reason)
            return unavailable(decision.code or NO_ROUTE, decision.reason)

        meter = None
        if job.metered:
            meter, refusal = await self._spend_credits(session, job, decision.ranked[0])
            if refusal is not None:
                await self._close(session, job, reservation, ledger.REFUSED, refusal[0], refusal[1], started=now)
                return unavailable(*refusal)

        period_start, _ = month_bounds(now)
        deadline = time.monotonic() + (job.deadline_seconds or config.ai_router_deadline_seconds)
        failure: tuple[str, str] = (PROVIDER_FAILED, "No AI provider answered.")
        answered: tuple[policy.Candidate, _Outcome[Result]] | None = None
        ambiguous = False
        holding: policy.Candidate | None = None
        tried = 0
        shut: set[str] = set()
        try:
            for candidate in decision.ranked:
                if tried >= config.ai_max_routes:
                    break  # the first choice and its fallbacks have all failed: no more are asked
                if time.monotonic() >= deadline:
                    failure = (PROVIDER_FAILED, "The request ran out of time before a provider answered.")
                    break
                if candidate.entry.provider in shut:
                    # It just refused its key or can't be paid: its other models would say the same.
                    job.routes.append(_route(candidate, "skipped", policy.BLOCKED, 0))
                    continue
                short = await self._hold(session, job, reservation, candidate, scopes, period_start)
                if short is not None:
                    failure = (OVER_BUDGET, "This month's AI budget doesn't cover this request.")
                    job.routes.append(_route(candidate, "skipped", policy.BUDGET, 0))
                    continue
                holding = candidate
                tried += 1
                outcome = await self._attempts(job, candidate, deadline)
                holding = None
                ambiguous = ambiguous or outcome.ambiguous
                label = "answered" if outcome.value is not None else "ambiguous" if outcome.ambiguous else "failed"
                job.routes.append(
                    _route(candidate, label, outcome.detail, outcome.micros, outcome.attempts, outcome.unsupported)
                )
                await self._settle(session, job, reservation, candidate, scopes, period_start, outcome)
                if outcome.value is not None:
                    answered = (candidate, outcome)
                    break
                failure = (outcome.code, outcome.reason)
                if outcome.shut:
                    shut.add(candidate.entry.provider)
                if outcome.last:
                    break
        except asyncio.CancelledError:
            # The caller went away (a timeout upstream, a closed connection). If a request was in flight the
            # provider may still bill it, so its worst case is counted; then the cancellation goes on its way.
            await asyncio.shield(self._abandon(session, job, reservation, holding, scopes, period_start, meter, now))
            raise

        spent = sum(route["micros"] for route in job.routes)
        if answered is not None:
            status, code, reason = ledger.SETTLED, None, ""
        else:
            status = ledger.AMBIGUOUS if ambiguous else ledger.SETTLED if spent else ledger.RELEASED
            code, reason = failure
        used = answered[1].used if answered is not None else None
        await self._close(
            session,
            job,
            reservation,
            status,
            code,
            reason,
            started=now,
            route=answered[0] if answered is not None else None,
            used=used,
            write_generation=job.contract and meter is None,
            unsupported=sum(route["unsupported"] for route in job.routes),
        )
        if meter is not None:
            await self._finish_credits(session, meter, job, answered)
        if answered is None:
            return unavailable(code or PROVIDER_FAILED, reason)
        candidate, outcome = answered
        return Routed(
            value=outcome.value,
            source="ai",
            provider=candidate.entry.provider,
            model=candidate.entry.model,
            unsupported=sum(route["unsupported"] for route in job.routes),
        )

    async def _attempts[Result](
        self, job: _Job[Result], candidate: policy.Candidate, deadline: float
    ) -> _Outcome[Result]:
        """Try one route: up to AI_ROUTE_ATTEMPTS times, waiting between tries only on a transient error."""
        entry, profile = candidate.entry, tasks.PROFILES[job.task]
        worst = candidate.estimate.worst_micros
        today = self._now().date()
        outcome: _Outcome[Result] = _Outcome()
        while outcome.attempts < self.config.ai_route_attempts:
            left = deadline - time.monotonic()
            if left <= 0:
                outcome.reason = outcome.reason or "The request ran out of time before a provider answered."
                outcome.last = True
                break
            outcome.attempts += 1
            limit = profile.latency_budget_ms / 1000
            if self.config.ai_attempt_timeout_seconds is not None:
                limit = min(limit, self.config.ai_attempt_timeout_seconds)
            try:
                value, used = await job.call(candidate, min(limit, left))
            except _Invalid as invalid:
                outcome.micros += costs.spent(entry, invalid.used, worst, today)
                outcome.unsupported += invalid.unsupported
                outcome.code, outcome.reason, outcome.detail = INVALID_OUTPUT, str(invalid), "invalid_output"
                continue
            except AIProviderError as raw:
                error = _as_provider_error(entry.provider, raw)
                self.health.failed(entry.provider, error)
                outcome.detail = error.code or error.kind
                outcome.shut = error.kind in (base.AUTH, base.BILLING)
                outcome.code, outcome.reason = (
                    PROVIDER_FAILED,
                    f"{registry.PROVIDERS[entry.provider].label} didn't answer.",
                )
                await self._note(job.session, entry.provider, error)
                logger.warning("ai.router %s failed feature=%s: %s", entry.key, job.feature, error)
                if error.ambiguous:
                    outcome.micros += worst
                    outcome.ambiguous = True
                    break
                if error.used is not None or error.kind in (base.TRUNCATED, base.REFUSED, base.MALFORMED):
                    # A 2xx answer that can't be used is billed like any other.
                    outcome.micros += costs.spent(entry, error.used, worst, today)
                    outcome.code = INVALID_OUTPUT
                    outcome.reason = f"{registry.PROVIDERS[entry.provider].label}'s answer couldn't be used."
                    if error.kind != base.MALFORMED:
                        break
                    continue
                if not error.retryable or outcome.attempts >= self.config.ai_route_attempts:
                    break
                wait = self._wait(error.retry_after, outcome.attempts)
                if wait is None or time.monotonic() + wait >= deadline:
                    break
                await self._sleep(wait)
                continue
            outcome.micros += costs.spent(entry, used, worst, today)
            outcome.value, outcome.used = value, used
            outcome.code, outcome.reason, outcome.detail = "", "", None
            if self.health.succeeded(entry.provider):
                await self._note(job.session, entry.provider, None)
            break
        return outcome

    def _wait(self, retry_after: float | None, attempt: int) -> float | None:
        """How long to wait before the next try: what the provider asked for, or half a second doubling each time
        with a little jitter. None when the provider asks for longer than AI_RETRY_MAX_WAIT_SECONDS."""
        limit = self.config.ai_retry_max_wait_seconds
        if retry_after is not None:
            return retry_after if retry_after <= limit else None
        return min(0.5 * 2 ** (attempt - 1) * (0.8 + 0.4 * self._jitter()), limit)

    async def _hold(
        self,
        session: AsyncSession | None,
        job: _Job[Any],
        reservation: uuid.UUID,
        candidate: policy.Candidate,
        scopes: tuple[str, ...],
        period_start: datetime,
    ) -> str | None:
        """Hold the candidate's worst case in every budget, and say so on the reservation. Returns the budget
        that was short, or None. A ledger that can't be written counts as short: nothing is sent unbudgeted."""
        now = self._now()
        try:
            async with self._writer(session) as writer:
                short = await ledger.hold(writer, scopes, candidate.hold_micros, self.config, period_start, now)
                if short is None:
                    await ledger.amend(
                        writer,
                        reservation,
                        now,
                        provider=candidate.entry.provider,
                        model=candidate.entry.model,
                        scopes=list(scopes),
                        held_micros=candidate.hold_micros if scopes else 0,
                        estimated_micros=candidate.hold_micros,
                    )
                return short
        except SQLAlchemyError:
            logger.exception("ai.router could not hold a budget for feature=%s", job.feature)
            return "ledger"

    async def _settle(
        self,
        session: AsyncSession | None,
        job: _Job[Any],
        reservation: uuid.UUID,
        candidate: policy.Candidate,
        scopes: tuple[str, ...],
        period_start: datetime,
        outcome: _Outcome[Any],
    ) -> None:
        now = self._now()
        try:
            async with self._writer(session) as writer:
                await ledger.settle(writer, scopes, candidate.hold_micros, outcome.micros, period_start, now)
                await ledger.amend(
                    writer,
                    reservation,
                    now,
                    held_micros=0,
                    actual_micros=sum(route["micros"] for route in job.routes),
                    attempts=sum(route["attempts"] for route in job.routes),
                    routes=job.routes,
                )
        except SQLAlchemyError:
            # The hold stays: the sweep will count it as spent. Never the other way round.
            logger.exception("ai.router could not settle feature=%s; its hold stays until the sweep", job.feature)

    async def _close(
        self,
        session: AsyncSession | None,
        job: _Job[Any],
        reservation: uuid.UUID,
        status: str,
        code: str | None,
        reason: str,
        *,
        started: datetime,
        route: policy.Candidate | None = None,
        used: base.Used | None = None,
        write_generation: bool = False,
        unsupported: int = 0,
    ) -> None:
        now = self._now()
        spent = sum(item["micros"] for item in job.routes)
        latency = max(int((now - started).total_seconds() * 1000), 0)
        values: dict[str, Any] = {
            "status": status,
            "code": code,
            "reason": reason,
            "settled_at": now,
            "latency_ms": latency,
            "routes": job.routes,
            "actual_micros": spent,
        }
        if used is not None:
            values |= {
                "input_tokens": used.input_tokens,
                "output_tokens": used.output_tokens,
                "audio_seconds": None if used.audio_seconds is None else round(used.audio_seconds),
                "characters": used.characters,
            }
        try:
            async with self._writer(session) as writer:
                await ledger.amend(writer, reservation, now, **values)
                if write_generation:
                    writer.add(
                        AIGeneration(
                            id=uuid.uuid4(),
                            user_id=job.user_id,
                            feature=job.feature,
                            provider=route.entry.provider
                            if route
                            else (job.routes[-1]["provider"] if job.routes else "none"),
                            model=route.entry.model if route else (job.routes[-1]["model"] if job.routes else "none"),
                            outcome="ok" if route is not None else "rejected" if code == INVALID_OUTPUT else "error",
                            attempts=sum(item["attempts"] for item in job.routes),
                            latency_ms=latency,
                            unsupported_claims=unsupported,
                            credits=0,
                            input_tokens=used.input_tokens if used else None,
                            output_tokens=used.output_tokens if used else None,
                            cost_micros=spent,
                            created_at=now,
                        )
                    )
        except SQLAlchemyError:
            logger.exception("ai.router could not record feature=%s", job.feature)

    async def _abandon(
        self,
        session: AsyncSession | None,
        job: _Job[Any],
        reservation: uuid.UUID,
        holding: policy.Candidate | None,
        scopes: tuple[str, ...],
        period_start: datetime,
        meter: metering.Meter | None,
        started: datetime,
    ) -> None:
        if holding is not None:
            job.routes.append(_route(holding, "cancelled", CANCELLED, holding.estimate.worst_micros, 1))
            outcome: _Outcome[Any] = _Outcome(micros=holding.estimate.worst_micros, ambiguous=True)
            await self._settle(session, job, reservation, holding, scopes, period_start, outcome)
        status = ledger.AMBIGUOUS if holding is not None else ledger.RELEASED
        await self._close(session, job, reservation, status, CANCELLED, "The request was cancelled.", started=started)
        if meter is not None:
            await self._finish_credits(session, meter, job, None)

    async def _spend_credits(
        self, session: AsyncSession | None, job: _Job[Any], first: policy.Candidate
    ) -> tuple[metering.Meter | None, tuple[str, str] | None]:
        """An account-paid contract request spends the account's AI credits, exactly as the existing features do
        (billing/metering.py). Returns the meter, or why the account can't have this now."""
        from app.billing import entitlements

        scope = None
        if job.user_id is None and job.company_id is not None and session is not None:
            company = await session.get(Company, job.company_id)
            scope = entitlements.scope_for_company(company) if company is not None else None
        if job.user_id is None and scope is None:
            return None, (NO_ROUTE, "An AI request an account pays for needs to say whose it is.")
        meter = await metering.start(
            session,
            user=job.user_id,
            action=job.feature,
            provider=_Label(first.entry.provider, first.entry.model),  # type: ignore[arg-type]
            scope=scope,
        )
        if meter.denied is None:
            return meter, None
        meter.outcome = "fallback"
        await metering.finish(session, meter)
        code = OVER_BUDGET if meter.denied == metering.CREDITS_EXHAUSTED else NO_ROUTE
        return None, (code, metering.REFUSAL[meter.denied][0])

    async def _finish_credits(
        self,
        session: AsyncSession | None,
        meter: metering.Meter,
        job: _Job[Any],
        answered: tuple[policy.Candidate, _Outcome[Any]] | None,
    ) -> None:
        meter.attempts = sum(route["attempts"] for route in job.routes)
        meter.unsupported_claims = sum(route["unsupported"] for route in job.routes)
        meter.cost_micros = sum(route["micros"] for route in job.routes)
        if answered is not None:
            candidate, outcome = answered
            meter.outcome, meter.provider, meter.model = "ok", candidate.entry.provider, candidate.entry.model
            if outcome.used is not None and outcome.used.input_tokens is not None:
                meter.usage = ai_usage.Usage(outcome.used.input_tokens, outcome.used.output_tokens or 0, reported=True)
        else:
            meter.outcome = "error"
        await metering.finish(session, meter)


def _is_json_object(text: str) -> bool:
    try:
        return isinstance(schemas.loads(text), dict)
    except ValueError:
        return False


def _route(
    candidate: policy.Candidate, outcome: str, code: str | None, micros: int, attempts: int = 0, unsupported: int = 0
) -> dict[str, Any]:
    """One route's line in ai_reservations.routes: names, counts and a code. Never content."""
    return {
        "provider": candidate.entry.provider,
        "model": candidate.entry.model,
        "outcome": outcome,
        "code": code,
        "micros": micros,
        "attempts": attempts,
        "unsupported": unsupported,
    }


def _excluded(decision: policy.Decision) -> list[dict[str, Any]]:
    return [
        {
            "provider": item.provider,
            "model": item.model,
            "outcome": "excluded",
            "code": item.code,
            "micros": 0,
            "attempts": 0,
            "unsupported": 0,
        }
        for item in decision.excluded
        if item.code not in (policy.UNSUPPORTED, policy.PIN_ONLY)
    ]


_HTTP_STATUS = re.compile(r"returned HTTP (\d{3})")


def _as_provider_error(provider: str, error: AIProviderError) -> base.ProviderError:
    """An error from the providers that predate the router (services/ai/llm.py), in the router's taxonomy."""
    if isinstance(error, base.ProviderError):
        return error
    found = _HTTP_STATUS.search(str(error))
    if found:
        return base.classify(provider, httpx.Response(int(found.group(1))))
    if isinstance(error.__cause__, httpx.ConnectError | httpx.ConnectTimeout):
        return base.ProviderError(provider, base.TRANSIENT, detail="could not be reached")
    if isinstance(error.__cause__, httpx.HTTPError):
        return base.ProviderError(provider, base.AMBIGUOUS, detail="did not answer")
    return base.ProviderError(provider, base.MALFORMED, detail="returned an unusable answer")


_service: RoutingService | None = None


def get_service() -> RoutingService:
    """The process's routing service, built on first use from the settings."""
    global _service
    if _service is None:
        from app.core.config import settings

        _service = RoutingService(settings)
    return _service


def reset_service() -> None:
    """Forget the process's service (tests that change the settings)."""
    global _service
    _service = None
