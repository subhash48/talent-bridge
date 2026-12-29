"""Whether a provider is worth asking right now, kept in memory per process.

- A key the provider refused (401/403), or a spend limit or empty balance on its side, pauses the provider for
  five minutes: the next requests go to the next route (or to the rules) without knocking on a closed door, and an
  auth failure is never retried in a loop. After the pause one request is let through; a manual connection test
  that succeeds lifts the pause at once.
- Three failures in a row that weren't the request's fault (5xx, timeouts, rate limits) pause it for a minute.

The last error is also written to ai_provider_status (ledger.save_status) for the admin page, sanitized: the
status and the provider's error code, never its message.

Outside production the test setting AI_TEST_PROVIDER_PAUSE_SECONDS replaces both pauses (the e2e stack sets 0).
"""

import time
from collections.abc import Callable
from dataclasses import dataclass

from app.services.ai.router.adapters.base import AMBIGUOUS, AUTH, BILLING, RATE_LIMITED, TRANSIENT, ProviderError

AUTH_PAUSE_SECONDS = 300.0
FAILURE_PAUSE_SECONDS = 60.0
FAILURES_BEFORE_PAUSE = 3
# How often a run of successes is written to ai_provider_status. Errors are written every time.
OK_WRITE_SECONDS = 300.0

REASONS = {
    AUTH: "Its key was refused. Check the key, then run the connection test.",
    BILLING: "Its account is out of credit or over its spend limit.",
}


@dataclass
class _Record:
    failures: int = 0
    paused_until: float = 0.0
    reason: str = ""
    ok_written: float = float("-inf")
    dirty: bool = False  # an error has been written since the last success was


class Health:
    def __init__(self, clock: Callable[[], float] = time.monotonic, pause_seconds: float | None = None) -> None:
        self._clock = clock
        self._pause = pause_seconds  # the test setting: both pauses last this long instead
        self._records: dict[str, _Record] = {}

    def _record(self, provider: str) -> _Record:
        return self._records.setdefault(provider, _Record())

    def blocked(self) -> dict[str, str]:
        """The providers that are paused now, and why."""
        now = self._clock()
        return {name: record.reason for name, record in self._records.items() if record.paused_until > now}

    def succeeded(self, provider: str) -> bool:
        """Note an answer. Returns whether it's time to write it to the database."""
        record, now = self._record(provider), self._clock()
        record.failures, record.paused_until, record.reason = 0, 0.0, ""
        due = record.dirty or now - record.ok_written >= OK_WRITE_SECONDS
        if due:
            record.ok_written, record.dirty = now, False
        return due

    def failed(self, provider: str, error: ProviderError) -> None:
        record, now = self._record(provider), self._clock()
        record.dirty = True
        if error.kind in (AUTH, BILLING):
            pause = AUTH_PAUSE_SECONDS if self._pause is None else self._pause
            record.paused_until, record.reason = now + pause, REASONS[error.kind]
        elif error.kind in (TRANSIENT, RATE_LIMITED, AMBIGUOUS):
            record.failures += 1
            if record.failures >= FAILURES_BEFORE_PAUSE:
                record.paused_until = now + (FAILURE_PAUSE_SECONDS if self._pause is None else self._pause)
                record.reason = "It failed several times in a row and is paused for a minute."

    def clear(self, provider: str) -> None:
        self._records.pop(provider, None)
