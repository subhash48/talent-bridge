"""Text and structured output over each provider's documented API: OpenAI and xAI (Responses), Groq (chat
completions), Anthropic (Messages) and Google Gemini (Interactions).

Each request shape, header and answer field below was read from the provider's documentation on 2026-12-28
(docs/ai-router.md lists the pages). Every request asks the provider not to keep it where the API has a switch for
that (store: false), sends a cap on the answer, and sends no sampling parameter: several current models reject one.
"""

from typing import Any

import httpx

from app.services.ai.router.adapters.base import (
    MALFORMED,
    REFUSED,
    TRUNCATED,
    Adapter,
    ProviderError,
    TextRequest,
    TextResult,
    Used,
    as_int,
)


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


class OpenAIAdapter(Adapter):
    """POST /responses. developers.openai.com/api/reference/resources/responses/methods/create"""

    name = "openai"
    strict = True  # text.format takes "strict": true

    def body(self, request: TextRequest) -> dict[str, Any]:
        if request.schema is not None:
            text_format: dict[str, Any] = {"type": "json_schema", "name": request.schema_name, "schema": request.schema}
            if self.strict:
                text_format["strict"] = True
        else:
            text_format = {"type": "json_object"}
        return {
            "model": request.model,
            "input": [{"role": "system", "content": request.system}, {"role": "user", "content": request.prompt}],
            "max_output_tokens": request.max_output_tokens,
            "store": False,  # otherwise the response is kept for 30 days
            "text": {"format": text_format},
            **request.params,
        }

    async def complete(self, request: TextRequest) -> TextResult:
        data = await self.http.json(
            "POST",
            f"{self.base_url}/responses",
            headers=self.headers(),
            timeout=request.timeout,
            json=self.body(request),
        )
        usage = _dict(data.get("usage"))
        used = Used(input_tokens=as_int(usage.get("input_tokens")), output_tokens=as_int(usage.get("output_tokens")))
        status = data.get("status")
        if status == "incomplete":
            reason = _dict(data.get("incomplete_details")).get("reason")
            raise ProviderError(
                self.name, TRUNCATED, code=reason, used=used, detail="stopped before the answer was complete"
            )
        if status not in (None, "completed"):
            raise ProviderError(self.name, MALFORMED, code=status, used=used, detail="did not complete the answer")
        texts: list[str] = []
        for item in _list(data.get("output")):
            if _dict(item).get("type") != "message":
                continue
            for part in _list(item.get("content")):
                kind = _dict(part).get("type")
                if kind == "refusal":
                    raise ProviderError(self.name, REFUSED, used=used, detail="declined to answer")
                if kind == "output_text" and isinstance(part.get("text"), str):
                    texts.append(part["text"])
        if not "".join(texts).strip():
            raise ProviderError(self.name, MALFORMED, used=used, detail="returned no answer")
        return TextResult("".join(texts), used)


class XAIAdapter(OpenAIAdapter):
    """POST /responses on api.grok.com: the same shape, without "strict".
    docs.grok.com/developers/rest-api-reference/inference/responses"""

    name = "xai"
    strict = False


class GroqAdapter(Adapter):
    """POST /chat/completions. console.groq.com/docs/api-reference and /docs/structured-outputs"""

    name = "groq"

    def body(self, request: TextRequest) -> dict[str, Any]:
        if request.schema is not None:
            response_format: dict[str, Any] = {
                "type": "json_schema",
                "json_schema": {"name": request.schema_name, "strict": True, "schema": request.schema},
            }
        else:
            response_format = {"type": "json_object"}
        return {
            "model": request.model,
            "messages": [{"role": "system", "content": request.system}, {"role": "user", "content": request.prompt}],
            "max_completion_tokens": request.max_output_tokens,
            "response_format": response_format,
            **request.params,
        }

    async def complete(self, request: TextRequest) -> TextResult:
        data = await self.http.json(
            "POST",
            f"{self.base_url}/chat/completions",
            headers=self.headers(),
            timeout=request.timeout,
            json=self.body(request),
        )
        usage = _dict(data.get("usage"))
        used = Used(
            input_tokens=as_int(usage.get("prompt_tokens")), output_tokens=as_int(usage.get("completion_tokens"))
        )
        choices = _list(data.get("choices"))
        choice = _dict(choices[0]) if choices else {}
        text = _dict(choice.get("message")).get("content")
        if choice.get("finish_reason") == "length":
            raise ProviderError(
                self.name, TRUNCATED, code="length", used=used, detail="stopped before the answer was complete"
            )
        if not isinstance(text, str) or not text.strip():
            raise ProviderError(self.name, MALFORMED, used=used, detail="returned no answer")
        return TextResult(text, used)


