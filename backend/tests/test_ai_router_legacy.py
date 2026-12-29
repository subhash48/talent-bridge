"""The existing AI features after the model router: what AI_PROVIDER selects, that a deployment which changes nothing
sends exactly what it sent before, and that nothing a browser sends can choose a plan, a provider, a model or a price.

FIXTURES, NOT LIVE ANSWERS (tests/ai_router_support.py): the providers here are a wire that answers in each provider's
documented shape.
"""

import json
import logging
import re
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from pydantic import BaseModel, SecretStr
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.billing import credits, metering
from app.core.config import settings
from app.main import app
from app.models import AIBudgetPeriod, AICreditTransaction, AIGeneration, AIReservation, BillingAccount
from app.services.ai import client as ai_client
from app.services.ai import scope as ai_scope
from app.services.ai import structured
from app.services.ai.client import AIProviderError, get_ai_provider
from app.services.ai.fallback import MockProvider
from app.services.ai.gemini import GeminiProvider
from app.services.ai.groq import GroqProvider
from app.services.ai.router.provider import RoutedProvider
from app.services.ai.router.service import RoutingService, reset_service
from tests.ai_router_support import (
    KEYS,
    Wire,
    anthropic_reply,
    config,
    deepgram_reply,
    error_reply,
    groq_reply,
    openai_reply,
    whisper_reply,
)
from tests.conftest import ALEX_EMAIL, API, SOPHIA_EMAIL, application_id, user_by_email
from tests.test_ai_router_service import ADVANCED, ENCORD, HAIKU, LUNA

Sessions = async_sessionmaker[AsyncSession]
SOPHIA_APPLICATION = application_id("sophia-martinez")
SYSTEM, PROMPT = "Answer as one JSON object.", "What is the title?"
GOOD = '{"title": "from the model"}'
DRAFT = {"subject": "Next steps", "body": "Hi Sophia,\n\nThanks for your time.\n\nBest,\nAlex"}
PROVIDER_KEYS = ("groq", "gemini", "openai", "anthropic", "xai", "deepgram", "elevenlabs")


class Answer(BaseModel):
    title: str


def rules() -> Answer:
    return Answer(title="from the rules")


@pytest.fixture(autouse=True)
def fresh_router() -> Iterator[None]:
    """get_ai_provider() warns once per process and keeps one routing service: each test starts without either."""
    for reset in (ai_client._warn_once.cache_clear, reset_service):
        reset()
    ai_scope.bind(None)
    yield
    for reset in (ai_client._warn_once.cache_clear, reset_service):
        reset()
    ai_scope.bind(None)


def deploy(monkeypatch: pytest.MonkeyPatch, **values: Any) -> None:
    """The process's settings as a deployment would have them: no provider key but the ones named here."""
    wanted: dict[str, Any] = {f"{name}_api_key": None for name in PROVIDER_KEYS}
    wanted |= {"ai_candidate_data_providers": None, "ai_spend_cap_usd": None, "ai_fixture_provider": False}
    wanted |= values
    for name, value in wanted.items():
        if name.endswith("_api_key") and isinstance(value, str):
            value = SecretStr(value)
        monkeypatch.setattr(settings, name, value)


def routed(wire: Wire, *providers: str, **overrides: Any) -> RoutedProvider:
    overrides.setdefault("ai_disabled_models", ADVANCED)
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    return RoutedProvider(RoutingService(config(*providers, **overrides), transport=wire.transport, sleep=sleep))


def auto(wire: Wire, *providers: str, **overrides: Any) -> RoutedProvider:
    overrides.setdefault("ai_spend_cap_usd", "5")
    return routed(wire, *providers, ai_provider="auto", **overrides)


async def person(sessions: Sessions, email: str) -> Any:
    user = await user_by_email(sessions, email)
    assert user is not None
    return user.id


async def generations(sessions: Sessions) -> list[AIGeneration]:
    async with sessions() as session:
        return list(await session.scalars(select(AIGeneration).order_by(AIGeneration.created_at)))


async def ask(sessions: Sessions, provider: Any, feature: str = "copilot.interview") -> structured.Generated[Answer]:
    user = await person(sessions, SOPHIA_EMAIL)
    async with sessions() as session:
        return await structured.generate(
            provider, feature=feature, system=SYSTEM, prompt=PROMPT, schema=Answer, fallback=rules, user_id=user,
            session=session,
        )  # fmt: skip


# ----- what AI_PROVIDER selects ----------------------------------------------------------------------------------


