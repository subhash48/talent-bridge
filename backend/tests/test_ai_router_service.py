"""The routing service end to end: what it sends where, what it holds and spends, and what it records.

FIXTURES, NOT LIVE ANSWERS. The providers here are tests/ai_router_support.py's wire, which answers in each
provider's documented shape. Nothing in this file shows that a real provider works: that is the live test's to say
(docs/ai-router.md), one provider at a time, with real credentials and a spend cap.
"""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from pydantic import BaseModel
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.billing import credits
from app.core.config import settings
from app.db.seed import seed_id
from app.models import (
    AIBudgetPeriod,
    AICreditPeriod,
    AICreditTransaction,
    AIGeneration,
    AIModelEvaluation,
    AIProviderStatus,
    AIReservation,
    BillingAccount,
)
from app.models.base import utcnow
from app.services.ai import structured
from app.services.ai.router import OfflineRouter, get_model_router, ledger, registry
from app.services.ai.router.adapters.base import AUTH, ProviderError
from app.services.ai.router.contract import (
    CANCELLED,
    DUPLICATE,
    IN_PROGRESS,
    INVALID_OUTPUT,
    NO_ROUTE,
    NOT_CONFIGURED,
    OVER_BUDGET,
    PROVIDER_FAILED,
    RouteContext,
    Routed,
    Task,
)
from app.services.ai.router.service import LEDGER_DOWN, NO_PLATFORM_BUDGET, RoutingService
from app.services.ai.untrusted import UNTRUSTED_RULE
from app.services.intake.extraction import Extracted
from tests.ai_router_support import (
    Wire,
    anthropic_reply,
    audio_reply,
    config,
    deepgram_reply,
    error_reply,
    openai_reply,
    whisper_reply,
)
from tests.conftest import ALEX_EMAIL, POSTGRES_URL, user_by_email
from tests.test_billing_usage import give

Sessions = async_sessionmaker[AsyncSession]
ENCORD = seed_id("company", "encord")
# The dearer models are left out unless a test is about them, so each test's fallback order is short.
ADVANCED = [entry.key for entry in registry.DEFAULT_ENTRIES if entry.tier == "advanced"]
MARKER = "ZEBRA-TRANSCRIPT-7"  # stands for an applicant's words: it must reach the provider and nothing else
PROMPT = f"<answer>I led a team of four. {MARKER}</answer>"
LUNA = 32  # micros: 120 tokens in at $0.10 a million and 40 out at $0.50 (the fixture's usage)
HAIKU = 26  # 110 in and 30 out at the same prices
GOOD = {"title": "Engineer", "employer": "Acme"}


class Details(BaseModel):
    title: str
    employer: str | None = None


class Clock:
    """The time the service is told it is: each call takes the next moment, and the last one repeats."""

    def __init__(self, *moments: datetime) -> None:
        self.moments = list(moments)

    def __call__(self) -> datetime:
        return self.moments.pop(0) if len(self.moments) > 1 else self.moments[0]


def build(wire: Wire, *providers: str, **overrides: Any) -> tuple[RoutingService, list[float]]:
    """A routing service on the wire, and the waits it made between retries (it never really sleeps)."""
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    now = overrides.pop("now", utcnow)
    overrides.setdefault("ai_disabled_models", ADVANCED)
    service = RoutingService(
        config(*providers, **overrides), transport=wire.transport, sleep=sleep, now=now, jitter=lambda: 0.5
    )
    return service, waits


def ctx(
    feature: str = "application.extraction",
    task: Task = Task.STRUCTURED_EXTRACTION,
    key: str | None = None,
    **more: Any,
) -> RouteContext:
    return RouteContext(task=task, feature=feature, idempotency_key=key or f"test:{uuid.uuid4()}", **more)


async def extract(
    service: RoutingService, sessions: Sessions, context: RouteContext | None = None, **more: Any
) -> Routed[Details]:
    async with sessions() as session:
        return await service.structured(
            session, context or ctx(), system="Read the answer.", prompt=PROMPT, schema=Details, **more
        )


async def reservations(sessions: Sessions) -> list[AIReservation]:
    async with sessions() as session:
        return list(await session.scalars(select(AIReservation).order_by(AIReservation.created_at)))


async def budgets(sessions: Sessions) -> dict[tuple[str, str], tuple[int, int]]:
    """(scope, month) -> (held, spent)."""
    async with sessions() as session:
        rows = await session.scalars(select(AIBudgetPeriod))
        return {(r.scope_key, r.period_start.strftime("%Y-%m")): (r.reserved_micros, r.spent_micros) for r in rows}


async def spent(sessions: Sessions, scope: str = "platform") -> tuple[int, int]:
    found = [value for (name, _), value in (await budgets(sessions)).items() if name == scope]
    assert len(found) == 1, found
    return found[0]


async def generations(sessions: Sessions) -> list[AIGeneration]:
    async with sessions() as session:
        return list(await session.scalars(select(AIGeneration).order_by(AIGeneration.created_at)))


async def status_of(sessions: Sessions, provider: str) -> AIProviderStatus | None:
    async with sessions() as session:
        return await session.scalar(select(AIProviderStatus).where(AIProviderStatus.provider == provider))


def stored(row: Any) -> str:
    return repr({name: getattr(row, name) for name in row.__table__.columns.keys()})  # noqa: SIM118


# ----- one request ---------------------------------------------------------------------------------------------


