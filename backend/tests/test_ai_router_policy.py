"""The model router's registry, cost arithmetic and routing decision: pure code, no database and no network."""

from datetime import date
from decimal import Decimal

import pytest

from app.billing import catalog
from app.services.ai.router import costs, policy, registry, tasks
from app.services.ai.router.contract import NO_ROUTE, NOT_CONFIGURED, OVER_BUDGET, Payer, Task
from tests.ai_router_support import config

TODAY = date(2026, 12, 28)


def entry(key: str) -> registry.ModelEntry:
    provider, model = key.split(":", 1)
    found = registry.find(config(), provider, model)
    assert found is not None, key
    return found


def request(task: Task = Task.STRUCTURED_EXTRACTION, feature: str = "application.extraction", **more) -> policy.Request:
    kind = tasks.PROFILES[task].kind
    demand = {
        "text": costs.Demand("text", input_bytes=4000, max_output_tokens=1500),
        "speech_to_text": costs.Demand("speech_to_text", audio_bytes=240_000, content_type="audio/webm"),
        "text_to_speech": costs.Demand("text_to_speech", characters=200),
    }[kind]
    values = {"feature": feature, "task": task, "payer": tasks.payer_of(feature), "demand": demand} | more
    return policy.Request(**values)


def state(*providers: str, **more) -> policy.State:
    values = {
        "today": TODAY,
        "configured": frozenset(providers),
        "approved": frozenset(providers),
        "assumed_quality": 0.9,
    } | more
    return policy.State(**values)


def decide(req: policy.Request, st: policy.State) -> policy.Decision:
    return policy.decide(req, st, registry.entries(config()))


def codes(decision: policy.Decision) -> dict[str, str]:
    return {f"{item.provider}:{item.model}": item.code for item in decision.excluded}


# ----- tasks ---------------------------------------------------------------------------------------------------


def test_every_ai_action_in_the_catalog_is_classified() -> None:
    """A new AI action can't reach a model until someone says what task it is."""
    assert set(tasks.FEATURE_TASKS) == set(catalog.AI_ACTIONS)
    for feature, allowed in tasks.FEATURE_TASKS.items():
        assert allowed, feature
        assert all(task in tasks.PROFILES for task in allowed), feature


def test_who_pays_comes_from_the_catalog() -> None:
    assert tasks.payer_of("application.transcription") is Payer.PLATFORM
    assert tasks.payer_of("screening.suggestions") is Payer.ACCOUNT
    assert tasks.payer_of("copilot.draft.cover_letter") is Payer.ACCOUNT  # one of copilot.drafts
    assert not tasks.known("made.up")
    assert tasks.default_task("made.up") is None


def test_applicant_evidence_is_the_application_tasks_and_screening() -> None:
    assert {f for f in tasks.FEATURE_TASKS if tasks.is_evidence(f)} == {
        "application.transcription",
        "application.extraction",
        "application.clarification",
        "application.speech",
        "screening.suggestions",
    }


# ----- registry ------------------------------------------------------------------------------------------------


def test_every_registry_entry_says_where_and_when_it_was_read() -> None:
    for item in registry.entries(config()):
        assert item.provider in registry.PROVIDERS, item.key
        assert item.source and item.checked, item.key
        assert item.tasks and item.tier in catalog.AI_MODEL_CLASS_NAMES, item.key
        priced = (
            item.price.input_per_million,
            item.price.output_per_million,
            item.price.audio_per_hour,
            item.price.per_thousand_characters,
        )
        assert any(amount > 0 for amount in priced), f"{item.key} has no price"
        if not item.enabled:
            assert item.disabled_reason, f"{item.key} is off without saying why"


def test_what_the_documentation_did_not_settle_ships_switched_off() -> None:
    off = {item.key for item in registry.entries(config()) if not item.enabled}
    assert off == {"gemini:gemini-3.8-flash", "xai:grok-4.3", "xai:grok-4.7"}