class AnthropicAdapter(Adapter):
    """POST /messages. platform.claude.com/docs/en/api/messages and /build-with-claude/structured-outputs

    No temperature, top_p or top_k: this API version rejects them. No assistant prefill and no forced tool choice:
    the answer's shape comes from output_config.format. stop_reason is read before the content."""

    name = "anthropic"

    def __init__(
        self, *, api_key: str, base_url: str, version: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        super().__init__(api_key=api_key, base_url=base_url, transport=transport)
        self.version = version

    def headers(self) -> dict[str, str]:
        return {"x-api-key": self.api_key, "anthropic-version": self.version, "content-type": "application/json"}

    def body(self, request: TextRequest) -> dict[str, Any]:
        params = dict(request.params)
        output_config: dict[str, Any] = {}
        if "effort" in params:
            output_config["effort"] = params.pop("effort")
        if request.schema is not None:
            output_config["format"] = {"type": "json_schema", "schema": request.schema}
        body: dict[str, Any] = {
            "model": request.model,
            "max_tokens": request.max_output_tokens,
            "system": request.system,
            "messages": [{"role": "user", "content": request.prompt}],
            **params,
        }
        if output_config:
            body["output_config"] = output_config
        return body

    async def complete(self, request: TextRequest) -> TextResult:
        data = await self.http.json(
            "POST",
            f"{self.base_url}/messages",
            headers=self.headers(),
            timeout=request.timeout,
            json=self.body(request),
        )
        usage = _dict(data.get("usage"))
        cached = sum(
            as_int(usage.get(name)) or 0 for name in ("cache_creation_input_tokens", "cache_read_input_tokens")
        )
        input_tokens = as_int(usage.get("input_tokens"))
        used = Used(
            input_tokens=None if input_tokens is None else input_tokens + cached,
            output_tokens=as_int(usage.get("output_tokens")),
        )
        stop = data.get("stop_reason")
        if stop == "refusal":
            category = _dict(data.get("stop_details")).get("category")
            raise ProviderError(self.name, REFUSED, code=category, used=used, detail="declined to answer")
        if stop == "max_tokens":
            raise ProviderError(
                self.name, TRUNCATED, code="max_tokens", used=used, detail="stopped before the answer was complete"
            )
        text = "".join(
            block["text"]
            for block in _list(data.get("content"))
            if _dict(block).get("type") == "text" and isinstance(block.get("text"), str)
        )
        if not text.strip():
            raise ProviderError(self.name, MALFORMED, used=used, detail="returned no answer")
        return TextResult(text, used)


def _without_additional_properties(node: Any) -> Any:
    if isinstance(node, dict):
        return {
            key: _without_additional_properties(value) for key, value in node.items() if key != "additionalProperties"
        }
    if isinstance(node, list):
        return [_without_additional_properties(item) for item in node]
    return node


class GeminiAdapter(Adapter):
    """POST /interactions. aistudio.google.com/api-reference/interactions-api/create-interaction

    store: false, or the interaction is kept (55 days on the paid tier). Thought tokens are billed as output."""

    name = "gemini"

    def __init__(
        self, *, api_key: str, base_url: str, revision: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        super().__init__(api_key=api_key, base_url=base_url, transport=transport)
        self.revision = revision

    def headers(self) -> dict[str, str]:
        return {"x-goog-api-key": self.api_key, "Api-Revision": self.revision}

    def body(self, request: TextRequest) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": request.model,
            "input": request.prompt,
            "system_instruction": request.system,
            "generation_config": {"max_output_tokens": request.max_output_tokens, **request.params},
            "store": False,
        }
        if request.schema is not None:
            # The documented example's schema has no additionalProperties; the answer is validated afterwards anyway.
            body["response_format"] = {
                "type": "text",
                "mime_type": "application/json",
                "schema": _without_additional_properties(request.schema),
            }
        return body

    async def complete(self, request: TextRequest) -> TextResult:
        data = await self.http.json(
            "POST",
            f"{self.base_url}/interactions",
            headers=self.headers(),
            timeout=request.timeout,
            json=self.body(request),
        )
        usage = _dict(data.get("usage"))
        output, thought = as_int(usage.get("total_output_tokens")), as_int(usage.get("total_thought_tokens"))
        used = Used(
            input_tokens=as_int(usage.get("total_input_tokens")),
            output_tokens=None if output is None else output + (thought or 0),
        )
        status = data.get("status")
        if status not in (None, "completed"):
            raise ProviderError(self.name, MALFORMED, code=status, used=used, detail="did not complete the answer")
        text = "".join(
            part["text"]
            for step in _list(data.get("steps"))
            if _dict(step).get("type") == "model_output"
            for part in _list(step.get("content"))
            if _dict(part).get("type") == "text" and isinstance(part.get("text"), str)
        )
        if not text.strip():
            raise ProviderError(self.name, MALFORMED, used=used, detail="returned no answer")
        return TextResult(text, used)
