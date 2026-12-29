"""What every provider adapter shares: one HTTP call, one error taxonomy, and the shapes they return.

An adapter turns a request into the provider's documented wire format and its answer back into text, a transcript
or audio, with what the provider said it used. It decides nothing: no retries, no fallback, no budget. Those are
the service's, which reads ProviderError.kind to choose.

Errors carry the HTTP status and the provider's machine-readable code only. A provider's error message can quote
the request or part of a key, so it's never read, logged or stored.
"""

from dataclasses import dataclass, field
from typing import Any

import httpx

from app.services.ai.client import AIProviderError
from app.services.ai.router import redact
from app.services.ai.router.contract import Transcript

# ProviderError.kind
AUTH = "auth"  # 401/403: the key was refused. Never retried; the provider is paused.
BILLING = "billing"  # 402, or a 429 that is a spend limit or an exhausted balance or quota. Never retried.
RATE_LIMITED = "rate_limited"  # 429: retried after the wait the provider asks for
TRANSIENT = "transient"  # 500/503/529, or the request never reached the provider: retried, and not billed
AMBIGUOUS = "ambiguous"  # a timeout or a gateway error: the provider may have done the work and billed it
INVALID_REQUEST = "invalid_request"  # 400/413/422: the same request would fail again
NOT_FOUND = "not_found"  # 404: the model or the voice isn't available to this key
REFUSED = "refused"  # the model declined to answer
TRUNCATED = "truncated"  # the answer hit its cap before it was complete
MALFORMED = "malformed"  # a 2xx answer that isn't what the documentation describes

RETRYABLE = frozenset({RATE_LIMITED, TRANSIENT})
# 429 codes that mean "stop", not "slow down" (OpenAI's and Anthropic's spend limits, Gemini's daily quota).
BILLING_CODES = frozenset(
    {
        "credit_balance_exhausted",
        "organization_spend_limit_exceeded",
        "project_spend_limit_exceeded",
        "api_key_spend_limit_exceeded",
        "organization_usage_limit_exceeded",
        "enforced_spend_limit_reached",
        "insufficient_quota",
        "quota_exceeded",
    }
)


class ProviderError(AIProviderError):
    """A provider failed. kind says what the router may do next; billed says whether to count the request's cost."""

    def __init__(
        self,
        provider: str,
        kind: str,
        *,
        status: int | None = None,
        code: str | None = None,
        retry_after: float | None = None,
        retryable: bool | None = None,
        used: "Used | None" = None,
        detail: str = "",
    ) -> None:
        self.provider, self.kind, self.status = provider, kind, status
        self.code = redact.code(code)
        self.retry_after = retry_after
        self.retryable = kind in RETRYABLE if retryable is None else retryable
        self.used = used  # what a 2xx answer reported using, when the answer itself was unusable
        what = f"returned HTTP {status}" if status is not None else detail or f"failed ({kind})"
        super().__init__(f"{provider} {what}" + (f" ({self.code})" if self.code else ""))

    @property
    def ambiguous(self) -> bool:
        return self.kind == AMBIGUOUS


@dataclass(frozen=True)
class Used:
    """What a provider reported using for one answer (costs.Used with what the adapter could read)."""

    input_tokens: int | None = None
    output_tokens: int | None = None
    audio_seconds: float | None = None
    characters: int | None = None


@dataclass(frozen=True)
class TextRequest:
    model: str
    system: str
    prompt: str
    max_output_tokens: int
    timeout: float
    # A JSON schema the answer must match, already in the strict form (schema.strict), or None for "a JSON object".
    schema: dict[str, Any] | None = None
    schema_name: str = "answer"
    params: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class TextResult:
    text: str
    used: Used


@dataclass(frozen=True)
class TranscriptResult:
    transcript: Transcript
    used: Used


@dataclass(frozen=True)
class SpeechResult:
    audio: bytes
    content_type: str
    used: Used