def test_an_operator_can_switch_entries_and_add_models_without_a_code_change() -> None:
    changed = config(
        ai_enabled_models=["xai:grok-4.3"],
        ai_disabled_models=["openai:gpt-6-luna"],
        ai_registry_overrides=[
            {"provider": "groq", "model": "openai/gpt-oss-20b", "input_per_million": "0.20"},
            {
                "provider": "openai",
                "model": "gpt-next",
                "tasks": ["summarization"],
                "input_per_million": 1,
                "output_per_million": 2,
                "source": "https://example.test/pricing",
                "checked": "2027-01-05",
            },
        ],
    )
    by_key = {item.key: item for item in registry.entries(changed)}
    assert by_key["xai:grok-4.3"].enabled
    assert not by_key["openai:gpt-6-luna"].enabled
    assert by_key["groq:openai/gpt-oss-20b"].price.input_per_million == Decimal("0.20")
    assert by_key["groq:openai/gpt-oss-20b"].price.output_per_million == Decimal("0.36")  # what it didn't mention stays
    added = by_key["openai:gpt-next"]
    assert added.tasks == frozenset({Task.SUMMARIZATION}) and added.checked == "2027-01-05"


def test_a_new_model_without_its_price_is_refused() -> None:
    with pytest.raises(ValueError, match="without its tasks or its price"):
        registry.entries(
            config(ai_registry_overrides=[{"provider": "openai", "model": "gpt-next", "tasks": ["assistant"]}])
        )


def test_the_models_an_existing_deployment_pins_can_never_be_chosen_by_the_router() -> None:
    legacy = [
        item for item in registry.entries(config(ai_enabled_models=["groq:llama-3.3-70b-versatile"])) if item.pin_only
    ]
    assert {item.key for item in legacy} == {"groq:llama-3.3-70b-versatile", "gemini:gemini-2.5-flash"}
    decision = decide(request(), state("groq", "gemini"))
    assert codes(decision)["groq:llama-3.3-70b-versatile"] == policy.PIN_ONLY


def test_candidate_data_goes_only_where_it_already_goes_until_a_provider_is_approved() -> None:
    assert registry.candidate_data_providers(config(ai_candidate_data_providers=None)) == frozenset()
    assert registry.candidate_data_providers(config(ai_candidate_data_providers=None, ai_provider="groq")) == frozenset(
        {"groq"}
    )
    assert (
        registry.candidate_data_providers(config(ai_candidate_data_providers=None, ai_provider="openai")) == frozenset()
    )  # a provider new to the deployment is never approved by being named
    assert registry.candidate_data_providers(
        config(ai_candidate_data_providers=["deepgram", "not-a-provider"])
    ) == frozenset({"deepgram"})


def test_elevenlabs_is_not_configured_without_a_voice() -> None:
    assert registry.missing_settings(config("elevenlabs", elevenlabs_voice_id=None), "elevenlabs") == [
        "ELEVENLABS_VOICE_ID"
    ]
    assert registry.missing_settings(config(), "elevenlabs") == ["ELEVENLABS_API_KEY"]
    assert registry.configured(config("elevenlabs"), "elevenlabs")


# ----- costs ---------------------------------------------------------------------------------------------------


def test_token_prices_are_dollars_per_million_and_round_up() -> None:
    luna = entry("openai:gpt-6-luna").price
    assert costs.text_micros(luna, 100_000, 0) == 10_000  # a tenth of a million tokens at $0.10 a million
    assert costs.text_micros(luna, 0, 100_000) == 50_000  # and at $0.50 a million
    assert costs.text_micros(luna, 1, 1, up=True) == 1  # 0.6 of a micro is never free
    assert costs.text_micros(luna, 1, 1) == 1


def test_a_long_prompt_is_billed_at_the_long_context_price_for_all_of_it() -> None:
    luna = entry("openai:gpt-6-luna").price
    assert costs.text_micros(luna, 272_000, 1000) == 27_200 + 500
    assert costs.text_micros(luna, 272_001, 1000) == round(272_001 * 0.20) + 750  # 2x input, 1.5x output
    haiku = entry("anthropic:claude-haiku-5-5").price
    assert costs.text_micros(haiku, 100_001, 0) == round(100_001 * 0.50)


