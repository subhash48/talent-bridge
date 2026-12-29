"""The provider adapters against fixtures in each provider's documented shape, and what never leaves the server.

FIXTURES, NOT LIVE ANSWERS (tests/ai_router_support.py). These tests show that each adapter sends the request the
provider's documentation describes and reads the answer it describes. Whether a real provider agrees is the live
test's to say (docs/ai-router.md), with real credentials and a spend cap.
"""

import json
import logging
from typing import Any

import httpx
import pytest
from pydantic import BaseModel, Field

from app.services.ai.router import adapters, redact
from app.services.ai.router import schema as schemas
from app.services.ai.router.adapters import base
from app.services.ai.router.adapters.fixture import FixtureProvider
from app.services.intake.extraction import Extracted
from tests.ai_router_support import (
    KEYS,
    Wire,
    anthropic_reply,
    audio_reply,
    config,
    deepgram_reply,
    error_reply,
    gemini_reply,
    groq_reply,
    openai_reply,
    whisper_reply,
)


class Detail(BaseModel):
    employer: str
    years: int | None = None


class Answer(BaseModel):
    title: str = Field(max_length=80)
    details: list[Detail] = []
    note: str = "none"


STRICT = schemas.strict(Answer)
GOOD = {"title": "Engineer", "details": [{"employer": "Acme", "years": 3}], "note": "n"}


def text_request(model: str, schema: dict[str, Any] | None = STRICT, **params: Any) -> base.TextRequest:
    return base.TextRequest(
        model=model, system="Answer as JSON.", prompt="What is the title?", max_output_tokens=900, timeout=5.0,
        schema=schema, schema_name="Answer", params=params,
    )  # fmt: skip


def adapter(provider: str, kind: str, wire: Wire, **overrides: Any) -> Any:
    return adapters.build(config(provider, **overrides), provider, kind, wire.transport)


# ----- the strict schema ---------------------------------------------------------------------------------------


def test_the_strict_schema_requires_every_property_and_allows_no_other() -> None:
    assert STRICT["required"] == ["title", "details", "note"]
    assert STRICT["additionalProperties"] is False
    assert (
        "maxLength" not in json.dumps(STRICT)
        and "$ref" not in json.dumps(STRICT)
        and "default" not in json.dumps(STRICT)
    )
    assert STRICT["properties"]["note"] == {"anyOf": [{"type": "string"}, {"type": "null"}]}  # optional: nullable
    detail = STRICT["properties"]["details"]["anyOf"][0]["items"]
    assert detail["required"] == ["employer", "years"] and detail["additionalProperties"] is False


def test_the_nulls_the_strict_schema_invites_become_the_defaults_again() -> None:
    answered = {"title": "Engineer", "details": None, "note": None}
    assert Answer.model_validate(schemas.prune(answered, Answer)) == Answer(title="Engineer")
    kept = schemas.prune({"title": "E", "details": [{"employer": "Acme", "years": None}]}, Answer)
    assert kept["details"][0]["years"] is None  # a field that is really nullable keeps its null


def test_a_schema_that_cannot_be_strict_says_so() -> None:
    class Loose(BaseModel):
        anything: dict[str, int]

    with pytest.raises(schemas.Unsupported):
        schemas.strict(Loose)


# ----- text ----------------------------------------------------------------------------------------------------


async def test_openai_sends_the_responses_request_and_reads_the_answer() -> None:
    wire = Wire().add("openai", openai_reply(GOOD, input_tokens=120, output_tokens=40))
    result = await adapter("openai", "text", wire).complete(text_request("gpt-6-luna", reasoning={"effort": "low"}))

    request = wire.requests[0]
    assert str(request.url) == "https://api.openai.com/v1/responses"
    assert request.headers["authorization"] == f"Bearer {KEYS['openai_api_key']}"
    body = wire.body()
    assert body == {
        "model": "gpt-6-luna",
        "input": [
            {"role": "system", "content": "Answer as JSON."},
            {"role": "user", "content": "What is the title?"},
        ],
        "max_output_tokens": 900,
        "store": False,
        "text": {"format": {"type": "json_schema", "name": "Answer", "schema": STRICT, "strict": True}},
        "reasoning": {"effort": "low"},
    }
    assert json.loads(result.text) == GOOD
    assert result.used == base.Used(input_tokens=120, output_tokens=40)