def _codes(body: Any) -> list[str]:
    """Every machine-readable code a provider's error body carries, most specific first. Never its message."""
    if not isinstance(body, dict):
        return []
    found: list[Any] = []
    error = body.get("error")
    if isinstance(error, dict):
        details = error.get("details")
        if isinstance(details, dict):
            found.append(details.get("error_code"))
        found += [error.get("code"), error.get("type"), error.get("status")]
    detail = body.get("detail")
    if isinstance(detail, dict):
        found += [detail.get("code"), detail.get("status"), detail.get("type")]
    found += [body.get("code"), body.get("err_code"), body.get("type")]
    return [value for value in (redact.code(item) for item in found) if value]


def _retry_after(headers: httpx.Headers) -> float | None:
    for name, scale in (("retry-after-ms", 1000.0), ("retry-after", 1.0)):
        try:
            return max(float(headers[name]) / scale, 0.0)
        except (KeyError, ValueError):
            continue
    return None


def classify(provider: str, response: httpx.Response) -> ProviderError:
    """The error an HTTP answer of 400 or above is."""
    status = response.status_code
    try:
        codes = _codes(response.json())
    except ValueError:
        codes = []
    code = codes[0] if codes else None
    if status in (401, 403):
        kind = AUTH
    elif status == 402:
        kind = BILLING
    elif status == 404:
        kind = NOT_FOUND
    elif status == 429:
        kind = BILLING if BILLING_CODES.intersection(codes) else RATE_LIMITED
    elif status in (408, 409, 498, 500, 503, 529):
        kind = TRANSIENT
    elif status in (499, 502, 504):
        kind = AMBIGUOUS
    elif status >= 500:
        kind = TRANSIENT
    else:
        kind = INVALID_REQUEST
    told_not_to = response.headers.get("x-should-retry", "").lower() == "false"
    return ProviderError(
        provider,
        kind,
        status=status,
        code=code,
        retry_after=_retry_after(response.headers),
        retryable=False if told_not_to else None,
    )


class Http:
    """One provider's HTTP calls. A new client per request, as LLMProvider does: nothing is pooled or kept."""

    def __init__(self, provider: str, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.provider = provider
        self._transport = transport

    async def send(
        self, method: str, url: str, *, headers: dict[str, str], timeout: float, **kwargs: Any
    ) -> httpx.Response:
        try:
            async with httpx.AsyncClient(timeout=timeout, transport=self._transport) as client:
                response = await client.request(method, url, headers=headers, **kwargs)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout, httpx.UnsupportedProtocol) as exc:
            # Nothing was sent, so nothing was billed.
            raise ProviderError(
                self.provider, TRANSIENT, detail=f"could not be reached ({exc.__class__.__name__})"
            ) from exc
        except httpx.HTTPError as exc:
            # Sent, then no answer: the provider may have done the work.
            raise ProviderError(self.provider, AMBIGUOUS, detail=f"did not answer ({exc.__class__.__name__})") from exc
        if response.status_code >= 400:
            raise classify(self.provider, response)
        return response

    async def json(
        self, method: str, url: str, *, headers: dict[str, str], timeout: float, **kwargs: Any
    ) -> dict[str, Any]:
        response = await self.send(method, url, headers=headers, timeout=timeout, **kwargs)
        try:
            data = response.json()
        except ValueError as exc:
            raise ProviderError(self.provider, MALFORMED, detail="returned a non-JSON answer") from exc
        if not isinstance(data, dict):
            raise ProviderError(self.provider, MALFORMED, detail="returned an unexpected answer")
        return data


def as_int(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None


class Adapter:
    """A provider. Subclasses add complete(), transcribe() or speak()."""

    name: str

    def __init__(self, *, api_key: str, base_url: str, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.http = Http(self.name, transport)

    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.api_key}"}

    connection_path = "/models"

    async def check(self, timeout: float = 10.0) -> None:
        """The manual connection test: one authenticated read that runs no model. Raises ProviderError."""
        await self.http.send("GET", f"{self.base_url}{self.connection_path}", headers=self.headers(), timeout=timeout)