async def test_a_request_goes_to_the_cheapest_approved_route_and_only_its_metadata_is_kept(
    sessions: Sessions,
) -> None:
    wire = Wire().add("openai", openai_reply(GOOD)).add("anthropic", anthropic_reply(GOOD))
    service, _ = build(wire, "openai", "anthropic")
    context = ctx(key="draft-1:extract", company_id=ENCORD, subject="application_draft:1")

    routed = await extract(service, sessions, context)

    assert routed.ok and routed.source == "ai" and routed.value == Details(title="Engineer", employer="Acme")
    assert (routed.provider, routed.model, routed.unsupported) == ("openai", "gpt-6-luna", 0)
    assert wire.providers() == ["openai"]
    body = wire.body()
    assert body["model"] == "gpt-6-luna" and body["store"] is False
    assert body["max_output_tokens"] == 3000  # twice the 1,500 asked for: this model reasons inside its cap
    assert body["input"][0]["content"].endswith(UNTRUSTED_RULE) and MARKER in body["input"][1]["content"]
    assert body["text"]["format"]["type"] == "json_schema" and body["text"]["format"]["name"] == "Details"

    (row,) = await reservations(sessions)
    assert (row.idempotency_key, row.feature, row.task, row.payer) == (
        "draft-1:extract",
        "application.extraction",
        "structured_extraction",
        "platform",
    )
    assert (row.status, row.code, row.provider, row.model) == ("settled", None, "openai", "gpt-6-luna")
    assert (row.held_micros, row.actual_micros, row.attempts) == (0, LUNA, 1)
    assert (row.input_tokens, row.output_tokens, row.company_id, row.subject) == (
        120,
        40,
        ENCORD,
        "application_draft:1",
    )
    assert row.estimated_micros > LUNA  # what was held was the worst case, twice over
    assert row.routes == [
        {"provider": "openai", "model": "gpt-6-luna", "outcome": "answered", "code": None, "micros": LUNA,
         "attempts": 1, "unsupported": 0}
    ]  # fmt: skip
    assert await budgets(sessions) == {("platform", utcnow().strftime("%Y-%m")): (0, LUNA)}

    (generation,) = await generations(sessions)
    assert (generation.feature, generation.provider, generation.model) == (
        "application.extraction",
        "openai",
        "gpt-6-luna",
    )
    assert (generation.outcome, generation.credits, generation.cost_micros) == ("ok", 0, LUNA)
    assert generation.account_id is None  # Hirvello paid: nobody's credits, nobody's plan
    async with sessions() as session:
        assert (await session.scalars(select(AICreditTransaction))).all() == []
    for kept in (row, generation):
        assert MARKER not in stored(kept) and "Engineer" not in stored(kept)  # never the prompt or the answer