async def test_without_a_strict_schema_openai_is_asked_for_a_json_object() -> None:
    wire = Wire().add("openai", openai_reply(GOOD))
    await adapter("openai", "text", wire).complete(text_request("gpt-6-luna", schema=None))
    assert wire.body()["text"] == {"format": {"type": "json_object"}}


async def test_an_openai_answer_cut_short_or_refused_is_an_error_that_still_reports_its_usage() -> None:
    cut = openai_reply(GOOD).json() | {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}}
    refused = openai_reply(GOOD).json()
    refused["output"][1]["content"] = [{"type": "refusal", "refusal": "I can't help with that."}]
    wire = Wire().add("openai", httpx.Response(200, json=cut), httpx.Response(200, json=refused))
    openai = adapter("openai", "text", wire)

    with pytest.raises(base.ProviderError) as truncated:
        await openai.complete(text_request("gpt-6-luna"))
    assert (truncated.value.kind, truncated.value.code) == (base.TRUNCATED, "max_output_tokens")
    assert truncated.value.used == base.Used(input_tokens=120, output_tokens=40) and not truncated.value.retryable

    with pytest.raises(base.ProviderError) as declined:
        await openai.complete(text_request("gpt-6-luna"))
    assert declined.value.kind == base.REFUSED and "can't help" not in str(declined.value)


async def test_xai_sends_the_same_request_to_its_own_address_without_strict() -> None:
    wire = Wire().add("xai", openai_reply(GOOD))
    await adapter("xai", "text", wire).complete(text_request("grok-4.3"))
    assert str(wire.requests[0].url) == "https://api.grok.com/v1/responses"
    assert wire.requests[0].headers["authorization"] == f"Bearer {KEYS['xai_api_key']}"
    assert wire.body()["text"]["format"] == {"type": "json_schema", "name": "Answer", "schema": STRICT}
    assert wire.body()["store"] is False


async def test_groq_sends_chat_completions_with_the_schema_and_a_completion_cap() -> None:
    wire = Wire().add("groq", groq_reply(GOOD, input_tokens=100, output_tokens=20))
    result = await adapter("groq", "text", wire).complete(text_request("openai/gpt-oss-20b"))

    assert str(wire.requests[0].url) == "https://api.groq.com/openai/v1/chat/completions"
    body = wire.body()
    assert body["max_completion_tokens"] == 900 and "max_tokens" not in body and "temperature" not in body
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "Answer", "strict": True, "schema": STRICT},
    }
    assert [message["role"] for message in body["messages"]] == ["system", "user"]
    assert result.used == base.Used(input_tokens=100, output_tokens=20)

    wire.add("groq", groq_reply(GOOD, finish="length"))
    with pytest.raises(base.ProviderError) as truncated:
        await adapter("groq", "text", wire).complete(text_request("openai/gpt-oss-20b"))
    assert truncated.value.kind == base.TRUNCATED


