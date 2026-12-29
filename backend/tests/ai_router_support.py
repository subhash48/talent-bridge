"""Stand-ins for the model router's tests: settings with made-up keys, and a wire that answers in each provider's
documented shape and records what was sent to whom.

THESE ARE FIXTURES, NOT LIVE ANSWERS. The response bodies below follow the examples in the providers' documentation
as read on 2026-12-28 (docs/ai-router.md lists the pages). A test that passes against them shows the adapters read
the documented shape; it says nothing about a real provider, which only a live test with real credentials can.
"""

import inspect
import json
from collections import defaultdict
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.core.config import Settings

# Made-up values in the shape of nothing real: no provider issues a key like these.
KEYS = {
    "openai_api_key": "test-openai-key-000000000000",
    "anthropic_api_key": "test-anthropic-key-000000000000",
    "gemini_api_key": "test-gemini-key-000000000000",
    "xai_api_key": "test-xai-key-000000000000",
    "groq_api_key": "test-groq-key-000000000000",
    "deepgram_api_key": "test-deepgram-key-000000000000",
    "elevenlabs_api_key": "test-elevenlabs-key-000000000000",
}
HOSTS = {
    "api.openai.com": "openai",
    "api.anthropic.com": "anthropic",
    "generativelanguage.googleapis.com": "gemini",
    "api.grok.com": "xai",
    "api.groq.com": "groq",
    "api.deepgram.com": "deepgram",
    "api.elevenlabs.io": "elevenlabs",
}
ALL = tuple(HOSTS.values())


def config(*providers: str, **overrides: Any) -> Settings:
    """Settings for a test: the named providers have keys and are approved for candidate data, there's a platform
    budget, and unmeasured routes are assumed good enough (the test setting production ignores)."""
    values: dict[str, Any] = {
        "environment": "test",
        "ai_provider": "mock",
        "ai_candidate_data_providers": list(providers),
        "ai_platform_budget_usd": "5",
        "ai_test_assumed_quality": 0.9,
        "elevenlabs_voice_id": "voice_test_1",
        **{f"{name}_api_key": KEYS[f"{name}_api_key"] for name in providers},
    }
    values.update(overrides)
    for name in ALL:  # a key in the developer's own environment never reaches a test
        values.setdefault(f"{name}_api_key", None)
    return Settings(_env_file=None, **values)


Reply = httpx.Response | Exception | Callable[[httpx.Request], httpx.Response | Awaitable[httpx.Response]]