def test_mock_is_still_the_offline_rules(monkeypatch: pytest.MonkeyPatch) -> None:
    deploy(monkeypatch, ai_provider="mock", groq_api_key=KEYS["groq_api_key"], ai_spend_cap_usd="5")
    assert isinstance(get_ai_provider(), MockProvider)  # a key and a cap change nothing while it says mock


@pytest.mark.parametrize(("name", "transcribes"), [("groq", True), ("gemini", False)])
def test_groq_and_gemini_need_only_their_key_as_before(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, name: str, transcribes: bool
) -> None:
    deploy(monkeypatch, ai_provider=name)
    with caplog.at_level(logging.WARNING):
        assert isinstance(get_ai_provider(), MockProvider)
    assert f"{name.upper()}_API_KEY is empty; using the mock provider" in caplog.text

    deploy(monkeypatch, ai_provider=name, **{f"{name}_api_key": KEYS[f"{name}_api_key"]})
    provider = get_ai_provider()
    assert isinstance(provider, RoutedProvider)
    assert (provider.name, provider.model) == (name, getattr(settings, f"{name}_model"))  # what /health reports
    assert provider.supports_structured and provider.can_transcribe is transcribes


@pytest.mark.parametrize("name", ["openai", "anthropic", "xai"])
def test_a_provider_new_to_the_deployment_must_be_approved_for_candidate_data_first(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, name: str
) -> None:
    deploy(monkeypatch, ai_provider=name, **{f"{name}_api_key": KEYS[f"{name}_api_key"]})
    with caplog.at_level(logging.WARNING):
        assert isinstance(get_ai_provider(), MockProvider)
    assert "isn't approved for candidate data (AI_CANDIDATE_DATA_PROVIDERS)" in caplog.text

    deploy(
        monkeypatch,
        ai_provider=name,
        ai_candidate_data_providers=[name],
        **{f"{name}_api_key": KEYS[f"{name}_api_key"]},
    )
    provider = get_ai_provider()
    assert isinstance(provider, RoutedProvider) and provider.name == name
    assert provider.model == getattr(settings, f"{name}_model") and not provider.can_transcribe


def test_an_approval_list_that_leaves_the_pinned_provider_out_means_the_rules(monkeypatch: pytest.MonkeyPatch) -> None:
    deploy(monkeypatch, ai_provider="groq", groq_api_key=KEYS["groq_api_key"], ai_candidate_data_providers=["deepgram"])
    assert isinstance(get_ai_provider(), MockProvider)