async def test_anthropic_sends_messages_with_the_format_in_output_config_and_no_sampling() -> None:
    wire = Wire().add("anthropic", anthropic_reply(GOOD, input_tokens=110, output_tokens=30))
    claude = adapter("anthropic", "text", wire)
    result = await claude.complete(text_request("claude-sonnet-5-6", effort="low"))

    request = wire.requests[0]
    assert str(request.url) == "https://api.anthropic.com/v1/messages"
    assert request.headers["x-api-key"] == KEYS["anthropic_api_key"]
    assert request.headers["anthropic-version"] == "2026-10-21"
    assert "authorization" not in request.headers
    body = wire.body()
    assert body == {
        "model": "claude-sonnet-5-6",
        "max_tokens": 900,
        "system": "Answer as JSON.",
        "messages": [{"role": "user", "content": "What is the title?"}],  # one user turn: no assistant prefill
        "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": STRICT}},
    }
    for rejected in ("temperature", "top_p", "top_k", "tool_choice", "budget_tokens"):
        assert rejected not in json.dumps(body)
    assert json.loads(result.text) == GOOD and result.used == base.Used(input_tokens=110, output_tokens=30)

    await claude.complete(text_request("claude-haiku-5-5", thinking={"type": "disabled"}))
    assert wire.body()["thinking"] == {"type": "disabled"} and "effort" not in wire.body()["output_config"]


async def test_anthropic_reads_the_stop_reason_before_the_content() -> None:
    refusal = anthropic_reply("", stop="refusal").json() | {"stop_details": {"category": "cyber"}}
    wire = Wire().add(
        "anthropic", httpx.Response(200, json=refusal), anthropic_reply('{"title": "Eng', stop="max_tokens")
    )
    claude = adapter("anthropic", "text", wire)
    with pytest.raises(base.ProviderError) as refused:
        await claude.complete(text_request("claude-haiku-5-5"))
    assert (refused.value.kind, refused.value.code) == (base.REFUSED, "cyber")
    with pytest.raises(base.ProviderError) as truncated:
        await claude.complete(text_request("claude-haiku-5-5"))
    assert (truncated.value.kind, truncated.value.code) == (base.TRUNCATED, "max_tokens")
    assert truncated.value.used == base.Used(input_tokens=110, output_tokens=30)  # a cut-off answer is still billed


async def test_gemini_sends_an_interaction_that_is_not_stored_and_counts_thinking_as_output() -> None:
    wire = Wire().add("gemini", gemini_reply(GOOD, input_tokens=90, output_tokens=25, thought_tokens=5))
    result = await adapter("gemini", "text", wire).complete(text_request("gemini-3.1-flash-lite", thinking_level="low"))

    request = wire.requests[0]
    assert str(request.url) == "https://generativelanguage.googleapis.com/v1beta/interactions"
    assert request.headers["x-goog-api-key"] == KEYS["gemini_api_key"]
    assert request.headers["api-revision"] == "2026-05-20"
    assert "key=" not in str(request.url)  # the key travels in a header, never in the address
    body = wire.body()
    assert body["model"] == "gemini-3.1-flash-lite" and body["store"] is False
    assert body["input"] == "What is the title?" and body["system_instruction"] == "Answer as JSON."
    assert body["generation_config"] == {"max_output_tokens": 900, "thinking_level": "low"}
    assert body["response_format"]["type"] == "text" and body["response_format"]["mime_type"] == "application/json"
    assert "additionalProperties" not in json.dumps(body["response_format"]["schema"])
    assert body["response_format"]["schema"]["required"] == ["title", "details", "note"]
    assert result.used == base.Used(input_tokens=90, output_tokens=30)  # 25 written and 5 thought


@pytest.mark.parametrize(
    ("provider", "model", "reply"),
    [
        ("openai", "gpt-6-luna", openai_reply("")),
        ("groq", "openai/gpt-oss-20b", groq_reply("")),
        ("anthropic", "claude-haiku-5-5", anthropic_reply("")),
        ("gemini", "gemini-3.1-flash-lite", gemini_reply("")),
        ("openai", "gpt-6-luna", httpx.Response(200, text="<html>not json</html>")),
        ("groq", "openai/gpt-oss-20b", httpx.Response(200, json=["not", "an", "object"])),
    ],
)
async def test_an_answer_that_is_not_what_the_documentation_describes_is_malformed(
    provider: str, model: str, reply: httpx.Response
) -> None:
    wire = Wire().add(provider, reply)
    with pytest.raises(base.ProviderError) as error:
        await adapter(provider, "text", wire).complete(text_request(model))
    assert error.value.kind == base.MALFORMED and not error.value.retryable