def test_audio_is_billed_by_the_second_with_the_providers_minimum() -> None:
    nova = entry("deepgram:nova-3").price
    assert costs.audio_micros(nova, 60) == 4300  # $0.0043 a minute
    whisper = entry("groq:whisper-large-v3-turbo").price
    assert costs.audio_micros(whisper, 3600) == 40_000  # $0.04 an hour
    assert costs.audio_micros(whisper, 2) == costs.audio_micros(whisper, 10) == 111  # ten seconds at least


def test_speech_is_billed_by_the_character() -> None:
    assert costs.speech_micros(entry("elevenlabs:eleven_multilingual_v2").price, 1000) == 80_000  # $0.08


def test_the_worst_case_is_an_upper_bound_on_any_answer() -> None:
    luna = entry("openai:gpt-6-luna")
    demand = costs.Demand("text", input_bytes=4000, max_output_tokens=1500)
    estimate = costs.estimate(luna, demand, TODAY)
    # Every byte a token, and the whole cap the model is given (twice the answer cap: it reasons first).
    assert estimate.worst_micros == costs.text_micros(luna.price, 4000 + costs.TOKEN_OVERHEAD, 3000, up=True)
    most_it_can_use = costs.actual(luna, costs.Used(input_tokens=4000, output_tokens=3000), TODAY)
    assert estimate.expected_micros < most_it_can_use <= estimate.worst_micros


def test_the_worst_case_doubles_where_the_caps_meaning_is_not_documented() -> None:
    flash = entry("gemini:gemini-3.1-flash-lite")
    estimate = costs.estimate(flash, costs.Demand("text", input_bytes=0, max_output_tokens=1000), TODAY)
    assert estimate.worst_micros == costs.text_micros(flash.price, costs.TOKEN_OVERHEAD, 2000, up=True)


def test_an_announced_price_rise_is_in_the_worst_case_before_it_applies() -> None:
    flash = entry("gemini:gemini-3.8-flash")
    assert flash.price_on(date(2026, 12, 31)).input_per_million == Decimal("0.75")
    assert flash.price_on(date(2027, 1, 1)).input_per_million == Decimal("1.50")
    assert flash.worst_price().output_per_million == Decimal("7.50")


def test_a_recording_is_bounded_by_its_size_never_by_what_the_caller_says() -> None:
    nova = entry("deepgram:nova-3")
    said = costs.Demand("speech_to_text", audio_bytes=240_000, content_type="audio/webm", audio_seconds=1.0)
    bound = costs.audio_seconds_bound(240_000, "audio/webm; codecs=opus")
    assert bound == 320  # 240 kB at 6 kbit/s
    estimate = costs.estimate(nova, said, TODAY)
    assert estimate.worst_micros == costs.audio_micros(nova.price, 320, up=True)
    assert estimate.expected_micros == costs.audio_micros(nova.price, 1.0, up=True)
    assert costs.audio_seconds_bound(240_000, "audio/wav") == 30  # uncompressed audio is shorter for its size


def test_micros_read_as_dollars() -> None:
    assert costs.dollars(4300) == "$0.0043"
    assert costs.dollars(2_500_000) == "$2.50"
    assert costs.dollars(0) == "$0.00"
    assert costs.usd_to_micros(Decimal("2.5")) == 2_500_000


# ----- policy --------------------------------------------------------------------------------------------------


def test_the_cheapest_route_that_qualifies_is_chosen_and_every_other_has_a_reason() -> None:
    decision = decide(request(), state("openai", "anthropic"))
    assert decision.chosen is not None
    # gpt-6-luna and claude-haiku-5-5 cost the same; the registry's provider order breaks the tie.
    assert [c.entry.key for c in decision.ranked][:2] == ["openai:gpt-6-luna", "anthropic:claude-haiku-5-5"]
    excluded = codes(decision)
    assert excluded["groq:openai/gpt-oss-20b"] == policy.UNCONFIGURED
    assert excluded["anthropic:claude-opus-5-6"] == policy.MODEL_DATA_POLICY  # needs 30-day retention
    assert excluded["deepgram:nova-3"] == policy.UNSUPPORTED
    assert all(item.reason for item in decision.excluded)