def test_auto_needs_a_spend_cap_and_a_key(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    deploy(monkeypatch, ai_provider="auto", openai_api_key=KEYS["openai_api_key"])
    with caplog.at_level(logging.WARNING):
        assert isinstance(get_ai_provider(), MockProvider)
        deploy(monkeypatch, ai_provider="auto", ai_spend_cap_usd="5")
        assert isinstance(get_ai_provider(), MockProvider)
    assert "AI_SPEND_CAP_USD is empty" in caplog.text and "no provider has a key" in caplog.text

    deploy(monkeypatch, ai_provider="auto", ai_spend_cap_usd="5", openai_api_key=KEYS["openai_api_key"])
    provider = get_ai_provider()
    assert isinstance(provider, RoutedProvider) and (provider.name, provider.model) == ("auto", "auto")


def test_an_unknown_value_is_the_rules_with_a_warning(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    deploy(monkeypatch, ai_provider="llama")
    with caplog.at_level(logging.WARNING):
        assert isinstance(get_ai_provider(), MockProvider)
    assert "Unknown AI_PROVIDER 'llama'" in caplog.text


async def test_health_names_the_pinned_provider_as_it_always_did(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (await client.get("/health")).json()["ai_provider"] == "mock"
    deploy(monkeypatch, ai_provider="groq", groq_api_key=KEYS["groq_api_key"])
    health = (await client.get("/health")).json()
    assert health["ai_provider"] == "groq" and KEYS["groq_api_key"] not in json.dumps(health)


# ----- a deployment that changes nothing sends what it always sent -----------------------------------------------


def same_request(now: httpx.Request, before: httpx.Request) -> None:
    assert (now.method, str(now.url), now.content) == (before.method, str(before.url), before.content)
    for header in ("authorization", "x-goog-api-key", "content-type"):
        assert now.headers.get(header) == before.headers.get(header)


async def test_groq_pinned_sends_byte_for_byte_what_the_groq_provider_sent(sessions: Sessions) -> None:
    reply = httpx.Response(200, json={"choices": [{"message": {"content": GOOD}}]})
    before, now = Wire().add("groq", reply), Wire().add("groq", reply)
    cfg = config("groq", ai_provider="groq", ai_candidate_data_providers=None)
    old = GroqProvider(api_key=KEYS["groq_api_key"], model=cfg.groq_model, transport=before.transport)
    new = RoutedProvider(RoutingService(cfg, transport=now.transport))

    assert await old.complete_json(SYSTEM, PROMPT) == await new.complete_json(SYSTEM, PROMPT) == GOOD
    same_request(now.requests[0], before.requests[0])
    assert now.body()["model"] == "llama-3.3-70b-versatile" and "max_completion_tokens" not in now.body()
    async with sessions() as session:  # no budget, no reservation: nothing of the router's is written
        assert (await session.scalars(select(AIReservation))).all() == []
        assert (await session.scalars(select(AIBudgetPeriod))).all() == []


async def test_gemini_pinned_sends_byte_for_byte_what_the_gemini_provider_sent() -> None:
    reply = httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": GOOD}]}}]})
    before, now = Wire().add("gemini", reply), Wire().add("gemini", reply)
    cfg = config("gemini", ai_provider="gemini", ai_candidate_data_providers=None)
    old = GeminiProvider(api_key=KEYS["gemini_api_key"], model=cfg.gemini_model, transport=before.transport)
    new = RoutedProvider(RoutingService(cfg, transport=now.transport))

    assert await old.complete_json(SYSTEM, PROMPT) == await new.complete_json(SYSTEM, PROMPT) == GOOD
    same_request(now.requests[0], before.requests[0])
    assert now.requests[0].url.path == "/v1beta/models/gemini-2.5-flash:generateContent"


async def test_the_assistants_voice_input_still_goes_to_groqs_whisper_as_it_did() -> None:
    reply = httpx.Response(200, json={"text": " Show me  the shortlist. "})
    before, now = Wire().add("groq", reply), Wire().add("groq", reply)
    cfg = config("groq", ai_provider="groq", ai_candidate_data_providers=None)
    old = GroqProvider(api_key=KEYS["groq_api_key"], model=cfg.groq_model, transport=before.transport)
    new = RoutedProvider(RoutingService(cfg, transport=now.transport))

    heard = [await p.transcribe(b"synthetic-audio", "audio/webm;codecs=opus", "Sophia Martinez") for p in (old, new)]
    assert heard == ["Show me the shortlist."] * 2

    def parts(request: httpx.Request) -> bytes:  # the multipart boundary is random; everything else must match
        boundary = re.search(r"boundary=(\S+)", request.headers["content-type"])
        assert boundary is not None
        return request.content.replace(boundary.group(1).encode(), b"BOUNDARY")

    assert parts(now.requests[0]) == parts(before.requests[0])
    assert str(now.requests[0].url) == "https://api.groq.com/openai/v1/audio/transcriptions"
    assert b'name="prompt"' in now.requests[0].content and b"Sophia Martinez" in now.requests[0].content


async def test_a_pinned_deployment_works_before_migration_031_is_applied(sessions: Sessions) -> None:
    async with sessions() as session:
        for table in ("ai_reservations", "ai_budget_periods", "ai_provider_status", "ai_model_evaluations"):
            await session.execute(text(f"drop table {table}"))
        await session.commit()
    wire = Wire().add("groq", groq_reply(GOOD))
    provider = routed(wire, "groq", ai_provider="groq", ai_candidate_data_providers=None)

    result = await ask(sessions, provider)

    assert (result.source, result.model, result.value) == (
        "ai",
        "llama-3.3-70b-versatile",
        Answer(title="from the model"),
    )
    (generation,) = await generations(sessions)
    assert (generation.provider, generation.model, generation.outcome, generation.credits) == (
        "groq",
        "llama-3.3-70b-versatile",
        "ok",
        3,
    )


async def test_a_refused_key_stops_a_pinned_provider_being_asked_again_and_the_rules_answer(sessions: Sessions) -> None:
    wire = Wire().add("groq", error_reply(401))
    provider = routed(wire, "groq", ai_provider="groq", ai_candidate_data_providers=None)
    for _ in range(2):
        result = await ask(sessions, provider)
        assert (result.source, result.value) == ("rules", Answer(title="from the rules"))
    assert len(wire.requests) == 1  # the feature tries twice and so does the second request: one knock in all
    with pytest.raises(AIProviderError, match="groq is paused"):
        await provider.complete_json(SYSTEM, PROMPT)


# ----- a provider new to the deployment, pinned --------------------------------------------------------------------


async def test_openai_pinned_goes_through_its_adapter_with_the_deployments_model(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    provider = routed(wire, "openai", ai_provider="openai", openai_model="gpt-6.1-terra", ai_disabled_models=[])

    result = await ask(sessions, provider)

    assert (result.source, result.model) == ("ai", "gpt-6.1-terra")  # the pin, whatever the registry would rank
    body = wire.body()
    assert (body["model"], body["store"], body["text"]) == ("gpt-6.1-terra", False, {"format": {"type": "json_object"}})
    assert body["input"] == [{"role": "system", "content": SYSTEM}, {"role": "user", "content": PROMPT}]
    (generation,) = await generations(sessions)
    assert (generation.provider, generation.model) == ("openai", "gpt-6.1-terra")
    assert (generation.input_tokens, generation.output_tokens) == (120, 40)


async def test_a_pin_never_overrides_the_data_policy(sessions: Sessions) -> None:
    wire = Wire().add("anthropic", anthropic_reply(GOOD))
    provider = routed(wire, "anthropic", ai_provider="anthropic", ai_candidate_data_providers=["groq"])
    with pytest.raises(AIProviderError, match="isn't approved for candidate data"):
        await provider.complete_json(SYSTEM, PROMPT)
    assert (await ask(sessions, provider)).source == "rules" and wire.requests == []


# ----- auto: the router chooses ------------------------------------------------------------------------------------


async def test_auto_routes_an_existing_feature_and_records_what_answered_and_what_it_cost(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD)).add("anthropic", anthropic_reply(GOOD))
    provider = auto(wire, "openai", "anthropic")

    result = await ask(sessions, provider)

    assert (result.source, result.model, result.value) == ("ai", "gpt-6-luna", Answer(title="from the model"))
    assert wire.providers() == ["openai"]
    answer_format = wire.body()["text"]["format"]  # held to the feature's own schema
    assert (answer_format["type"], answer_format["name"], answer_format["strict"]) == ("json_schema", "Answer", True)
    assert answer_format["schema"]["required"] == ["title"]

    (generation,) = await generations(sessions)
    assert (generation.feature, generation.provider, generation.model) == ("copilot.interview", "openai", "gpt-6-luna")
    assert (generation.outcome, generation.credits, generation.cost_micros) == (
        "ok",
        3,
        LUNA,
    )  # the candidate's credits
    assert (generation.input_tokens, generation.output_tokens) == (120, 40) and generation.account_id is not None
    async with sessions() as session:
        (row,) = (await session.scalars(select(AIReservation))).all()
        (budget,) = (await session.scalars(select(AIBudgetPeriod))).all()
    assert (row.feature, row.payer, row.status, row.actual_micros) == ("copilot.interview", "account", "settled", LUNA)
    assert row.idempotency_key.startswith("feature:") and PROMPT not in repr(row.routes)
    assert (budget.scope_key, budget.reserved_micros, budget.spent_micros) == (
        "total",
        0,
        LUNA,
    )  # the cap, not Hirvello's


async def test_auto_falls_back_to_the_next_route_and_then_to_the_rules_with_the_credits_refunded(
    sessions: Sessions,
) -> None:
    wire = Wire().add("openai", error_reply(500)).add("anthropic", anthropic_reply(GOOD))
    result = await ask(sessions, auto(wire, "openai", "anthropic"))
    assert (result.source, result.model) == ("ai", "claude-haiku-5-5")
    assert wire.providers() == ["openai", "openai", "anthropic"]

    down = Wire().add("openai", error_reply(500)).add("anthropic", error_reply(503))
    result = await ask(sessions, auto(down, "openai", "anthropic"))
    assert (result.source, result.value) == ("rules", Answer(title="from the rules"))
    rows = await generations(sessions)
    assert [(r.outcome, r.credits, r.cost_micros) for r in rows] == [("ok", 3, HAIKU), ("error", 0, 0)]
    async with sessions() as session:
        kinds = sorted((t.kind, t.credits) for t in await session.scalars(select(AICreditTransaction)))
    assert kinds == [("refund", 3), ("usage", -3), ("usage", -3)]


async def test_auto_charges_what_failed_attempts_cost_even_when_the_rules_answer(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply("not json at all"))
    result = await ask(sessions, auto(wire, "openai"))
    assert result.source == "rules"
    (generation,) = await generations(sessions)
    # The feature asked twice and each time the route answered twice: four answers were paid for, and none kept.
    assert (generation.outcome, generation.credits, generation.cost_micros) == ("error", 0, 4 * LUNA)
    assert len(wire.requests) == 4


async def test_auto_over_the_cap_answers_with_the_rules_and_sends_nothing(sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    result = await ask(sessions, auto(wire, "openai", ai_spend_cap_usd="0.000001"))
    assert (result.source, wire.requests) == ("rules", [])
    with pytest.raises(AIProviderError, match="needs a spend cap"):
        await routed(wire, "openai", ai_provider="auto", ai_spend_cap_usd=None).complete_json(SYSTEM, PROMPT)


async def test_auto_keeps_every_plan_on_the_standard_models(sessions: Sessions) -> None:
    """No plan is permitted the advanced class today (billing/catalog.py), so an existing feature never reaches one."""
    wire = Wire().add("openai", openai_reply(GOOD))
    provider = auto(wire, "openai", ai_disabled_models=["openai:gpt-6-luna"])  # only the advanced models are left
    result = await ask(sessions, provider)
    assert (result.source, wire.requests) == ("rules", [])
    async with sessions() as session:
        row = (await session.scalars(select(AIReservation))).first()
    assert row is not None and row.status == "refused"
    assert {r["code"] for r in row.routes if r["provider"] == "openai"} == {"disabled", "plan_not_permitted"}


async def test_auto_refuses_a_request_that_is_not_a_known_feature() -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    with pytest.raises(AIProviderError, match="isn't a known AI feature"):
        await auto(wire, "openai").complete_json(SYSTEM, PROMPT)  # nothing says what this is or who pays
    assert wire.requests == []


async def test_auto_transcribes_the_assistants_voice_input_on_the_cheapest_route(sessions: Sessions) -> None:
    wire = Wire().add("groq", whisper_reply()).add("deepgram", deepgram_reply())
    provider = auto(wire, "groq", "deepgram")
    assert provider.can_transcribe
    alex = await person(sessions, ALEX_EMAIL)
    async with sessions() as session:
        heard, model = await metering.run(
            session, user=alex, action="assistant.transcribe", provider=provider,
            call=lambda p: p.transcribe(b"synthetic-audio" * 100, "audio/webm", "Sophia Martinez"),
        )  # fmt: skip
    assert (heard, model) == ("Hello, I led a team.", "whisper-large-v3-turbo") and wire.providers() == ["groq"]
    (generation,) = await generations(sessions)
    assert (generation.feature, generation.provider, generation.model) == (
        "assistant.transcribe",
        "groq",
        "whisper-large-v3-turbo",
    )
    assert not auto(Wire(), "openai").can_transcribe  # no speech-to-text provider: the browser's own is used


# ----- nothing a browser sends chooses the plan, the provider, the model or the price -----------------------------


async def test_plan_provider_model_and_price_in_a_request_are_ignored(client: AsyncClient, sessions: Sessions) -> None:
    wire = Wire().add("openai", openai_reply(DRAFT)).add("anthropic", anthropic_reply(DRAFT))
    provider = auto(wire, "openai", "anthropic", ai_disabled_models=[])
    app.dependency_overrides[get_ai_provider] = lambda: provider
    spoofed = {
        "application_id": SOPHIA_APPLICATION,
        "purpose": "follow_up",
        "plan": "recruiter_pro",
        "plan_code": "recruiter_pro",
        "provider": "anthropic",
        "model": "claude-opus-5-6",
        "model_classes": ["advanced"],
        "payer": "platform",
        "price": 0,
        "cost_micros": 0,
        "max_output_tokens": 999_999,
        "candidate_data": False,
        "idempotency_key": "feature:forged",
    }
    headers = {"X-AI-Provider": "anthropic", "X-AI-Model": "claude-opus-5-6", "X-Plan": "recruiter_pro"}

    response = await client.post(f"{API}/ai/draft-message", json=spoofed, headers=headers)

    assert response.status_code == 200, response.text
    assert response.json()["model_name"] == "gpt-6-luna" and response.json()["subject"] == "Next steps"
    assert wire.providers() == ["openai"]  # the registry's cheapest standard model, not what the request named
    assert wire.body()["model"] == "gpt-6-luna" and wire.body()["max_output_tokens"] == 3000  # the task's own cap
    (generation,) = await generations(sessions)
    assert (generation.provider, generation.model, generation.credits) == ("openai", "gpt-6-luna", 1)
    async with sessions() as session:
        (row,) = (await session.scalars(select(AIReservation))).all()
        account = await session.scalar(select(BillingAccount).where(BillingAccount.company_id == ENCORD))
        assert account is not None and (await credits.balance(session, account.id, 0)).used == 1
    assert (row.payer, row.feature, row.actual_micros) == ("account", "recruiter.draft", LUNA)  # the workspace paid
    assert row.idempotency_key != "feature:forged"
    assert all(route["model"] != "claude-opus-5-6" for route in row.routes)