async def test_a_task_the_feature_may_not_ask_for_is_refused_before_anything_is_looked_up(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")
    refused = [
        ctx("application.extraction", Task.JOB_WRITING),  # not one of this feature's tasks
        ctx("made.up", Task.STRUCTURED_EXTRACTION),  # not in the catalog
        ctx("application.transcription", Task.TRANSCRIPTION),  # speech to text, asked for as text
        ctx(key="k" * 201),
    ]
    for context in refused:
        routed = await extract(service, sessions, context)
        assert (routed.source, routed.code, routed.value) == ("unavailable", NO_ROUTE, None), context
    assert wire.requests == [] and await reservations(sessions) == []


async def test_a_reply_wrapped_in_a_code_fence_or_with_invited_nulls_still_validates(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply('```json\n{"title": "Engineer", "employer": null}\n```'))
    service, _ = build(wire, "openai")
    assert (await extract(service, sessions)).value == Details(title="Engineer")


# ----- failures and fallback -----------------------------------------------------------------------------------


async def test_a_transient_failure_is_retried_once_after_a_short_wait_then_the_next_route_answers(
    sessions: Sessions,
) -> None:
    wire = Wire().add("openai", error_reply(503)).add("anthropic", anthropic_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")

    routed = await extract(service, sessions)

    assert (routed.provider, routed.model) == ("anthropic", "claude-haiku-5-5") and routed.ok
    assert wire.providers() == ["openai", "openai", "anthropic"] and waits == [0.5]
    (row,) = await reservations(sessions)
    assert [(r["provider"], r["outcome"], r["code"], r["micros"], r["attempts"]) for r in row.routes] == [
        ("openai", "failed", "api_error", 0, 2),  # a 5xx isn't billed
        ("anthropic", "answered", None, HAIKU, 1),
    ]
    assert (row.status, row.actual_micros, row.attempts) == ("settled", HAIKU, 3)
    assert await spent(sessions) == (0, HAIKU)
    failed = await status_of(sessions, "openai")
    assert failed is not None and failed.consecutive_failures == 2
    assert (failed.last_error_code, failed.last_error) == ("api_error", "openai returned HTTP 503 (api_error)")
    assert wire.body()["thinking"] == {"type": "disabled"} and wire.body()["max_tokens"] == 1500


async def test_a_refused_key_is_never_retried_and_the_provider_is_left_alone_for_a_while(sessions: Sessions) -> None:
    quoted = {"error": {"type": "authentication_error", "message": "bad key sk-proj-abcdefghijklmnopqrstuvwx"}}
    wire = Wire().add("openai", error_reply(401, quoted)).add("anthropic", anthropic_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")

    first = await extract(service, sessions)
    second = await extract(service, sessions)

    assert first.provider == second.provider == "anthropic"
    assert wire.providers() == ["openai", "anthropic", "anthropic"] and waits == []  # one knock, no retry
    assert service.health.blocked() == {"openai": "Its key was refused. Check the key, then run the connection test."}
    refused = await status_of(sessions, "openai")
    assert refused is not None and refused.last_error == "openai returned HTTP 401 (authentication_error)"
    assert "sk-proj" not in stored(refused) and "bad key" not in stored(refused)


async def test_a_spend_limit_on_the_providers_side_stops_the_route_without_a_retry(sessions: Sessions) -> None:
    limit = error_reply(
        429, {"error": {"type": "insufficient_quota", "code": "insufficient_quota"}}, **{"retry-after": "1"}
    )
    wire = Wire().add("openai", limit).add("anthropic", anthropic_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")
    assert (await extract(service, sessions)).provider == "anthropic"
    assert wire.providers() == ["openai", "anthropic"] and waits == []
    assert "openai" in service.health.blocked()


async def test_a_provider_that_refused_its_key_is_not_asked_for_its_other_models_in_the_same_request(
    sessions: Sessions,
) -> None:
    wire = Wire().add("groq", error_reply(401)).add("deepgram", deepgram_reply())
    service, _ = build(wire, "groq", "deepgram", ai_test_provider_pause_seconds=0)  # no pause: the request's own rule
    context = ctx("application.transcription", Task.TRANSCRIPTION, "draft-9:transcribe")
    async with sessions() as session:
        routed = await service.transcribe(  # a minute of sound: both of Groq's models cost less than Deepgram's
            session, context, audio=b"0" * 240_000, content_type="audio/webm", duration_ms=60_000
        )

    assert (routed.provider, routed.model) == ("deepgram", "nova-3")
    assert wire.providers() == ["groq", "deepgram"]  # Groq's other Whisper model would have met the same key
    (row,) = await reservations(sessions)
    assert [(route["model"], route["outcome"], route["code"]) for route in row.routes] == [
        ("whisper-large-v3-turbo", "failed", "api_error"),
        ("whisper-large-v3", "skipped", "provider_blocked"),
        ("nova-3", "answered", None),
    ]


async def test_the_test_pause_setting_lets_a_refused_provider_be_asked_again_at_once(sessions: Sessions) -> None:
    refused = error_reply(401, {"error": {"type": "authentication_error"}})
    wire = Wire().add("openai", refused, openai_reply(GOOD)).add("anthropic", anthropic_reply(GOOD))
    service, _ = build(wire, "openai", "anthropic", ai_test_provider_pause_seconds=0)

    first = await extract(service, sessions)
    second = await extract(service, sessions)

    assert (first.provider, second.provider) == ("anthropic", "openai")
    assert wire.providers() == ["openai", "anthropic", "openai"] and service.health.blocked() == {}


@pytest.mark.parametrize("production", [{"environment": "production"}, {"RAILWAY_ENVIRONMENT_NAME": "production"}])
def test_production_ignores_the_test_pause_setting(production: dict[str, str]) -> None:
    service, _ = build(Wire(), "openai", ai_test_provider_pause_seconds=0, **production)
    assert service.config.ai_provider_pause_seconds is None
    service.health.failed("openai", ProviderError("openai", AUTH, status=401))
    assert "openai" in service.health.blocked()  # five minutes, as always


async def test_one_attempt_gets_the_tasks_time_or_the_attempt_timeout_when_that_is_shorter(sessions: Sessions) -> None:
    given: list[float] = []

    def answer(request: httpx.Request) -> httpx.Response:
        given.append(request.extensions["timeout"]["read"])
        return openai_reply(GOOD)

    for overrides in ({}, {"ai_attempt_timeout_seconds": 3}, {"ai_attempt_timeout_seconds": 300}):
        service, _ = build(Wire().add("openai", answer), "openai", **overrides)
        assert (await extract(service, sessions)).ok
    assert given == [30, 3, 30]  # extraction's own limit is 30 seconds, and a longer setting doesn't stretch it


async def test_a_request_tries_its_first_choice_and_a_bounded_number_of_fallbacks(sessions: Sessions) -> None:
    wire = Wire()
    for provider in ("openai", "anthropic", "groq", "gemini"):
        wire.add(provider, error_reply(401, {"error": {"type": "authentication_error"}}))
    service, _ = build(wire, "openai", "anthropic", "groq", "gemini")

    routed = await extract(service, sessions)

    assert (routed.source, routed.code) == ("unavailable", PROVIDER_FAILED)
    assert len(wire.requests) == 3 and len(set(wire.providers())) >= 2  # three routes, though more qualified
    (row,) = await reservations(sessions)
    assert [route["outcome"] for route in row.routes] == ["failed"] * 3 and row.held_micros == 0

    wire = Wire().add("openai", error_reply(401)).add("anthropic", anthropic_reply(GOOD))
    service, _ = build(wire, "openai", "anthropic", ai_max_routes=1)
    assert (await extract(service, sessions)).code == PROVIDER_FAILED and wire.providers() == ["openai"]


async def test_a_rate_limit_waits_as_long_as_the_provider_asks_but_never_long(sessions: Sessions) -> None:
    slow_down = {"error": {"type": "rate_limit_error"}}
    wire = Wire().add("openai", error_reply(429, slow_down, **{"retry-after": "2"}), openai_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")
    assert (await extract(service, sessions)).provider == "openai"
    assert wire.providers() == ["openai", "openai"] and waits == [2.0]

    wire = (
        Wire()
        .add("openai", error_reply(429, slow_down, **{"retry-after": "60"}))
        .add("anthropic", anthropic_reply(GOOD))
    )
    service, waits = build(wire, "openai", "anthropic")
    assert (await extract(service, sessions)).provider == "anthropic"
    assert wire.providers() == ["openai", "anthropic"] and waits == []  # a minute is too long: the next route instead


async def test_a_timeout_is_counted_as_spent_and_the_same_route_is_not_asked_again(sessions: Sessions) -> None:
    wire = Wire().add("openai", httpx.ReadTimeout("no answer")).add("anthropic", anthropic_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")

    routed = await extract(service, sessions)

    assert routed.provider == "anthropic" and wire.providers() == ["openai", "anthropic"] and waits == []
    (row,) = await reservations(sessions)
    timed_out, answered = row.routes
    assert answered["outcome"] == "answered"
    assert (timed_out["outcome"], timed_out["attempts"]) == ("ambiguous", 1)
    assert timed_out["micros"] > 1000  # the worst case: the provider may have done the work and billed it
    assert row.actual_micros == timed_out["micros"] + HAIKU == (await spent(sessions))[1]
    assert (await spent(sessions))[0] == 0


async def test_when_every_route_times_out_the_request_is_unavailable_and_marked_ambiguous(sessions: Sessions) -> None:
    wire = Wire().add("openai", httpx.ReadTimeout("no answer"))
    service, _ = build(wire, "openai")

    routed = await extract(service, sessions)

    assert (routed.source, routed.code, routed.value) == ("unavailable", PROVIDER_FAILED, None)
    assert routed.reason == "OpenAI didn't answer."
    (row,) = await reservations(sessions)
    worst = row.estimated_micros // 2  # two attempts were held; one was made
    assert (row.status, row.code, row.actual_micros, row.held_micros) == ("ambiguous", PROVIDER_FAILED, worst, 0)
    assert await spent(sessions) == (0, worst)
    (generation,) = await generations(sessions)
    assert (generation.outcome, generation.cost_micros, generation.provider) == ("error", worst, "openai")


@pytest.mark.parametrize("answer", ["this is not json", {"wrong": "shape"}, ["a", "list"]])
async def test_an_answer_that_does_not_validate_is_billed_tried_once_more_and_then_the_next_route(
    sessions: Sessions, answer: Any
) -> None:
    wire = Wire().add("openai", openai_reply(answer)).add("anthropic", anthropic_reply(GOOD))
    service, waits = build(wire, "openai", "anthropic")

    routed = await extract(service, sessions)

    assert routed.provider == "anthropic" and wire.providers() == ["openai", "openai", "anthropic"] and waits == []
    (row,) = await reservations(sessions)
    assert [(r["outcome"], r["code"], r["micros"], r["attempts"]) for r in row.routes] == [
        ("failed", "invalid_output", 2 * LUNA, 2),  # both answers were paid for
        ("answered", None, HAIKU, 1),
    ]
    assert await spent(sessions) == (0, 2 * LUNA + HAIKU)


async def test_when_no_route_gives_a_valid_answer_nothing_is_made_up(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply({"wrong": "shape"}))
    service, _ = build(wire, "openai")
    routed = await extract(service, sessions)
    assert (routed.source, routed.code, routed.value) == ("unavailable", INVALID_OUTPUT, None)
    assert routed.reason == "The answer doesn't have the shape that was asked for."
    (generation,) = await generations(sessions)
    assert (generation.outcome, generation.attempts, generation.cost_micros) == ("rejected", 2, 2 * LUNA)


async def test_an_answer_cut_short_or_declined_is_billed_and_not_asked_for_again_on_that_route(
    sessions: Sessions,
) -> None:
    cut = openai_reply(GOOD).json() | {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}}
    wire = Wire().add("openai", httpx.Response(200, json=cut)).add("anthropic", anthropic_reply("", stop="refusal"))
    service, _ = build(wire, "openai", "anthropic")

    routed = await extract(service, sessions)

    assert (routed.code, routed.reason) == (INVALID_OUTPUT, "Anthropic Claude's answer couldn't be used.")
    assert wire.providers() == ["openai", "anthropic"]  # the same request would be cut short or declined again
    (row,) = await reservations(sessions)
    assert [(r["code"], r["micros"]) for r in row.routes] == [("max_output_tokens", LUNA), ("refused", HAIKU)]


async def test_the_callers_check_can_refuse_an_answer_and_what_it_refused_is_counted(sessions: Sessions) -> None:
    seen: list[Details] = []

    def check(value: Details) -> Details:
        seen.append(value)
        if len(seen) == 1:
            raise structured.Rejected("nothing in the answer supports the employer", unsupported=2)
        return value.model_copy(update={"employer": None})

    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")
    routed = await extract(service, sessions, check=check)

    assert routed.value == Details(title="Engineer") and routed.unsupported == 2 and len(wire.requests) == 2
    (generation,) = await generations(sessions)
    assert (generation.outcome, generation.attempts, generation.unsupported_claims) == ("ok", 2, 2)


async def test_an_evidence_request_may_fall_back_to_a_dearer_model_but_only_after_the_cheaper_ones(
    sessions: Sessions,
) -> None:
    wire = Wire().add("openai", error_reply(500), error_reply(500), openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_disabled_models=[])
    routed = await extract(service, sessions)
    assert routed.model == "gpt-6.1-terra"
    assert [wire.body(index)["model"] for index in range(3)] == ["gpt-6-luna", "gpt-6-luna", "gpt-6.1-terra"]


# ----- data policy ---------------------------------------------------------------------------------------------


async def test_candidate_data_never_reaches_an_unapproved_provider_not_even_as_a_fallback(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD)).add("anthropic", error_reply(503))
    service, _ = build(wire, "openai", "anthropic", ai_candidate_data_providers=["anthropic"])

    routed = await extract(service, sessions)

    assert (routed.source, routed.code) == ("unavailable", PROVIDER_FAILED)
    assert set(wire.providers()) == {"anthropic"}  # OpenAI has a key and a cheaper model, and was never asked
    synthetic = await extract(service, sessions, ctx(candidate_data=False))
    assert synthetic.provider == "openai"  # a payload with nobody's data in it may go anywhere that's configured


async def test_with_no_provider_approved_nothing_is_sent(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_candidate_data_providers=None)
    routed = await extract(service, sessions)
    assert (routed.code, wire.requests) == (NO_ROUTE, [])
    assert "isn't approved for candidate data" in routed.reason
    assert not service.available(Task.STRUCTURED_EXTRACTION)


async def test_a_model_that_is_switched_off_is_not_used(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_disabled_models=[*ADVANCED, "openai:gpt-6-luna"])
    routed = await extract(service, sessions)
    assert (routed.code, routed.reason, wire.requests) == (
        NOT_CONFIGURED,
        "No AI provider is set up for this task.",
        [],
    )
    (row,) = await reservations(sessions)
    assert row.status == "refused" and {r["code"] for r in row.routes} == {"disabled", "not_configured"}
    # xAI ships switched off (its request shape wasn't confirmed), so a key alone doesn't route anything to it.
    grok, _ = build(Wire(), "xai")
    assert (await extract(grok, sessions)).code == NOT_CONFIGURED and not grok.available(Task.STRUCTURED_EXTRACTION)


async def test_without_any_key_the_answer_is_unavailable_with_the_reason(sessions: Sessions) -> None:
    wire = Wire()
    service, _ = build(wire)
    routed = await extract(service, sessions)
    assert (routed.source, routed.code, routed.reason) == (
        "unavailable",
        NOT_CONFIGURED,
        "No AI provider is set up for this task.",
    )
    assert wire.requests == [] and not any(service.available(task) for task in Task)
    assert isinstance(get_model_router(), OfflineRouter)  # the process's router, with nothing configured


# ----- budgets -------------------------------------------------------------------------------------------------


async def test_hirvellos_budget_must_be_set_before_anything_it_pays_for_is_sent(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_platform_budget_usd=None)
    routed = await extract(service, sessions)
    assert (routed.source, routed.code, routed.reason) == ("unavailable", NOT_CONFIGURED, NO_PLATFORM_BUDGET)
    assert wire.requests == [] and await reservations(sessions) == [] and await budgets(sessions) == {}
    assert not service.available(Task.STRUCTURED_EXTRACTION)


async def test_a_budget_that_cannot_cover_the_worst_case_refuses_and_sends_nothing(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_platform_budget_usd="0.001")
    routed = await extract(service, sessions)
    assert (routed.code, routed.reason) == (OVER_BUDGET, "This month's AI budget doesn't cover this request.")
    assert wire.requests == []
    (row,) = await reservations(sessions)
    assert (row.status, row.code, row.actual_micros) == ("refused", OVER_BUDGET, 0)
    assert {"provider": "openai", "model": "gpt-6-luna", "outcome": "excluded", "code": "over_budget", "micros": 0,
            "attempts": 0, "unsupported": 0} in row.routes  # fmt: skip


async def test_what_was_spent_earlier_in_the_month_counts_against_the_budget(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_platform_budget_usd="1")
    assert (await extract(service, sessions)).ok
    async with sessions() as session:  # the month's budget is all but used
        await session.execute(update(AIBudgetPeriod).values(spent_micros=1_000_000 - 100))
        await session.commit()
    routed = await extract(service, sessions)
    assert routed.code == OVER_BUDGET and len(wire.requests) == 1
    assert await spent(sessions) == (0, 1_000_000 - 100)


async def test_the_overall_cap_is_held_too_and_a_hold_is_all_or_nothing(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_spend_cap_usd="2")
    assert (await extract(service, sessions)).ok
    month = utcnow().strftime("%Y-%m")
    assert await budgets(sessions) == {("platform", month): (0, LUNA), ("total", month): (0, LUNA)}

    limits = config(ai_platform_budget_usd="0.001", ai_spend_cap_usd="0.0005")  # 1,000 and 500 micros
    start, _ = credits.month_bounds(datetime(2027, 3, 14, tzinfo=UTC))
    async with sessions() as session:
        both = ("platform", "total")
        assert await ledger.hold(session, both, 400, limits, start, utcnow()) is None
        assert await ledger.hold(session, both, 400, limits, start, utcnow()) == "total"  # 800 is over the cap
        await session.commit()
    march = await budgets(sessions)
    assert march[("platform", "2027-03")] == (400, 0) == march[("total", "2027-03")]  # the second hold left no trace


async def test_a_request_that_runs_across_midnight_settles_in_the_month_it_reserved_in(sessions: Sessions) -> None:
    new_year = datetime(2027, 1, 1, 0, 0, 5, tzinfo=UTC)
    clock = Clock(new_year - timedelta(seconds=10), new_year)  # it starts in December and finishes in January
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", now=clock)
    assert (await extract(service, sessions)).ok
    assert await budgets(sessions) == {("platform", "2026-12"): (0, LUNA)}
    (row,) = await reservations(sessions)
    assert row.period_start.strftime("%Y-%m-%d") == "2026-12-01"

    assert (await extract(service, sessions)).ok  # a request made in January starts a new month
    assert await budgets(sessions) == {("platform", "2026-12"): (0, LUNA), ("platform", "2027-01"): (0, LUNA)}


# ----- idempotency, cancellation, recovery -----------------------------------------------------------------------


async def test_one_key_is_sent_to_a_provider_at_most_once(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")
    first = await extract(service, sessions, ctx(key="draft-9:extract"))
    again = await extract(service, sessions, ctx(key="draft-9:extract"))
    assert first.ok and (again.source, again.code, again.value) == ("unavailable", DUPLICATE, None)
    assert len(wire.requests) == 1 and len(await reservations(sessions)) == 1 and await spent(sessions) == (0, LUNA)

    async with sessions() as session:  # a request with this key is still running
        taken = await ledger.claim(
            session, key="draft-9:clarify", feature="application.clarification", task="clarification",
            payer="platform", user_id=None, company_id=None, subject=None, now=utcnow(), ttl_seconds=900,
        )  # fmt: skip
        await session.commit()
        assert taken[0] is not None
    running = await extract(service, sessions, ctx("application.clarification", Task.CLARIFICATION, "draft-9:clarify"))
    assert (running.code, len(wire.requests)) == (IN_PROGRESS, 1)


async def test_a_cancelled_request_counts_its_worst_case_and_leaves_nothing_held(sessions: Sessions) -> None:
    async def never(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(30)
        return openai_reply(GOOD)

    wire = Wire().add("openai", never)
    service, _ = build(wire, "openai")
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(extract(service, sessions, ctx(key="draft-3:extract")), 0.3)

    (row,) = await reservations(sessions)
    worst = row.estimated_micros // 2
    assert (row.status, row.code, row.reason) == ("ambiguous", CANCELLED, "The request was cancelled.")
    assert (row.actual_micros, row.held_micros) == (worst, 0) and row.routes[-1]["outcome"] == "cancelled"
    assert await spent(sessions) == (0, worst)  # it was in flight: the provider may still bill it
    again = await extract(service, sessions, ctx(key="draft-3:extract"))
    assert again.code == DUPLICATE  # a new attempt needs a new key


async def test_a_request_whose_process_died_is_closed_with_its_hold_counted_as_spent(sessions: Sessions) -> None:
    limits = config(ai_platform_budget_usd="1")
    now = utcnow()
    start, _ = credits.month_bounds(now)
    async with sessions() as session:
        reservation, _ = await ledger.claim(
            session, key="died", feature="application.extraction", task="structured_extraction", payer="platform",
            user_id=None, company_id=None, subject=None, now=now - timedelta(hours=1), ttl_seconds=900,
        )  # fmt: skip
        assert reservation is not None
        assert await ledger.hold(session, ("platform",), 500, limits, start, now) is None
        await ledger.amend(session, reservation, now, scopes=["platform"], held_micros=500)
        await session.commit()
        assert await ledger.sweep(session, now) == 1
        assert await ledger.sweep(session, now) == 0
    (row,) = await reservations(sessions)
    assert (row.status, row.code, row.held_micros, row.actual_micros) == ("ambiguous", "expired", 0, 500)
    assert await spent(sessions) == (0, 500)


async def test_without_the_ledger_nothing_is_sent(sessions: Sessions) -> None:
    """Deployed before migration 031: the router refuses, it never sends unbudgeted."""
    async with sessions() as session:
        await session.execute(text("drop table ai_reservations"))
        await session.commit()
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")
    routed = await extract(service, sessions)
    assert (routed.source, routed.code, routed.reason) == ("unavailable", NOT_CONFIGURED, LEDGER_DOWN)
    assert wire.requests == []


# ----- the fixture provider and production -----------------------------------------------------------------------


async def test_the_fixture_provider_answers_locally_and_says_it_is_a_fixture(sessions: Sessions) -> None:
    wire = Wire()
    service, _ = build(wire, ai_fixture_provider=True)
    async with sessions() as session:
        # A feature with no answer on file: the smallest value with the schema's shape.
        typed = await service.structured(
            session, ctx("application.clarification", Task.CLARIFICATION), system="s", prompt=PROMPT, schema=Details
        )

        # The answer on file for application.extraction quotes the fixture transcript. It doesn't fit a request
        # about anything else, so the caller's check turns it down and nothing is read: still a fixture's answer,
        # never an error and never something made up about what was typed.
        def about_the_fixture_transcript(value: Extracted) -> Extracted:
            if value.statements:
                raise structured.Rejected("not in this answer", unsupported=len(value.statements))
            return value

        other = await service.structured(
            session, ctx(), system="s", prompt=PROMPT, schema=Extracted, check=about_the_fixture_transcript
        )
        kept = await service.structured(session, ctx(), system="s", prompt=PROMPT, schema=Extracted)
    assert (other.source, other.value) == ("fixture", Extracted()) and len(kept.value.statements) == 1
    async with sessions() as session:
        heard = await service.transcribe(
            session, ctx("application.transcription", Task.TRANSCRIPTION), audio=b"synthetic", content_type="audio/webm"
        )
        said = await service.speak(session, ctx("application.speech", Task.SPEECH_OUTPUT), text="Which team?")
    for routed in (typed, heard, said):
        assert (routed.source, routed.provider, routed.model) == ("fixture", "fixture", "fixture-1")
    assert typed.value == Details(title="fixture") and "local fixture transcript" in heard.value.text
    assert said.value.content_type == "audio/wav"
    assert wire.requests == [] and await reservations(sessions) == [] and await generations(sessions) == []
    assert all(service.available(task) for task in Task)


@pytest.mark.parametrize("production", [{"environment": "production"}, {"RAILWAY_ENVIRONMENT_NAME": "production"}])
async def test_in_production_the_fixture_provider_and_the_test_settings_do_nothing(
    sessions: Sessions, production: dict[str, str]
) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai", ai_fixture_provider=True, openai_base_url="http://127.0.0.1:9/v1", **production)
    routed = await extract(service, sessions)
    # No fixture answer, and no route either: a model's quality has to have been measured against the live provider.
    assert (routed.source, routed.value, routed.code) == ("unavailable", None, NO_ROUTE)
    assert "hasn't been measured" in routed.reason and wire.requests == []

    async with sessions() as session:
        for source, score in (("stand-in", 0.99), ("fixture", 0.99)):
            session.add(
                AIModelEvaluation(provider="openai", model="gpt-6-luna", task="structured_extraction", score=score,
                                  passed=99, total=100, fixtures_version="1", source=source)
            )  # fmt: skip
        await session.commit()
    service, _ = build(wire, "openai", ai_fixture_provider=True, **production)
    assert (
        await extract(service, sessions)
    ).code == NO_ROUTE and wire.requests == []  # a stand-in's score says nothing

    async with sessions() as session:
        session.add(
            AIModelEvaluation(provider="openai", model="gpt-6-luna", task="structured_extraction", score=0.9,
                              passed=18, total=20, fixtures_version="1", source="live")
        )  # fmt: skip
        await session.commit()
    service, _ = build(wire, "openai", ai_fixture_provider=True, openai_base_url="http://127.0.0.1:9/v1", **production)
    routed = await extract(service, sessions)
    assert (routed.source, routed.provider) == ("ai", "openai")
    assert str(wire.requests[0].url) == "https://api.openai.com/v1/responses"  # the override was ignored


# ----- speech --------------------------------------------------------------------------------------------------


async def test_a_recording_goes_to_the_cheapest_transcriber_and_falls_back_to_the_next(sessions: Sessions) -> None:
    wire = Wire().add("groq", error_reply(500)).add("deepgram", deepgram_reply(duration=2.5))
    service, waits = build(wire, "groq", "deepgram", ai_disabled_models=[*ADVANCED, "groq:whisper-large-v3"])
    context = ctx("application.transcription", Task.TRANSCRIPTION, "draft-1:transcribe")
    async with sessions() as session:
        routed = await service.transcribe(
            session, context, audio=b"\x1aE\xdf\xa3" + b"0" * 24_000, content_type="audio/webm", duration_ms=2500
        )

    assert (routed.source, routed.provider, routed.model) == ("ai", "deepgram", "nova-3")
    assert routed.value is not None and routed.value.text == "Hello, I led a team."
    assert routed.value.segments[1].words[1].start_ms == 600
    assert wire.providers() == ["groq", "groq", "deepgram"] and waits == [0.5]
    assert wire.requests[-1].url.params["mip_opt_out"] == "true"
    (row,) = await reservations(sessions)
    assert (row.status, row.audio_seconds, row.actual_micros) == (
        "settled",
        2,
        180,
    )  # 2.5 s at $0.258 an hour, rounded up
    (generation,) = await generations(sessions)
    assert (generation.feature, generation.provider, generation.cost_micros) == (
        "application.transcription",
        "deepgram",
        180,
    )


async def test_groq_whisper_transcribes_when_it_is_the_cheapest(sessions: Sessions) -> None:
    wire = Wire().add("groq", whisper_reply(duration=2.5))
    service, _ = build(wire, "groq", "deepgram")
    async with sessions() as session:
        routed = await service.transcribe(
            session, ctx("application.transcription", Task.TRANSCRIPTION), audio=b"0" * 2000, content_type="audio/webm"
        )
    assert (routed.provider, routed.model) == ("groq", "whisper-large-v3-turbo")
    assert await spent(sessions) == (0, 112)  # billed for ten seconds at least, at $0.04 an hour, rounded up


async def test_a_recording_is_refused_when_it_is_empty_or_too_large(sessions: Sessions) -> None:
    wire = Wire().add("deepgram", deepgram_reply())
    service, _ = build(wire, "deepgram", ai_max_audio_bytes=1000)
    context = ctx("application.transcription", Task.TRANSCRIPTION)
    async with sessions() as session:
        empty = await service.transcribe(session, context, audio=b"", content_type="audio/webm")
        large = await service.transcribe(session, context, audio=b"0" * 1001, content_type="audio/webm")
    assert (empty.code, large.code, wire.requests) == (NO_ROUTE, NO_ROUTE, [])


async def test_a_question_is_read_aloud_and_billed_by_the_character(sessions: Sessions) -> None:
    wire = Wire().add("elevenlabs", audio_reply(b"ID3-synthetic"))
    service, _ = build(wire, "elevenlabs")
    context = ctx("application.speech", Task.SPEECH_OUTPUT)
    async with sessions() as session:
        routed = await service.speak(session, context, text="  Which team did you lead?  ")
    assert (routed.source, routed.provider, routed.model) == ("ai", "elevenlabs", "eleven_multilingual_v2")
    assert routed.value is not None and (routed.value.audio, routed.value.content_type, routed.value.characters) == (
        b"ID3-synthetic",
        "audio/mpeg",
        24,
    )
    assert wire.requests[0].url.path == "/v1/text-to-speech/voice_test_1"
    assert wire.body() == {"text": "Which team did you lead?", "model_id": "eleven_multilingual_v2"}
    assert await spent(sessions) == (0, 1920)  # 24 characters at $0.08 a thousand
    (row,) = await reservations(sessions)
    assert row.characters == 24


async def test_speech_is_refused_without_a_usable_voice_or_past_the_length_limit(sessions: Sessions) -> None:
    wire = Wire().add("elevenlabs", audio_reply())
    context = ctx("application.speech", Task.SPEECH_OUTPUT)
    service, _ = build(wire, "elevenlabs", ai_max_speech_characters=20)
    async with sessions() as session:
        long = await service.speak(session, context, text="Which team did you lead, and for how long?")
        path = await service.speak(session, context, text="Which team?", voice="../../v1/voices")
        nothing = await service.speak(session, context, text="   ")
    assert (long.code, path.code, nothing.code) == (NO_ROUTE, NOT_CONFIGURED, NO_ROUTE)
    unset, _ = build(wire, "elevenlabs", elevenlabs_voice_id=None)
    async with sessions() as session:
        assert (await unset.speak(session, context, text="Which team?")).code == NOT_CONFIGURED
    assert wire.requests == [] and not unset.available(Task.SPEECH_OUTPUT)


# ----- what an account pays for ----------------------------------------------------------------------------------


async def screen(service: RoutingService, sessions: Sessions, user: uuid.UUID) -> Routed[Details]:
    context = ctx("screening.suggestions", Task.EVIDENCE_MAPPING, user_id=user, company_id=ENCORD)
    return await extract(service, sessions, context)


async def credits_used(sessions: Sessions) -> int:
    async with sessions() as session:
        account = await session.scalar(select(BillingAccount).where(BillingAccount.company_id == ENCORD))
        return (await credits.balance(session, account.id if account else None, 0)).used


async def test_an_account_paid_request_spends_the_accounts_credits_and_gives_them_back_on_failure(
    sessions: Sessions,
) -> None:
    alex = await user_by_email(sessions, ALEX_EMAIL)
    assert alex is not None
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")

    assert (await screen(service, sessions, alex.id)).ok
    assert await credits_used(sessions) == 1
    assert await budgets(sessions) == {}  # the workspace's credits paid: Hirvello's own budget is untouched
    (generation,) = await generations(sessions)  # one row, written by billing's metering
    assert (generation.feature, generation.credits, generation.outcome) == ("screening.suggestions", 1, "ok")
    assert (generation.provider, generation.model, generation.cost_micros) == ("openai", "gpt-6-luna", LUNA)
    assert generation.account_id is not None and (generation.input_tokens, generation.output_tokens) == (120, 40)

    wire.add("openai", error_reply(500))
    failed = await screen(service, sessions, alex.id)
    assert failed.code == PROVIDER_FAILED and await credits_used(sessions) == 1  # the second credit came back
    async with sessions() as session:
        kinds = sorted((t.kind, t.credits) for t in await session.scalars(select(AICreditTransaction)))
    assert kinds == [("refund", 1), ("usage", -1), ("usage", -1)]


async def test_a_plan_decides_whether_an_account_may_ask_and_never_which_model_reads_the_evidence(
    sessions: Sessions, enforced: None
) -> None:
    alex = await user_by_email(sessions, ALEX_EMAIL)
    assert alex is not None
    wire = Wire().add("openai", openai_reply(GOOD)).add("anthropic", anthropic_reply(GOOD))
    service, _ = build(wire, "openai", "anthropic", ai_disabled_models=[])

    free = await screen(service, sessions, alex.id)
    assert (free.source, free.code) == ("unavailable", NO_ROUTE) and "isn't included in your plan" in free.reason
    assert wire.requests == []  # the plan is checked on the server before anything is sent

    chosen = []
    for plan in ("recruiter_plus", "recruiter_pro"):  # the plan changes in the middle of the month
        await give(sessions, plan, company=ENCORD)
        routed = await screen(service, sessions, alex.id)
        assert routed.ok
        chosen.append((routed.provider, routed.model))
    assert chosen == [("openai", "gpt-6-luna")] * 2  # the dearer plan bought capacity, not a different reading
    assert await credits_used(sessions) == 2  # and the month's usage carried over the change


async def test_an_account_out_of_credits_is_refused_before_anything_is_sent(sessions: Sessions, enforced: None) -> None:
    alex = await user_by_email(sessions, ALEX_EMAIL)
    assert alex is not None
    await give(sessions, "recruiter_plus", company=ENCORD)
    wire = Wire().add("openai", openai_reply(GOOD))
    service, _ = build(wire, "openai")
    assert (await screen(service, sessions, alex.id)).ok
    async with sessions() as session:  # the rest of the month's credits are used
        await session.execute(update(AICreditPeriod).values(used=AICreditPeriod.allocation))
        await session.commit()

    refused = await screen(service, sessions, alex.id)

    assert (refused.source, refused.code) == ("unavailable", OVER_BUDGET) and "AI credits" in refused.reason
    assert len(wire.requests) == 1
    row = (await reservations(sessions))[-1]
    assert (row.status, row.code, row.actual_micros) == ("refused", OVER_BUDGET, 0)


# ----- concurrency (Postgres) ------------------------------------------------------------------------------------

needs_postgres = pytest.mark.skipif(not POSTGRES_URL, reason="SQLite serializes writers; this needs Postgres")


@needs_postgres
async def test_concurrent_holds_never_take_more_than_the_budget(sessions: Sessions) -> None:
    limits = config(ai_platform_budget_usd="0.001")  # 1,000 micros: room for five holds of 200
    now = utcnow()
    start, _ = credits.month_bounds(now)

    async def hold() -> str | None:
        async with sessions() as session, ledger.durable(session) as writer:
            return await ledger.hold(writer, ("platform",), 200, limits, start, now)

    results = await asyncio.gather(*(hold() for _ in range(40)))
    assert results.count(None) == 5 and results.count("platform") == 35
    assert await spent(sessions) == (1000, 0)


@needs_postgres
async def test_concurrent_requests_stop_at_the_budget_and_nothing_stays_held(sessions: Sessions) -> None:
    release = asyncio.Event()

    async def held_open(request: httpx.Request) -> httpx.Response:
        await release.wait()  # every request is in flight, each with its own hold, before any is answered
        return openai_reply(GOOD)

    wire = Wire().add("openai", held_open)
    probe, _ = build(Wire().add("openai", openai_reply(GOOD)), "openai")
    assert (await extract(probe, sessions)).ok
    hold = (await reservations(sessions))[0].estimated_micros
    async with sessions() as session:  # start the month again, with room for exactly four holds
        await session.execute(update(AIBudgetPeriod).values(spent_micros=0))
        await session.commit()
    service, _ = build(wire, "openai", ai_platform_budget_usd=str(4 * hold / 1_000_000))

    async def release_soon() -> None:
        await asyncio.sleep(1.5)
        release.set()

    results, _ = await asyncio.gather(asyncio.gather(*(extract(service, sessions) for _ in range(12))), release_soon())
    answered = [routed for routed in results if routed.ok]
    assert len(answered) == 4 == len(wire.requests)
    assert {routed.code for routed in results if not routed.ok} == {OVER_BUDGET}
    assert await spent(sessions) == (0, 4 * LUNA)


@needs_postgres
async def test_concurrent_requests_with_one_key_send_one_request(sessions: Sessions) -> None:
    async def slow(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(0.5)
        return openai_reply(GOOD)

    wire = Wire().add("openai", slow)
    service, _ = build(wire, "openai")
    results = await asyncio.gather(*(extract(service, sessions, ctx(key="draft-5:extract")) for _ in range(10)))
    assert sum(routed.ok for routed in results) == 1 and len(wire.requests) == 1
    assert {routed.code for routed in results if not routed.ok} <= {IN_PROGRESS, DUPLICATE}
    assert len(await reservations(sessions)) == 1 and await spent(sessions) == (0, LUNA)


def test_the_settings_the_tests_run_with_send_nothing_anywhere() -> None:
    assert settings.ai_provider == "mock" and settings.environment == "test"