def test_ranking_is_by_expected_cost_then_quality_then_latency_then_a_fixed_order() -> None:
    decision = decide(request(), state("groq", "openai", "anthropic", "gemini"))
    keys = [c.entry.key for c in decision.ranked]
    costs_in_order = [c.estimate.expected_micros for c in decision.ranked]
    assert costs_in_order == sorted(costs_in_order)
    assert keys.index("openai:gpt-6-luna") < keys.index("anthropic:claude-haiku-5-5")  # equal cost: provider order
    again = decide(request(), state("anthropic", "gemini", "openai", "groq"))
    assert [c.entry.key for c in again.ranked] == keys  # the same every time, whatever order things are listed in

    better = state(
        "openai",
        "anthropic",
        quality={("anthropic:claude-haiku-5-5", "structured_extraction"): policy.Measured(0.97, 5000)},
    )
    assert decide(request(), better).chosen.entry.key == "anthropic:claude-haiku-5-5"  # same cost, measured better


def test_a_route_needs_measured_quality_at_or_above_the_tasks_floor() -> None:
    unmeasured = decide(request(), state("openai", assumed_quality=None))
    assert unmeasured.chosen is None and unmeasured.code == NO_ROUTE
    assert set(codes(unmeasured).values()) >= {policy.UNMEASURED}
    assert "hasn't been measured" in unmeasured.reason

    low = state(
        "openai",
        assumed_quality=None,
        quality={
            ("openai:gpt-6-luna", "structured_extraction"): policy.Measured(0.5),
            ("openai:gpt-6.1-terra", "structured_extraction"): policy.Measured(0.8),
        },
    )
    decision = decide(request(), low)
    assert codes(decision)["openai:gpt-6-luna"] == policy.LOW_QUALITY
    assert decision.chosen.entry.key == "openai:gpt-6.1-terra"  # dearer, but the cheapest that is good enough


def test_a_route_slower_than_the_task_allows_is_dropped() -> None:
    slow = state("openai", quality={("openai:gpt-6-luna", "clarification"): policy.Measured(0.9, latency_ms=20_000)})
    decision = decide(request(Task.CLARIFICATION, "application.clarification"), slow)
    assert codes(decision)["openai:gpt-6-luna"] == policy.SLOW
    assert codes(decision)["openai:gpt-6.2-sol"] == policy.SLOW  # its 25 s target is over the 15 s this task allows


def test_candidate_data_never_goes_to_an_unapproved_provider() -> None:
    st = state("openai", "anthropic", approved=frozenset({"anthropic"}))
    decision = decide(request(), st)
    assert {c.entry.provider for c in decision.ranked} == {"anthropic"}
    assert codes(decision)["openai:gpt-6-luna"] == policy.NOT_APPROVED
    synthetic = decide(request(candidate_data=False), st)
    assert synthetic.chosen.entry.provider == "openai"  # a synthetic payload isn't candidate data


def test_nothing_configured_is_not_configured_and_says_so_plainly() -> None:
    decision = decide(request(Task.TRANSCRIPTION, "application.transcription"), state())
    assert decision.chosen is None and decision.code == NOT_CONFIGURED
    assert decision.reason == "No AI provider is set up for speech to text."


def test_a_route_whose_worst_case_is_over_what_is_left_is_dropped() -> None:
    st = state("openai", remaining={"platform": 4000})
    decision = decide(request(), st)
    assert decision.chosen.entry.key == "openai:gpt-6-luna"  # two attempts at $0.001926 each fit in $0.004
    assert decision.chosen.hold_micros == 3852
    assert codes(decision)["openai:gpt-6.2-sol"] == policy.BUDGET
    broke = decide(request(), state("openai", remaining={"platform": 10}))
    assert broke.chosen is None and broke.code == OVER_BUDGET
    assert broke.reason == "This month's AI budget doesn't cover this request."
    # Another model ruled out for its own reason doesn't hide that the budget is what stopped the ones that qualify.
    mixed = decide(request(), state("openai", "anthropic", remaining={"platform": 10}))
    assert codes(mixed)["anthropic:claude-opus-5-6"] == policy.MODEL_DATA_POLICY
    assert mixed.chosen is None and mixed.code == OVER_BUDGET


