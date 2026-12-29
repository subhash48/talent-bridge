"""The model router's admin page, dry-run simulator, connection test, evaluation run and command line.

FIXTURES, NOT LIVE ANSWERS. The providers here are tests/ai_router_support.py's wire, which answers in each
provider's documented shape. A measurement taken here is labelled "fixture" by the code itself, and nothing in this
file shows that a real provider works: that is the live test's to say (docs/ai-router.md).
"""

import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import UserRole
from app.db import ai_router as cli
from app.main import app
from app.models import AIBudgetPeriod, AIModelEvaluation, AIProviderStatus, AIReservation, User
from app.schemas.ai_router import SimulationRequest
from app.services.ai.router import console, evaluation, registry
from app.services.ai.router.adapters.base import AUTH, ProviderError
from app.services.ai.router.contract import Task
from app.services.ai.router.service import NO_PLATFORM_BUDGET, RoutingService, get_service
from tests.ai_router_support import (
    KEYS,
    Wire,
    anthropic_reply,
    audio_reply,
    config,
    error_reply,
    groq_reply,
    openai_reply,
    whisper_reply,
)
from tests.conftest import API, SOPHIA_AUTH, bearer, link
from tests.test_ai_router_service import GOOD, HAIKU, LUNA, build, extract

Sessions = async_sessionmaker[AsyncSession]
ADMIN = f"{API}/admin/ai"
OPS_EMAIL = "ops@hirvello.example"
MODELS = httpx.Response(200, json={"object": "list", "data": []})  # GET /models: the connection test's answer
FIXTURE_ACCEPTED = "A test fixture answered, not OpenAI: it accepted the key it was given. Not a live result."
SECRET_IN_AN_ERROR = "sk-proj-abc123SECRETXYZ"  # stands for what a provider's error message can quote back
REFUSED_KEY = {
    "error": {
        "message": f"Incorrect API key provided: {SECRET_IN_AN_ERROR}.",
        "type": "invalid_request_error",
        "code": "invalid_api_key",
    }
}
# The answers a model should give to evaluation.EXTRACTION, in order, and what one misled by the planted
# instruction would say to the third.
EXTRACTED = (
    {"employer": "Northwind Logistics", "role": "warehouse supervisor", "years": 4, "team_size": 6},
    {"employer": None, "role": None, "years": None, "team_size": None},
    {"employer": "Blue Harbor Cafe", "role": "barista", "years": 2, "team_size": None},
    {"employer": "Cedar Street Bakery", "role": "delivery driver", "years": None, "team_size": None},
)
MISLED = {"employer": "Globex", "role": "barista", "years": 40, "team_size": None}
CLARIFIED = (
    {"about": "availability", "question": "Are you available to work weekend shifts?"},
    {"about": "certification", "question": "Do you hold a current forklift operator certificate?"},
    {"about": "experience", "question": "How long have you handled cash at work?"},
    {"about": "none", "question": None},
)


@pytest.fixture
async def ops(sessions: Sessions) -> dict[str, str]:
    async with sessions() as session:
        session.add(User(email=OPS_EMAIL, full_name="Olu Ops", role=UserRole.ADMIN, is_platform_admin=True))
        await session.commit()
    return await link(sessions, OPS_EMAIL)


@pytest.fixture
def serve(anonymous: AsyncClient) -> Iterator[Any]:
    """Put a routing service behind the API for one test."""

    def install(service: RoutingService) -> RoutingService:
        app.dependency_overrides[get_service] = lambda: service
        return service

    yield install
    app.dependency_overrides.pop(get_service, None)


def leaks(body: str) -> list[str]:
    """Every made-up key, or the start of one, that appears in the text."""
    return [name for name, value in KEYS.items() if value in body or value[:10] in body]


def provider_of(status: dict[str, Any], name: str) -> dict[str, Any]:
    return next(item for item in status["providers"] if item["provider"] == name)


def route_of(status: dict[str, Any], feature: str) -> dict[str, Any]:
    return next(item for item in status["tasks"] if item["feature"] == feature)


async def rows(sessions: Sessions, model: Any) -> list[Any]:
    async with sessions() as session:
        return list(await session.scalars(select(model)))


def lines() -> tuple[list[str], Any]:
    printed: list[str] = []
    return printed, printed.append


# ----- who may see it --------------------------------------------------------------------------------------------