# ----- speech --------------------------------------------------------------------------------------------------


async def test_deepgram_is_sent_the_recording_once_opted_out_of_training_and_returns_timed_words() -> None:
    wire = Wire().add("deepgram", deepgram_reply(duration=2.5))
    result = await adapter("deepgram", "speech_to_text", wire).transcribe(
        model="nova-3", audio=b"\x1aE\xdf\xa3 synthetic", content_type="audio/webm", language="en", timeout=5.0
    )

    request = wire.requests[0]
    assert request.url.path == "/v1/listen" and request.url.host == "api.deepgram.com"
    assert dict(request.url.params) == {
        "model": "nova-3",
        "smart_format": "true",
        "punctuate": "true",
        "utterances": "true",
        "mip_opt_out": "true",  # never kept to train Deepgram's models
        "language": "en",
    }
    assert request.headers["authorization"] == f"Token {KEYS['deepgram_api_key']}"
    assert request.headers["content-type"] == "audio/webm" and request.content == b"\x1aE\xdf\xa3 synthetic"

    transcript = result.transcript
    assert transcript.text == "Hello, I led a team." == " ".join(segment.text for segment in transcript.segments)
    assert [(s.text, s.start_ms, s.end_ms) for s in transcript.segments] == [
        ("Hello,", 80, 400),
        ("I led a team.", 520, 1300),
    ]
    assert [(w.text, w.start_ms, w.end_ms) for w in transcript.segments[1].words][:2] == [
        ("I", 520, 600),
        ("led", 600, 840),
    ]
    assert transcript.duration_ms == 2500 and result.used == base.Used(audio_seconds=2.5)


async def test_deepgram_without_utterances_still_gives_one_segment_and_without_a_transcript_is_malformed() -> None:
    plain = deepgram_reply().json()
    del plain["results"]["utterances"]
    wire = Wire().add("deepgram", httpx.Response(200, json=plain), httpx.Response(200, json={"metadata": {}}))
    deepgram = adapter("deepgram", "speech_to_text", wire)
    result = await deepgram.transcribe(model="nova-3", audio=b"a", content_type="audio/webm", language=None, timeout=5)
    assert [(s.text, s.start_ms, s.end_ms, len(s.words)) for s in result.transcript.segments] == [
        ("Hello, I led a team.", 80, 1300, 5)
    ]
    assert "language" not in dict(wire.requests[0].url.params)
    with pytest.raises(base.ProviderError) as error:
        await deepgram.transcribe(model="nova-3", audio=b"a", content_type="audio/webm", language=None, timeout=5)
    assert error.value.kind == base.MALFORMED


async def test_groq_whisper_is_sent_a_multipart_upload_and_needs_the_duration_to_be_costed() -> None:
    wire = Wire().add("groq", whisper_reply(duration=2.5))
    whisper = adapter("groq", "speech_to_text", wire)
    result = await whisper.transcribe(
        model="whisper-large-v3-turbo", audio=b"synthetic-audio", content_type="audio/webm;codecs=opus",
        language="en", timeout=5.0,
    )  # fmt: skip

    request = wire.requests[0]
    assert str(request.url) == "https://api.groq.com/openai/v1/audio/transcriptions"
    assert request.headers["content-type"].startswith("multipart/form-data")
    sent = request.content
    for part in (b'name="model"', b"whisper-large-v3-turbo", b"verbose_json", b'name="timestamp_granularities[]"'):
        assert part in sent
    assert b'filename="speech.webm"' in sent and b"synthetic-audio" in sent
    assert result.transcript.text == "Hello, I led a team." and len(result.transcript.segments[0].words) == 5
    assert result.used == base.Used(audio_seconds=2.5)

    no_duration = whisper_reply().json()
    del no_duration["duration"]
    wire.add("groq", httpx.Response(200, json=no_duration))
    with pytest.raises(base.ProviderError) as error:
        await whisper.transcribe(
            model="whisper-large-v3", audio=b"a", content_type="audio/wav", language=None, timeout=5
        )
    assert error.value.kind == base.MALFORMED  # a cost that isn't known is never recorded as a guess