class Wire:
    """Every provider at once. add() queues replies per provider (the last one repeats); requests keeps what was
    sent, in order, so a test can assert where data went and where it didn't."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self._queue: dict[str, list[Reply]] = defaultdict(list)
        self._repeating: set[str] = set()  # providers whose last reply has been served and is repeating

    def add(self, provider: str, *replies: Reply) -> "Wire":
        if provider in self._repeating:  # new replies take over from the one that was repeating
            self._queue[provider].clear()
            self._repeating.discard(provider)
        self._queue[provider].extend(replies)
        return self

    async def _handle(self, request: httpx.Request) -> httpx.Response:
        provider = HOSTS[request.url.host]
        self.requests.append(request)
        queue = self._queue[provider]
        if not queue:
            return httpx.Response(500, json={"error": {"type": "api_error", "message": "nothing queued"}})
        if len(queue) > 1:
            reply = queue.pop(0)
        else:
            reply = queue[0]
            self._repeating.add(provider)
        if isinstance(reply, Exception):
            raise reply
        if not callable(reply):
            return reply
        answer = reply(request)  # a function may wait first: a provider that is slow to answer
        return await answer if inspect.isawaitable(answer) else answer

    @property
    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self._handle)

    def sent(self, provider: str | None = None) -> list[httpx.Request]:
        return [r for r in self.requests if provider is None or HOSTS[r.url.host] == provider]

    def providers(self) -> list[str]:
        return [HOSTS[r.url.host] for r in self.requests]

    def body(self, index: int = -1) -> dict[str, Any]:
        return json.loads(self.requests[index].content)


def openai_reply(answer: Any, *, input_tokens: int = 120, output_tokens: int = 40) -> httpx.Response:
    """POST /v1/responses, completed. Fixture in the documented shape."""
    text = answer if isinstance(answer, str) else json.dumps(answer)
    return httpx.Response(
        200,
        json={
            "id": "resp_fixture",
            "object": "response",
            "status": "completed",
            "incomplete_details": None,
            "output": [
                {"type": "reasoning", "id": "rs_fixture", "summary": []},
                {
                    "type": "message",
                    "status": "completed",
                    "role": "assistant",
                    "content": [{"type": "output_text", "text": text, "annotations": []}],
                },
            ],
            "usage": {
                "input_tokens": input_tokens,
                "input_tokens_details": {"cached_tokens": 0},
                "output_tokens": output_tokens,
                "output_tokens_details": {"reasoning_tokens": 0},
                "total_tokens": input_tokens + output_tokens,
            },
            "store": False,
        },
    )


def anthropic_reply(
    answer: Any, *, input_tokens: int = 110, output_tokens: int = 30, stop: str = "end_turn"
) -> httpx.Response:
    """POST /v1/messages. Fixture in the documented shape."""
    text = answer if isinstance(answer, str) else json.dumps(answer)
    return httpx.Response(
        200,
        json={
            "id": "msg_fixture",
            "type": "message",
            "role": "assistant",
            "model": "claude-haiku-5-5",
            "content": [{"type": "text", "text": text}],
            "stop_reason": stop,
            "stop_sequence": None,
            "usage": {"input_tokens": input_tokens, "output_tokens": output_tokens},
        },
    )


def groq_reply(
    answer: Any, *, input_tokens: int = 100, output_tokens: int = 20, finish: str = "stop"
) -> httpx.Response:
    """POST /openai/v1/chat/completions. Fixture in the documented shape."""
    text = answer if isinstance(answer, str) else json.dumps(answer)
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-fixture",
            "object": "chat.completion",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": finish}],
            "usage": {
                "prompt_tokens": input_tokens,
                "completion_tokens": output_tokens,
                "total_tokens": input_tokens + output_tokens,
            },
        },
    )


def gemini_reply(
    answer: Any, *, input_tokens: int = 90, output_tokens: int = 25, thought_tokens: int = 5
) -> httpx.Response:
    """POST /v1beta/interactions. Fixture in the documented shape."""
    text = answer if isinstance(answer, str) else json.dumps(answer)
    return httpx.Response(
        200,
        json={
            "id": "interaction_fixture",
            "status": "completed",
            "steps": [
                {"type": "thought", "summary": []},
                {"type": "model_output", "content": [{"type": "text", "text": text}]},
            ],
            "usage": {
                "total_input_tokens": input_tokens,
                "total_output_tokens": output_tokens,
                "total_thought_tokens": thought_tokens,
                "total_tokens": input_tokens + output_tokens + thought_tokens,
            },
        },
    )


WORDS = [("Hello,", 0.08, 0.40), ("I", 0.52, 0.60), ("led", 0.60, 0.84), ("a", 0.84, 0.90), ("team.", 0.90, 1.30)]


def deepgram_reply(duration: float = 2.5) -> httpx.Response:
    """POST /v1/listen with utterances. Fixture in the documented shape: two utterances with word timings."""

    def words(items: list[tuple[str, float, float]]) -> list[dict[str, Any]]:
        return [
            {
                "word": text.strip(".,").lower(),
                "start": start,
                "end": end,
                "confidence": 0.99,
                "punctuated_word": text,
            }
            for text, start, end in items
        ]

    return httpx.Response(
        200,
        json={
            "metadata": {"request_id": "fixture", "duration": duration, "channels": 1},
            "results": {
                "channels": [
                    {
                        "alternatives": [
                            {"transcript": "Hello, I led a team.", "confidence": 0.99, "words": words(WORDS)}
                        ]
                    }
                ],
                "utterances": [
                    {"start": 0.08, "end": 0.40, "transcript": "Hello,", "words": words(WORDS[:1])},
                    {"start": 0.52, "end": 1.30, "transcript": "I led a team.", "words": words(WORDS[1:])},
                ],
            },
        },
    )


def whisper_reply(duration: float = 2.5) -> httpx.Response:
    """POST /openai/v1/audio/transcriptions, verbose_json. Fixture in the documented shape."""
    return httpx.Response(
        200,
        json={
            "task": "transcribe",
            "language": "english",
            "duration": duration,
            "text": " Hello, I led a team.",
            "segments": [{"id": 0, "start": 0.0, "end": 1.4, "text": " Hello, I led a team."}],
            "words": [{"word": text, "start": start, "end": end} for text, start, end in WORDS],
        },
    )


def audio_reply(content: bytes = b"ID3fixture-audio") -> httpx.Response:
    """POST /v1/text-to-speech/{voice}: the audio itself."""
    return httpx.Response(200, content=content, headers={"content-type": "audio/mpeg"})


def error_reply(status: int, body: dict[str, Any] | None = None, **headers: str) -> httpx.Response:
    return httpx.Response(
        status, json=body or {"error": {"type": "api_error", "message": "see the code"}}, headers=headers
    )