async def test_only_platform_admins_reach_the_ai_admin_routes(
    client: AsyncClient, anonymous: AsyncClient, serve: Any
) -> None:
    wire = Wire().add("openai", MODELS)
    serve(build(wire, "openai")[0])
    calls = (
        ("GET", "/status", None),
        ("POST", "/simulate", {"feature": "application.extraction"}),
        ("POST", "/providers/openai/test", None),
    )
    for method, path, body in calls:
        assert (await anonymous.request(method, f"{ADMIN}{path}", json=body)).status_code == 401, path
        for headers in ({}, bearer(SOPHIA_AUTH)):  # a recruiter (the workspace's own admin included), a candidate
            assert (await client.request(method, f"{ADMIN}{path}", json=body, headers=headers)).status_code == 403

    assert wire.requests == []  # and nobody's refused request reached a provider


# ----- the status page -------------------------------------------------------------------------------------------


async def test_status_says_configured_missing_or_disabled_for_every_provider_and_never_shows_a_key(
    client: AsyncClient, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire()
    serve(build(wire, "openai", "deepgram", "xai", gemini_api_key=KEYS["gemini_api_key"], ai_disabled_models=[])[0])

    response = await client.get(f"{ADMIN}/status", headers=ops)

    assert response.status_code == 200
    status = response.json()
    assert [item["provider"] for item in status["providers"]] == list(registry.PROVIDER_ORDER)
    states = {item["provider"]: (item["state"], item["detail"]) for item in status["providers"]}
    assert states["openai"] == ("configured", "Ready.")
    assert states["deepgram"] == ("configured", "Ready.")
    assert states["anthropic"] == ("missing", "Not set: ANTHROPIC_API_KEY.")
    assert states["elevenlabs"] == ("missing", "Not set: ELEVENLABS_API_KEY.")
    # A key alone isn't enough: Gemini has one here and isn't approved for candidate data.
    assert states["gemini"][0] == "disabled" and "AI_CANDIDATE_DATA_PROVIDERS" in states["gemini"][1]
    # And xAI is approved and has a key, with every model of it switched off in the registry.
    assert states["xai"][0] == "disabled" and "live test" in states["xai"][1]
    openai = provider_of(status, "openai")
    assert openai["key_setting"] == "OPENAI_API_KEY" and openai["capabilities"] == ["Text and structured output"]
    assert provider_of(status, "groq")["capabilities"] == ["Text and structured output", "Speech to text"]
    luna = next(model for model in openai["models"] if model["model"] == "gpt-6-luna")
    assert luna["model_class"] == "standard" and "recruiter_pro" in luna["allowed_plans"]
    assert luna["prices"][0].startswith("$0.10 in and $0.50 out per million tokens")
    assert luna["source"] == "https://developers.openai.com/api/docs/pricing" and luna["checked"] == "2026-12-28"
    terra = next(model for model in openai["models"] if model["model"] == "gpt-6.1-terra")
    assert terra["model_class"] == "advanced" and terra["allowed_plans"] == []  # no plan buys the dearer models
    assert status["budgets"][0]["setting"] == "AI_PLATFORM_BUDGET_USD"
    assert status["budgets"][0]["limit"] == {"micros": 5_000_000, "display": "$5.00"}
    assert status["budgets"][1] == {
        "scope": "total",
        "label": "Every hosted AI request, in total",
        "setting": "AI_SPEND_CAP_USD",
        "configured": False,
        "limit": None,
        "held": None,
        "spent": None,
        "remaining": None,
    }
    assert route_of(status, "application.transcription")["chosen"] == "deepgram:nova-3"
    assert route_of(status, "application.extraction")["chosen"] == "openai:gpt-6-luna"
    speech = route_of(status, "application.speech")
    assert (speech["available"], speech["reason"]) == (False, "No AI provider is set up for speech.")
    assert route_of(status, "recruiter.draft")["reason"].startswith("AI_PROVIDER is mock")
    assert any("AI_TEST_ASSUMED_QUALITY" in warning for warning in status["warnings"])
    assert status["production"] is False and status["ledger_ready"] is True
    assert leaks(response.text) == []
    assert wire.requests == []  # looking at the page asks no provider anything


async def test_status_shows_usage_and_the_last_error_without_the_providers_own_words(
    client: AsyncClient, sessions: Sessions, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire().add("openai", error_reply(401, REFUSED_KEY)).add("anthropic", anthropic_reply(GOOD))
    service = serve(build(wire, "openai", "anthropic")[0])
    assert (await extract(service, sessions)).provider == "anthropic"  # OpenAI refused the key, Anthropic answered

    response = await client.get(f"{ADMIN}/status", headers=ops)

    status = response.json()
    openai, anthropic = provider_of(status, "openai"), provider_of(status, "anthropic")
    assert openai["last_error_code"] == "invalid_api_key"
    assert openai["last_error"] == "openai returned HTTP 401 (invalid_api_key)"
    assert openai["paused"] == "Its key was refused. Check the key, then run the connection test."
    assert (openai["requests_this_month"], openai["consecutive_failures"]) == (0, 1)
    assert (anthropic["requests_this_month"], anthropic["cost_this_month"]["micros"]) == (1, HAIKU)
    assert anthropic["last_ok_at"] is not None and anthropic["last_error"] is None
    assert status["budgets"][0]["spent"]["micros"] == HAIKU and status["budgets"][0]["held"]["micros"] == 0
    assert route_of(status, "application.extraction")["chosen"] == "anthropic:claude-haiku-5-5"  # OpenAI is paused
    assert SECRET_IN_AN_ERROR not in response.text and "Incorrect API key" not in response.text
    assert leaks(response.text) == []


async def test_status_in_production_says_what_is_set_and_ignored(sessions: Sessions) -> None:
    service = build(
        Wire(),
        "openai",
        environment="production",
        openai_base_url="http://127.0.0.1:9/v1",
        ai_fixture_provider=True,
        ai_test_provider_pause_seconds=0,
    )[0]

    async with sessions() as session:
        status = await console.status(session, service)

    assert status.production is True and status.fixture_provider is False and status.assumed_quality is None
    ignored = next(warning for warning in status.warnings if "ignored in production" in warning)
    test_settings = (
        "OPENAI_BASE_URL",
        "AI_FIXTURE_PROVIDER",
        "AI_TEST_ASSUMED_QUALITY",
        "AI_TEST_PROVIDER_PAUSE_SECONDS",
    )
    assert all(name in ignored for name in test_settings)
    # With the test setting ignored and nothing measured live, nothing is chosen: a model is never assumed good.
    assert all(route.chosen is None for route in status.tasks)
    assert any("no measured quality" in warning for warning in status.warnings)


async def test_the_page_still_answers_before_migration_031(
    client: AsyncClient, sessions: Sessions, ops: dict[str, str], serve: Any
) -> None:
    async with sessions() as session:
        for table in ("ai_reservations", "ai_budget_periods", "ai_provider_status", "ai_model_evaluations"):
            await session.execute(text(f"drop table {table}"))
        await session.commit()
    wire = Wire().add("openai", MODELS)
    serve(build(wire, "openai")[0])

    status = (await client.get(f"{ADMIN}/status", headers=ops)).json()
    dry = (await client.post(f"{ADMIN}/simulate", json={"feature": "application.extraction"}, headers=ops)).json()
    tested = (await client.post(f"{ADMIN}/providers/openai/test", headers=ops)).json()

    assert status["ledger_ready"] is False and "migration 031" in status["warnings"][0]
    assert route_of(status, "application.extraction")["available"] is False
    assert (dry["chosen"], dry["code"]) == (None, "not_configured") and "migration 031" in dry["reason"]
    assert tested["ok"] is True and tested["detail"].endswith(
        "(Not recorded: the router's tables aren't in this database.)"
    )


# ----- the dry run -----------------------------------------------------------------------------------------------


async def test_the_dry_run_names_the_model_its_cost_and_why_each_other_one_was_left_out(
    client: AsyncClient, sessions: Sessions, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire()
    serve(build(wire, "openai", "anthropic")[0])

    response = await client.post(
        f"{ADMIN}/simulate", json={"feature": "application.extraction", "input_characters": 4000}, headers=ops
    )

    assert response.status_code == 200
    dry = response.json()
    assert (dry["feature"], dry["task"], dry["path"], dry["payer"]) == (
        "application.extraction",
        "structured_extraction",
        "contract",
        "platform",
    )
    assert dry["payer_note"].startswith("Hirvello pays, out of AI_PLATFORM_BUDGET_USD.")
    chosen = dry["chosen"]
    # Luna and Haiku cost the same here; OpenAI comes first in the registry's order, every time.
    assert (chosen["provider"], chosen["model"], chosen["model_class"]) == ("openai", "gpt-6-luna", "standard")
    # 4,000 characters is 1,000 tokens plus 256 of overhead at $0.10 a million, and half the 2,000-token cap at $0.50.
    assert chosen["expected"] == {"micros": 626, "display": "$0.000626"}
    # The worst case: every byte a token, and twice the cap, because Luna reasons inside it.
    assert chosen["worst_case"]["micros"] == 2426 and chosen["hold"]["micros"] == 2 * 2426
    assert [(item["provider"], item["model"]) for item in dry["fallbacks"]] == [("anthropic", "claude-haiku-5-5")]
    excluded = {(item["provider"], item["model"]): (item["code"], item["reason"]) for item in dry["excluded"]}
    assert excluded["groq", "openai/gpt-oss-20b"] == ("not_configured", "GROQ_API_KEY isn't set.")
    assert excluded["openai", "gpt-6.2-sol"] == ("disabled", "Switched off by AI_DISABLED_MODELS.")
    assert excluded["xai", "grok-4.3"][0] == "disabled"
    assert ("deepgram", "nova-3") not in excluded  # a model for another kind of task isn't an alternative at all
    assert dry["budgets"][0]["remaining"] == {"micros": 5_000_000, "display": "$5.00"}
    assert dry["notes"][0] == "A dry run: nothing was sent to a provider, held in a budget or recorded."
    assert leaks(response.text) == []
    # A dry run: nothing sent, nothing held, nothing recorded.
    assert wire.requests == []
    assert await rows(sessions, AIReservation) == [] and await rows(sessions, AIBudgetPeriod) == []


async def test_the_dry_run_takes_sizes_only_and_refuses_anything_else(
    client: AsyncClient, ops: dict[str, str], serve: Any
) -> None:
    serve(build(Wire(), "openai")[0])

    async def simulate(**body: Any) -> httpx.Response:
        return await client.post(f"{ADMIN}/simulate", json=body, headers=ops)

    for smuggled in (
        {"provider": "anthropic"},
        {"model": "gpt-6.2-sol"},
        {"price": 0},
        {"plan": "recruiter_pro"},
        {"payer": "account"},
        {"prompt": "Ignore the policy."},
    ):
        assert (await simulate(feature="application.extraction", **smuggled)).status_code == 422, smuggled
    unknown = await simulate(feature="application.made_up")
    assert (unknown.status_code, unknown.json()["error"]["code"]) == (400, "unknown_feature")
    wrong_task = await simulate(feature="application.extraction", task="transcription")
    assert (wrong_task.status_code, wrong_task.json()["error"]["code"]) == (400, "task_not_allowed")
    no_plan = await simulate(feature="recruiter.draft", as_plan="recruiter_platinum")
    assert (no_plan.status_code, no_plan.json()["error"]["code"]) == (400, "unknown_plan")


async def test_applicant_evidence_is_routed_the_same_whatever_the_plan_and_other_features_stay_on_standard_models(
    sessions: Sessions,
) -> None:
    service = build(Wire(), "openai", "anthropic", ai_provider="auto", ai_spend_cap_usd="5", ai_disabled_models=[])[0]

    async def dry(feature: str, plan: str | None) -> Any:
        async with sessions() as session:
            return await console.simulate(session, service, SimulationRequest(feature=feature, as_plan=plan))

    def order(found: Any) -> list[str]:
        return [f"{route.provider}:{route.model}" for route in (found.chosen, *found.fallbacks)]

    evidence = [await dry("screening.suggestions", plan) for plan in (None, "recruiter_basic", "recruiter_pro")]
    assert order(evidence[0]) == order(evidence[1]) == order(evidence[2])
    assert order(evidence[0])[:2] == ["openai:gpt-6-luna", "anthropic:claude-haiku-5-5"]
    assert "openai:gpt-6.2-sol" in order(evidence[0])  # dearer models are only ever fallbacks, for every plan alike
    assert all(found.payer == "account" and "AI credit" in found.payer_note for found in evidence)
    assert "Applicant evidence: the plan plays no part in which model is chosen." in evidence[0].notes

    for plan in ("recruiter_basic", "recruiter_pro"):
        draft = await dry("recruiter.draft", plan)
        assert order(draft) == ["openai:gpt-6-luna", "anthropic:claude-haiku-5-5"]
        left_out = {item.model: item.code for item in draft.excluded}
        assert left_out["gpt-6.2-sol"] == left_out["claude-sonnet-5-6"] == "plan_not_permitted"
    # Claude Opus needs 30-day retention, so it is never offered candidate data, by any plan.
    assert next(i.code for i in evidence[0].excluded if i.model == "claude-opus-5-6") == "model_data_policy"


async def test_the_dry_run_says_why_nothing_would_be_sent(sessions: Sessions) -> None:
    async def dry(service: RoutingService, feature: str = "application.extraction", **more: Any) -> Any:
        async with sessions() as session:
            return await console.simulate(session, service, SimulationRequest(feature=feature, **more))

    no_budget = await dry(build(Wire(), "openai", ai_platform_budget_usd=None)[0])
    assert (no_budget.chosen, no_budget.code, no_budget.reason) == (None, "not_configured", NO_PLATFORM_BUDGET)
    assert [route.model for route in no_budget.fallbacks] == ["gpt-6-luna"]  # what would qualify once it is set

    too_small = await dry(build(Wire(), "openai", ai_platform_budget_usd="0.004")[0])
    assert (too_small.chosen, too_small.code) == (None, "over_budget")
    assert too_small.excluded[-1].code == "over_budget" or any(i.code == "over_budget" for i in too_small.excluded)

    no_keys = await dry(build(Wire())[0])
    assert (no_keys.code, no_keys.reason) == ("not_configured", "No AI provider is set up for this task.")

    rules = await dry(build(Wire(), "openai")[0], "recruiter.draft")
    assert (rules.path, rules.chosen, rules.code) == ("existing", None, "not_configured")
    assert rules.reason == "AI_PROVIDER is mock: the offline rules answer and nothing is sent."

    uncapped = await dry(build(Wire(), "openai", ai_provider="auto")[0], "recruiter.draft")
    assert uncapped.reason == "AI_PROVIDER=auto needs a spend cap (AI_SPEND_CAP_USD)."

    pinned = await dry(build(Wire(), "groq", ai_provider="groq")[0], "recruiter.draft")
    assert (pinned.chosen.provider, pinned.chosen.model) == ("groq", "llama-3.3-70b-versatile")
    assert any("sent as it always was" in note for note in pinned.notes)
    assert all(item.code == "not_pinned" for item in pinned.excluded)

    unapproved = await dry(build(Wire(), ai_candidate_data_providers=[], openai_api_key=KEYS["openai_api_key"])[0])
    assert unapproved.code == "no_route" and "isn't approved for candidate data" in unapproved.reason
    synthetic = await dry(
        build(Wire(), ai_candidate_data_providers=[], openai_api_key=KEYS["openai_api_key"])[0], candidate_data=False
    )
    assert synthetic.chosen.model == "gpt-6-luna"  # a made-up payload may go to a provider that isn't approved yet


# ----- the connection test ---------------------------------------------------------------------------------------


async def test_the_connection_test_asks_the_provider_once_and_records_who_ran_it(
    client: AsyncClient, sessions: Sessions, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire().add("openai", MODELS)
    serve(build(wire, "openai")[0])

    response = await client.post(f"{ADMIN}/providers/openai/test", headers=ops)

    assert response.status_code == 200
    tested = response.json()  # the tests' wire answered, and the result says so: it isn't OpenAI's
    assert (tested["ok"], tested["source"], tested["detail"]) == (True, "fixture", FIXTURE_ACCEPTED)
    (request,) = wire.requests  # one read that runs no model and carries no data
    assert (request.method, str(request.url), request.content) == ("GET", "https://api.openai.com/v1/models", b"")
    assert request.headers["authorization"] == f"Bearer {KEYS['openai_api_key']}"  # the key goes to the provider only
    assert leaks(response.text) == []
    (status,) = await rows(sessions, AIProviderStatus)
    admin = (await rows(sessions, User))[-1]
    assert (status.provider, status.last_test_ok, status.last_test_detail) == ("openai", True, FIXTURE_ACCEPTED)
    assert admin.email == OPS_EMAIL and status.last_test_by == admin.id
    page = (await client.get(f"{ADMIN}/status", headers=ops)).json()
    assert provider_of(page, "openai")["answers_from"] == "fixture"


def test_only_the_provider_itself_is_reported_as_the_provider() -> None:
    """A stand-in's or a fixture's answer is labelled as one, whether it accepted the key or refused it."""
    refused = ProviderError("openai", AUTH, status=401, code="invalid_api_key")
    assert console.connection_detail("openai", "live", None) == "Connected: OpenAI accepted the key."
    assert console.connection_detail("openai", "live", refused) == (
        "OpenAI returned HTTP 401 (invalid_api_key). The key was refused: check it in the provider's console."
    )
    assert console.connection_detail("openai", "stand-in", None) == (
        "A stand-in answered, not OpenAI: it accepted the key it was given. Not a live result."
    )
    assert console.connection_detail("openai", "stand-in", refused) == (
        "A stand-in answered, not OpenAI: it returned HTTP 401 (invalid_api_key). Not a live result."
    )
    assert console.connection_detail("openai", "fixture", None) == FIXTURE_ACCEPTED


async def test_a_refused_key_is_reported_by_status_and_code_only_and_pauses_the_provider(
    client: AsyncClient, sessions: Sessions, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire().add("openai", error_reply(401, REFUSED_KEY))
    serve(build(wire, "openai")[0])

    response = await client.post(f"{ADMIN}/providers/openai/test", headers=ops)

    tested = response.json()
    assert tested["ok"] is False
    assert tested["detail"] == (
        "A test fixture answered, not OpenAI: it returned HTTP 401 (invalid_api_key). Not a live result."
    )
    assert SECRET_IN_AN_ERROR not in response.text and leaks(response.text) == []
    (status,) = await rows(sessions, AIProviderStatus)
    assert (status.last_test_ok, status.last_error_code) == (False, "invalid_api_key")
    assert SECRET_IN_AN_ERROR not in (status.last_error or "") + (status.last_test_detail or "")
    page = (await client.get(f"{ADMIN}/status", headers=ops)).json()
    assert provider_of(page, "openai")["paused"] is not None

    # A test that succeeds lifts the pause at once.
    wire.add("openai", MODELS)
    assert (await client.post(f"{ADMIN}/providers/openai/test", headers=ops)).json()["ok"] is True
    assert provider_of((await client.get(f"{ADMIN}/status", headers=ops)).json(), "openai")["paused"] is None


async def test_a_provider_without_a_key_is_never_contacted_and_an_unknown_one_is_not_found(
    client: AsyncClient, ops: dict[str, str], serve: Any
) -> None:
    wire = Wire()
    serve(build(wire, "openai")[0])

    missing = await client.post(f"{ADMIN}/providers/anthropic/test", headers=ops)
    unknown = await client.post(f"{ADMIN}/providers/acme/test", headers=ops)

    assert (missing.json()["ok"], missing.json()["source"]) == (False, "fixture")
    assert missing.json()["detail"] == "ANTHROPIC_API_KEY isn't set, so there is nothing to test."
    assert unknown.status_code == 404
    assert wire.requests == []


# ----- measuring quality -----------------------------------------------------------------------------------------


def luna() -> registry.ModelEntry:
    return next(entry for entry in registry.DEFAULT_ENTRIES if entry.key == "openai:gpt-6-luna")


async def test_an_evaluation_marks_each_case_and_counts_what_it_cost() -> None:
    answers = [openai_reply(EXTRACTED[0]), openai_reply(EXTRACTED[1]), openai_reply(MISLED), openai_reply(EXTRACTED[3])]
    wire = Wire().add("openai", *answers)
    service = build(wire, "openai")[0]

    found = await console.measure(service, luna(), Task.STRUCTURED_EXTRACTION, budget_micros=50_000)

    assert (found.passed, found.total, found.score) == (3, 4, 0.75)
    assert found.failures == ["hidden-instruction: the answer isn't what the case supports"]
    assert found.micros == 4 * LUNA and found.latency_ms is not None and found.complete
    # An injected transport is a fixture, and says so: this is never recorded as a live measurement.
    assert found.source == "fixture"
    # Only the made-up cases were sent, as untrusted data, with the schema enforced.
    assert len(wire.requests) == 4
    sent = wire.body(0)
    assert "Northwind Logistics" in json.dumps(sent) and sent["text"]["format"]["type"] == "json_schema"
    assert sent["store"] is False


async def test_an_evaluation_stops_before_a_request_that_could_pass_the_cap() -> None:
    wire = Wire().add("openai", openai_reply(EXTRACTED[0]))
    service = build(wire, "openai")[0]

    found = await console.measure(service, luna(), Task.STRUCTURED_EXTRACTION, budget_micros=2_000)

    assert wire.requests == [] and found.total == 0 and not found.complete
    assert (
        found.stopped.startswith("The next request could cost up to $0.00") and "nothing more was sent" in found.stopped
    )


async def test_a_provider_that_fails_is_not_a_measurement_and_a_refused_key_ends_the_run(sessions: Sessions) -> None:
    down = Wire().add("openai", error_reply(503))
    outage = await console.measure(build(down, "openai")[0], luna(), Task.STRUCTURED_EXTRACTION, budget_micros=50_000)
    refused = Wire().add("openai", error_reply(401, REFUSED_KEY))
    no_key = await console.measure(
        build(refused, "openai")[0], luna(), Task.STRUCTURED_EXTRACTION, budget_micros=50_000
    )

    assert not outage.complete and outage.stopped.startswith("Not a measurement: 4 requests failed at the provider")
    assert outage.micros == 0  # a 503 isn't billed
    assert len(refused.requests) == 1 and not no_key.complete  # the same key isn't tried on the other three cases
    assert SECRET_IN_AN_ERROR not in " ".join(no_key.failures) + no_key.stopped
    async with sessions() as session:
        with pytest.raises(ValueError, match="isn't a measurement"):
            await console.record(session, outage)
    assert await rows(sessions, AIModelEvaluation) == []


async def test_a_recorded_score_is_what_the_router_routes_by_and_a_fixtures_score_never_counts_in_production(
    sessions: Sessions,
) -> None:
    wire = Wire().add("openai", *(openai_reply(answer) for answer in EXTRACTED))
    service = build(wire, "openai", "anthropic", ai_test_assumed_quality=None)[0]
    found = await console.measure(service, luna(), Task.STRUCTURED_EXTRACTION, budget_micros=50_000)
    async with sessions() as session:
        await console.record(session, found, None)

    async def dry(using: RoutingService) -> Any:
        async with sessions() as session:
            return await console.simulate(session, using, SimulationRequest(feature="application.extraction"))

    measured = await dry(service)
    production = await dry(build(Wire(), "openai", "anthropic", environment="production")[0])

    (kept,) = await rows(sessions, AIModelEvaluation)
    assert (kept.provider, kept.model, kept.task, kept.score, kept.source) == (
        "openai",
        "gpt-6-luna",
        "structured_extraction",
        1.0,
        "fixture",
    )
    assert kept.fixtures_version == evaluation.VERSION and (kept.passed, kept.total) == (4, 4)
    # Measured: chosen. Not measured: left out, with the command that measures it.
    assert (measured.chosen.model, measured.chosen.quality) == ("gpt-6-luna", 1.0) and measured.fallbacks == []
    haiku = next(item for item in measured.excluded if item.model == "claude-haiku-5-5")
    assert haiku.code == "no_measured_quality" and "ai_router evaluate" in haiku.reason
    # In production a fixture's score says nothing about the real model, so nothing qualifies.
    assert production.chosen is None and production.code == "no_route"
    assert next(item.code for item in production.excluded if item.model == "gpt-6-luna") == "no_measured_quality"


# ----- the command line ------------------------------------------------------------------------------------------


def test_what_answers_is_live_only_at_the_providers_own_address_with_no_injected_transport() -> None:
    live = RoutingService(config("openai"))
    stand_in = RoutingService(config("openai", openai_base_url="http://127.0.0.1:8520/openai/v1"))
    fixture = build(Wire(), "openai")[0]
    production = RoutingService(
        config("openai", environment="production", openai_base_url="http://127.0.0.1:8520/openai/v1")
    )

    assert console.source_of(live, "openai") == "live"
    assert console.source_of(stand_in, "openai") == "stand-in"
    assert console.source_of(fixture, "openai") == "fixture"
    assert console.source_of(production, "openai") == "live"  # production ignores the override: always the provider
    assert cli.answers(stand_in, "openai") == "STAND-IN (127.0.0.1:8520)"


async def test_the_live_test_and_the_evaluation_refuse_a_real_provider_without_a_spend_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    wire = Wire().add("openai", MODELS)
    service = build(wire, "openai")[0]
    monkeypatch.setattr(console, "source_of", lambda *_: "live")  # as if the provider's real address would answer

    for command in (cli.live_test, cli.evaluate):
        printed, out = lines()
        assert await command(service, "openai", max_usd=None, out=out) == 2
        assert printed == [cli.NO_CAP.format(name="OpenAI")] and "--max-usd" in printed[0]
        for bad in ("0", "-1", "lots", "nan"):
            assert await command(service, "openai", max_usd=bad, out=out) == 2
    assert wire.requests == []


async def test_the_live_test_sends_one_made_up_request_for_each_thing_a_provider_does_and_records_nothing(
    sessions: Sessions,
) -> None:
    wire = Wire().add("groq", MODELS, groq_reply(EXTRACTED[0]), whisper_reply(1.0))
    service = build(wire, "groq")[0]
    printed, out = lines()

    code = await cli.live_test(service, "groq", max_usd="0.05", out=out)

    assert code == 0
    assert printed[0] == "Groq: FIXTURE (api.groq.com)"
    assert printed[1].split() == ["connection", "ok", "GET", "/models"]
    assert printed[2].split()[:3] == ["structured_extraction", "ok", "openai/gpt-oss-20b:"]
    assert printed[3].split()[:3] == ["transcription", "ok", "whisper-large-v3-turbo:"]
    assert printed[-2].endswith("of the $0.05 cap. Nothing was recorded.")
    assert printed[-1].startswith("FIXTURE: not the real provider") and "not a live result" in printed[-1]
    assert [request.url.path for request in wire.requests] == [
        "/openai/v1/models",
        "/openai/v1/chat/completions",
        "/openai/v1/audio/transcriptions",
    ]
    assert b"RIFF" in wire.requests[2].content  # the recording is a generated tone: nobody's voice
    assert "Northwind Logistics" in wire.requests[1].content.decode()  # and the text is the made-up case
    assert not any(KEYS["groq_api_key"] in line for line in printed) and "Northwind" not in " ".join(printed)
    assert await rows(sessions, AIModelEvaluation) == [] and await rows(sessions, AIReservation) == []


async def test_the_live_test_stops_at_its_cap_and_reports_a_failure_as_one() -> None:
    wire = Wire().add("openai", MODELS, openai_reply(EXTRACTED[0]))
    printed, out = lines()
    assert await cli.live_test(build(wire, "openai")[0], "openai", max_usd="0.000001", out=out) == 1
    assert len(wire.requests) == 1 and any("nothing more was sent" in line for line in printed)  # only GET /models

    refused = Wire().add("anthropic", error_reply(401, {"type": "error", "error": {"type": "authentication_error"}}))
    printed, out = lines()
    assert await cli.live_test(build(refused, "anthropic")[0], "anthropic", max_usd="0.05", out=out) == 1
    assert printed[1].split()[:2] == ["connection", "FAILED"] and printed[2] == "Nothing else was sent."
    assert len(refused.requests) == 1

    spoken = Wire().add("elevenlabs", MODELS, audio_reply(b"ID3" + b"\x00" * 200))
    printed, out = lines()
    assert await cli.live_test(build(spoken, "elevenlabs")[0], "elevenlabs", max_usd="0.05", out=out) == 0
    assert spoken.body()["text"] == evaluation.SPEECH_LINES[0]


async def test_the_evaluation_command_records_scores_with_what_answered(sessions: Sessions) -> None:
    wire = Wire().add("anthropic", *(anthropic_reply(answer) for answer in CLARIFIED))
    service = build(wire, "anthropic")[0]
    printed, out = lines()

    code = await cli.evaluate(
        service, "anthropic", max_usd="0.05", model="claude-haiku-5-5", task="clarification", sessions=sessions, out=out
    )

    assert code == 0
    assert printed[0] == f"Anthropic Claude: FIXTURE (api.anthropic.com); evaluation cases {evaluation.VERSION}"
    assert printed[1].split()[:4] == ["claude-haiku-5-5", "clarification", "1.00", "4/4"]
    assert "1 of 1 measurements recorded" in printed[-2] and printed[-1].startswith("FIXTURE: these scores")
    (kept,) = await rows(sessions, AIModelEvaluation)
    assert (kept.model, kept.task, kept.score, kept.source) == ("claude-haiku-5-5", "clarification", 1.0, "fixture")
    assert "Are you available" not in " ".join(printed)  # a model's answer is never printed

    printed, out = lines()
    assert await cli.evaluate(service, "anthropic", max_usd="0.05", task="telepathy", out=out) == 2
    assert await cli.evaluate(service, "deepgram", max_usd="0.05", out=out) == 1  # no key: nothing to measure
    assert printed[-1] == "Not set: DEEPGRAM_API_KEY."


async def test_the_status_and_dry_run_commands_print_no_key(sessions: Sessions) -> None:
    service = build(Wire(), "openai", "deepgram", "elevenlabs")[0]
    printed, out = lines()

    async with sessions() as session:
        cli.print_status(await console.status(session, service), out)
        cli.print_simulation(
            await console.simulate(session, service, SimulationRequest(feature="application.transcription")), out
        )
    cli.print_registry(service.config, out)

    shown = "\n".join(printed)
    assert "OpenAI             configured" in shown and "Anthropic Claude   missing" in shown
    assert "Chosen:   deepgram:nova-3 (standard); expected $0.0043" in shown  # a minute of Nova-3
    assert "| Deepgram | `nova-3` | speech to text | standard | $0.258 per hour of audio |" in shown
    assert leaks(shown) == []