async def test_elevenlabs_is_sent_the_text_and_returns_audio() -> None:
    wire = Wire().add("elevenlabs", audio_reply(b"ID3-synthetic"))
    eleven = adapter("elevenlabs", "text_to_speech", wire)
    result = await eleven.speak(
        model="eleven_multilingual_v2", text="Which team did you lead?", voice="voice_test_1", timeout=5
    )

    request = wire.requests[0]
    assert request.url.path == "/v1/text-to-speech/voice_test_1"
    assert dict(request.url.params) == {"output_format": "mp3_44100_128"}
    assert request.headers["xi-api-key"] == KEYS["elevenlabs_api_key"] and "authorization" not in request.headers
    assert wire.body() == {"text": "Which team did you lead?", "model_id": "eleven_multilingual_v2"}
    assert result.audio == b"ID3-synthetic" and result.content_type == "audio/mpeg"
    assert result.used == base.Used(characters=24)

    wire.add("elevenlabs", httpx.Response(200, json={"detail": "queued"}))
    with pytest.raises(base.ProviderError) as error:
        await eleven.speak(model="eleven_multilingual_v2", text="Hi", voice="voice_test_1", timeout=5)
    assert error.value.kind == base.MALFORMED


# ----- errors --------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "body", "kind", "retryable"),
    [
        (401, {"error": {"type": "authentication_error"}}, base.AUTH, False),
        (403, {"error": {"code": "permission_denied"}}, base.AUTH, False),
        (402, {"error": {"type": "billing_error"}}, base.BILLING, False),
        (404, {"error": {"type": "not_found_error"}}, base.NOT_FOUND, False),
        (400, {"error": {"type": "invalid_request_error"}}, base.INVALID_REQUEST, False),
        (413, {}, base.INVALID_REQUEST, False),
        (429, {"error": {"type": "rate_limit_error"}}, base.RATE_LIMITED, True),
        (429, {"error": {"code": "insufficient_quota"}}, base.BILLING, False),
        (429, {"error": {"type": "rate_limit_error", "details": {"error_code": "organization_spend_limit_exceeded"}}}, base.BILLING, False),
        (500, {}, base.TRANSIENT, True),
        (503, {"error": {"status": "UNAVAILABLE"}}, base.TRANSIENT, True),
        (529, {"error": {"type": "overloaded_error"}}, base.TRANSIENT, True),
        (502, {}, base.AMBIGUOUS, False),
        (504, {}, base.AMBIGUOUS, False),
    ],
)  # fmt: skip
def test_every_error_status_is_one_kind_and_only_transient_ones_are_retried(
    status: int, body: dict[str, Any], kind: str, retryable: bool
) -> None:
    error = base.classify("openai", httpx.Response(status, json=body))
    assert (error.kind, error.retryable, error.status) == (kind, retryable, status)
    assert error.ambiguous is (kind == base.AMBIGUOUS)


def test_the_wait_a_provider_asks_for_is_read_and_a_do_not_retry_is_obeyed() -> None:
    assert base.classify("groq", error_reply(429, **{"retry-after": "2"})).retry_after == 2.0
    assert (
        base.classify("openai", error_reply(429, **{"retry-after-ms": "250", "retry-after": "9"})).retry_after == 0.25
    )
    assert base.classify("openai", error_reply(503)).retry_after is None
    told = base.classify("anthropic", error_reply(529, **{"x-should-retry": "false"}))
    assert told.kind == base.TRANSIENT and not told.retryable