def test_the_hold_covers_every_attempt_a_route_may_make() -> None:
    two = decide(request(), state("openai")).chosen
    three = decide(request(), state("openai", attempts=3)).chosen
    assert two.hold_micros == two.estimate.worst_micros * 2
    assert three.hold_micros == three.estimate.worst_micros * 3


def test_a_plan_buys_model_classes_for_its_own_features_only() -> None:
    standard = request(Task.ASSISTANT, "recruiter.ask", model_classes=frozenset({"standard"}))
    decision = decide(standard, state("openai"))
    assert [c.entry.key for c in decision.ranked] == ["openai:gpt-6-luna"]
    assert codes(decision)["openai:gpt-6.1-terra"] == policy.PLAN
    both = request(Task.ASSISTANT, "recruiter.ask", model_classes=frozenset({"standard", "advanced"}))
    assert len(decide(both, state("openai")).ranked) == 3  # the mechanism works when a plan is given the class


def test_applicant_evidence_gets_the_same_model_whatever_the_plan() -> None:
    """The plan isn't an input to the decision for evidence, so no plan can change it."""
    chosen = set()
    for plan in [None, *catalog.PLANS]:
        classes = None  # what service.py passes for an evidence feature, for every plan
        assert tasks.is_evidence("screening.suggestions")
        req = request(Task.EVIDENCE_MAPPING, "screening.suggestions", model_classes=classes)
        chosen.add((plan is None, decide(req, state("openai", "anthropic")).chosen.entry.key))
    assert {key for _, key in chosen} == {"openai:gpt-6-luna"}
    assert all(classes == ("standard",) for classes in catalog.AI_MODEL_CLASSES.values())
    assert catalog.model_classes("recruiter_pro") == catalog.model_classes(None) == frozenset({"standard"})


def test_a_paused_provider_is_skipped_with_the_reason() -> None:
    decision = decide(request(), state("openai", "anthropic", blocked={"openai": "Its key was refused."}))
    assert decision.chosen.entry.provider == "anthropic"
    assert next(e for e in decision.excluded if e.provider == "openai").reason == "Its key was refused."


def test_a_pin_uses_only_the_named_model_and_none_of_the_quality_rules() -> None:
    pinned = request(Task.ASSISTANT, "recruiter.ask", pin=("groq", "llama-3.3-70b-versatile"))
    decision = decide(pinned, state("groq", "openai", assumed_quality=None))
    assert [c.entry.key for c in decision.ranked] == ["groq:llama-3.3-70b-versatile"]
    assert codes(decision)["openai:gpt-6-luna"] == policy.NOT_PINNED
    unapproved = decide(pinned, state("groq", approved=frozenset()))
    assert unapproved.chosen is None  # a pin never overrides the data policy


def test_a_request_too_large_for_a_model_is_dropped_for_it() -> None:
    huge = policy.Request(
        feature="application.extraction",
        task=Task.STRUCTURED_EXTRACTION,
        payer=Payer.PLATFORM,
        demand=costs.Demand("text", input_bytes=600_000, max_output_tokens=1500),
    )
    decision = decide(huge, state("groq", "openai"))
    assert codes(decision)["groq:openai/gpt-oss-20b"] == policy.TOO_LARGE  # 131,072 tokens of context
    assert decision.chosen.entry.provider == "openai"
    big_audio = policy.Request(
        feature="application.transcription",
        task=Task.TRANSCRIPTION,
        payer=Payer.PLATFORM,
        demand=costs.Demand("speech_to_text", audio_bytes=30 * 1024 * 1024, content_type="video/webm"),
    )
    decision = decide(big_audio, state("groq", "deepgram"))
    assert codes(decision)["groq:whisper-large-v3-turbo"] == policy.TOO_LARGE
    assert decision.chosen.entry.key == "deepgram:nova-3"


def test_speech_to_text_prefers_the_cheaper_transcriber() -> None:
    decision = decide(request(Task.TRANSCRIPTION, "application.transcription"), state("groq", "deepgram"))
    assert [c.entry.key for c in decision.ranked] == [
        "groq:whisper-large-v3-turbo",  # $0.04 an hour
        "groq:whisper-large-v3",  # $0.111 an hour
        "deepgram:nova-3",  # $0.258 an hour
    ]
