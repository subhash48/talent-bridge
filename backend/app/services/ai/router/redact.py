"""Keeping keys and people's data out of logs, errors and stored reasons.

Three rules the router follows everywhere:

- An error from a provider is reported as its HTTP status and its machine-readable code, never its message: a
  message can quote the request (a résumé, a transcript) or part of a key.
- Anything stored or shown (ai_provider_status.last_error, ai_reservations.reason, the admin page) goes through
  sanitize(), which masks whatever looks like a key, a token or a signed address and clips the rest.
- Every log record of the AI layer and of httpx passes RedactingFilter, which masks the configured keys themselves
  and anything key-shaped, so a mistake elsewhere still can't print one.
"""

import logging
import re

from app.core.config import Settings

MASK = "[redacted]"
CODE = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")
_SECRET_SHAPES = re.compile(
    r"""(?x)
    \bsk-[A-Za-z0-9_-]{16,}            # OpenAI, Anthropic (sk-ant-...)
    | \bsk_[A-Za-z0-9]{16,}            # ElevenLabs
    | \bgsk_[A-Za-z0-9]{16,}           # Groq
    | \bxai-[A-Za-z0-9]{16,}           # xAI
    | \bAIza[0-9A-Za-z_-]{20,}         # Google
    | \b(?:Bearer|Token)\s+[A-Za-z0-9._~+/=-]{8,}
    | \b[A-Fa-f0-9]{32,}\b             # Deepgram keys are bare hex
    | \beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}   # a JWT
    | https?://[^\s"'<>]+\?[^\s"'<>]+  # an address with a query string (a signed URL)
    """
)
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_KEY_SETTINGS = (
    "groq_api_key",
    "gemini_api_key",
    "openai_api_key",
    "anthropic_api_key",
    "xai_api_key",
    "deepgram_api_key",
    "elevenlabs_api_key",
)


def code(value: object) -> str | None:
    """A provider's error code if it is one: a short identifier, never a sentence."""
    return value if isinstance(value, str) and CODE.match(value) else None


def sanitize(text: object, limit: int = 300) -> str:
    """Text safe to store or show: key-shaped runs masked, control characters gone, whitespace collapsed, clipped."""
    cleaned = _SECRET_SHAPES.sub(MASK, _CONTROL.sub(" ", str(text)))
    cleaned = " ".join(cleaned.split())
    return cleaned if len(cleaned) <= limit else cleaned[: limit - 1].rstrip() + "…"


class RedactingFilter(logging.Filter):
    """Masks the deployment's own provider keys, and anything shaped like one, in a log record."""

    def __init__(self, config: Settings) -> None:
        super().__init__()
        self._config = config

    def _secrets(self) -> list[str]:
        values = []
        for name in _KEY_SETTINGS:
            secret = getattr(self._config, name, None)
            if secret is not None and len(secret.get_secret_value()) >= 6:
                values.append(secret.get_secret_value())
        return values

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except (TypeError, ValueError):  # a record whose arguments don't fit its message: the handler's to report
            return True
        cleaned = message
        for secret in self._secrets():
            cleaned = cleaned.replace(secret, MASK)
        cleaned = _SECRET_SHAPES.sub(MASK, cleaned)
        if cleaned != message:
            record.msg, record.args = cleaned, None
        return True


_LOGGERS = ("app.services.ai", "app.billing.metering", "app.api.admin_ai", "app.db.ai_router", "httpx", "httpcore")
_installed = False


def install(config: Settings) -> None:
    """Redact every log record of the AI layer and of httpx (which logs each request's address) as it's made.

    A record factory, not a logger filter: a filter on a logger doesn't see its children's records, and handlers
    differ between uvicorn, pytest and the command line. Installed once per process."""
    global _installed
    if _installed:
        return
    _installed = True
    redactor = RedactingFilter(config)
    previous = logging.getLogRecordFactory()

    def factory(*args: object, **kwargs: object) -> logging.LogRecord:
        record = previous(*args, **kwargs)
        if record.name.startswith(_LOGGERS):
            redactor.filter(record)
        return record

    logging.setLogRecordFactory(factory)