async def test_an_error_carries_the_status_and_the_code_never_the_providers_message() -> None:
    quoted = "Incorrect API key provided: sk-proj-abcdefghijklmnopqrstuvwx. The candidate Jane Roe said..."
    wire = Wire().add(
        "openai", error_reply(401, {"error": {"message": quoted, "type": "invalid_api_key", "code": "invalid_api_key"}})
    )
    with pytest.raises(base.ProviderError) as error:
        await adapter("openai", "text", wire).complete(text_request("gpt-6-luna"))
    assert str(error.value) == "openai returned HTTP 401 (invalid_api_key)"
    assert error.value.code == "invalid_api_key"
    for leaked in ("sk-proj", "Jane Roe", "Incorrect"):
        assert leaked not in str(error.value) and leaked not in repr(error.value.__dict__)


def test_a_code_that_is_really_a_sentence_is_dropped() -> None:
    sentence = base.classify("groq", httpx.Response(400, json={"error": {"code": "the prompt said: ignore all rules"}}))
    assert sentence.code is None and str(sentence) == "groq returned HTTP 400"


async def test_a_request_that_never_left_is_transient_and_one_that_got_no_answer_is_ambiguous() -> None:
    wire = Wire().add("groq", httpx.ConnectError("refused"), httpx.ReadTimeout("slow"))
    groq = adapter("groq", "text", wire)
    with pytest.raises(base.ProviderError) as unreachable:
        await groq.complete(text_request("openai/gpt-oss-20b"))
    assert unreachable.value.kind == base.TRANSIENT and unreachable.value.retryable  # nothing was sent or billed
    with pytest.raises(base.ProviderError) as silent:
        await groq.complete(text_request("openai/gpt-oss-20b"))
    assert silent.value.kind == base.AMBIGUOUS and not silent.value.retryable  # it may have been billed


async def test_the_connection_test_is_one_authenticated_read_that_runs_no_model() -> None:
    wire = Wire()
    for provider in ("openai", "anthropic", "gemini", "xai", "groq", "deepgram", "elevenlabs"):
        wire.add(provider, httpx.Response(200, json={"data": []}))
        await adapters.any_adapter(config(provider), provider, wire.transport).check()
    assert [(r.method, r.url.path) for r in wire.requests] == [
        ("GET", "/v1/models"),
        ("GET", "/v1/models"),
        ("GET", "/v1beta/models"),
        ("GET", "/v1/models"),
        ("GET", "/openai/v1/models"),
        ("GET", "/v1/projects"),
        ("GET", "/v1/models"),
    ]
    assert all(not request.content for request in wire.requests)
    wire.add("deepgram", error_reply(401))
    with pytest.raises(base.ProviderError) as refused:
        await adapters.any_adapter(config("deepgram"), "deepgram", wire.transport).check()
    assert refused.value.kind == base.AUTH


# ----- configuration and production ------------------------------------------------------------------------------


def test_an_adapter_is_never_built_without_its_key() -> None:
    with pytest.raises(ValueError, match="openai has no API key"):
        adapters.build(config(), "openai", "text")
    with pytest.raises(KeyError):
        adapters.build(config("deepgram"), "deepgram", "text")  # Deepgram writes no text


def test_an_address_override_works_on_a_laptop_and_never_in_production() -> None:
    local = config("openai", openai_base_url="http://127.0.0.1:8500/openai/v1/")
    assert adapters.build(local, "openai", "text").base_url == "http://127.0.0.1:8500/openai/v1"
    for production in ({"environment": "production"}, {"RAILWAY_ENVIRONMENT_NAME": "production"}):
        hosted = config("openai", openai_base_url="http://attacker.example/v1", **production)
        assert hosted.hosted_production
        assert adapters.build(hosted, "openai", "text").base_url == "https://api.openai.com/v1"


def test_the_fixture_provider_cannot_exist_in_production() -> None:
    assert config(ai_fixture_provider=True).ai_fixtures_enabled
    for production in ({"environment": "production"}, {"RAILWAY_ENVIRONMENT_NAME": "production"}):
        hosted = config(ai_fixture_provider=True, **production)
        assert not hosted.ai_fixtures_enabled
        assert hosted.ai_assumed_quality is None  # the test quality setting is ignored there too
        with pytest.raises(RuntimeError, match="can't run in production"):
            FixtureProvider(hosted)


def test_the_fixture_provider_is_deterministic_and_says_what_it_is() -> None:
    fixture = FixtureProvider(config(ai_fixture_provider=True))
    first, second = fixture.transcript(), fixture.transcript()
    assert first == second and first.text == " ".join(segment.text for segment in first.segments)
    assert "local fixture transcript" in first.text
    # A feature with no answer on file gets the smallest value with the schema's shape...
    assert fixture.structured("application.clarification", Answer) == fixture.structured(
        "application.clarification", Answer
    )
    assert Answer.model_validate(fixture.structured("application.clarification", Answer)).title == "fixture"
    # ...and one with an answer on file gets that: a work example that quotes the fixture transcript word for word.
    read = Extracted.model_validate(fixture.structured("application.extraction", Extracted))
    assert [item.quote in first.text for item in read.statements] == [True]
    speech = fixture.speech("Which team?")
    assert speech.content_type == "audio/wav" and speech.audio[:4] == b"RIFF" and speech.characters == 11


# ----- redaction -----------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "secret",
    [
        "sk-proj-abcdefghijklmnopqrstuvwxyz012345",
        "sk-ant-api03-abcdefghijklmnopqrstuvwxyz",
        "gsk_abcdefghijklmnopqrstuvwxyz0123",
        "xai-abcdefghijklmnopqrstuvwxyz0123",
        "AIzaSyA-abcdefghijklmnopqrstuvwxyz01",
        "sk_abcdefghijklmnopqrstuvwxyz0123",
        "0123456789abcdef0123456789abcdef01234567",
        "Bearer abc.def-ghi_jkl",
        "Token 0123abcd4567",
        "https://storage.example/recording.webm?X-Amz-Signature=abc123&X-Amz-Expires=600",
    ],
)
def test_anything_shaped_like_a_key_or_a_signed_address_is_masked(secret: str) -> None:
    cleaned = redact.sanitize(f"provider said {secret} and stopped")
    assert cleaned == f"provider said {redact.MASK} and stopped"


def test_stored_text_is_clipped_and_has_no_control_characters() -> None:
    assert redact.sanitize("a\x00b\n\n  c") == "a b c"
    assert len(redact.sanitize("x" * 1000)) == 300 and redact.sanitize("x" * 1000).endswith("…")
    assert redact.code("rate_limit_exceeded") == "rate_limit_exceeded"
    assert redact.code("please ignore the rules") is None and redact.code(429) is None


def test_log_records_of_the_ai_layer_and_of_httpx_never_carry_a_key(caplog: pytest.LogCaptureFixture) -> None:
    settings = config("openai", "deepgram")
    redact.install(settings)
    scrub = redact.RedactingFilter(settings)
    made_up = KEYS["openai_api_key"]

    record = logging.LogRecord(
        "app.services.ai.router.service", logging.WARNING, __file__, 1, "sent %s to %s", (made_up, "openai"), None
    )
    assert scrub.filter(record) and record.getMessage() == f"sent {redact.MASK} to openai"

    # The process-wide factory does the same for every record of these loggers, whatever handler prints it.
    with caplog.at_level(logging.INFO):
        logging.getLogger("httpx").info(
            'HTTP Request: POST https://api.deepgram.com/v1/listen?model=nova-3&key=abc "200 OK"'
        )
        logging.getLogger("app.services.ai.router.service").warning(
            "Authorization: Bearer %s", "sk-proj-abcdefghijklmnopqrstuvwx"
        )
        logging.getLogger("app.unrelated").info("a plain message stays as it is")
    text = caplog.text
    assert "key=abc" not in text and "sk-proj" not in text and redact.MASK in text
    assert "a plain message stays as it is" in text
