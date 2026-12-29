"""The model router's contract: what the rest of the backend asks of it, and what it answers.

Anything that needs a model for a classified task (an application recording turned into text, typed details read out
of a transcript, a clarifying question, a statement mapped to a job's criteria, a question read aloud) asks the
router. The router decides, on the server, which provider and model may do it for whoever pays, reserves the spend
before it sends anything, validates what comes back and says plainly when nothing could be used. A caller never
names a provider, a model or a price, and never sees a key.

Three rules every caller can rely on:

- An answer is never invented. When no route qualifies, or the provider fails, or what it returned doesn't validate,
  the result is `unavailable` with a code and a plain reason, and the caller offers the manual way (typing the
  answer, filling the fields in, reviewing by hand).
- One `idempotency_key` is sent to a provider at most once. A repeat while the first is still running is refused
  as `in_progress`, and a repeat after it settled as `duplicate`; neither is charged. The router keeps no payloads,
  so the caller stores what it was given under its own state and never asks twice for the same piece of work. A
  genuinely new attempt (after a failure) carries a new key.
- What the caller passes (a transcript, a résumé, an answer) is data. It is fenced as untrusted before it reaches a
  model (services/ai/untrusted.py) and never appears in a log, an error, usage records or telemetry.
"""

from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal, Protocol
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession


class Task(StrEnum):
    """What kind of work a request is. A route is chosen per task, never per caller."""

    TRANSCRIPTION = "transcription"
    STRUCTURED_EXTRACTION = "structured_extraction"
    CLARIFICATION = "clarification"
    EVIDENCE_MAPPING = "evidence_mapping"
    SUMMARIZATION = "summarization"
    JOB_WRITING = "job_writing"
    ASSISTANT = "assistant"
    INTENT = "intent"
    SPEECH_OUTPUT = "speech_output"


class Payer(StrEnum):
    """Whose budget a request comes out of (billing/catalog.py, AIAction.payer).

    ACCOUNT: the credits of the account that asked, within its plan. PLATFORM: Hirvello's own budget, with no plan
    checked and nobody's credits spent. Applying for a job is always PLATFORM: a candidate never pays to apply.
    """

    ACCOUNT = "account"
    PLATFORM = "platform"


@dataclass(frozen=True)
class RouteContext:
    """Who is asking, for what, and the key that makes a repeat safe.

    `feature` is the AI action in the billing catalog ("application.transcription"); the task and the payer follow
    from it, and the router refuses a `task` that disagrees. `company_id` is the workspace the work belongs to (the
    job's employer) and `user_id` whoever is signed in; both are resolved by the route from the session, never taken
    from the request body. `subject` is an opaque label for usage records ("application_draft:<uuid>"), never content.
    """

    task: Task
    feature: str
    idempotency_key: str
    user_id: UUID | None = None
    company_id: UUID | None = None
    subject: str | None = None
    # Carries an applicant's own words or documents: only providers approved for candidate data may receive it.
    candidate_data: bool = True


@dataclass(frozen=True)
class Word:
    text: str
    start_ms: int
    end_ms: int


@dataclass(frozen=True)
class Segment:
    """A stretch of speech with where it sits in the recording. `words` when the provider times each word."""

    text: str
    start_ms: int
    end_ms: int
    words: tuple[Word, ...] = ()


@dataclass(frozen=True)
class Transcript:
    """`text` is exactly the segments' texts joined by single spaces, so a character span in it maps to a time."""

    text: str
    segments: tuple[Segment, ...]
    duration_ms: int | None = None
    language: str | None = None


@dataclass(frozen=True)
class Speech:
    audio: bytes
    content_type: str
    characters: int


# "ai": a hosted model produced it. "fixture": a local deterministic stand-in did (development and tests only,
# never production), and whatever shows it says so. "unavailable": nothing produced it; `value` is None.
Source = Literal["ai", "fixture", "unavailable"]

# Why a result is unavailable. The website words these; `reason` is the sanitized detail for an admin.
NOT_CONFIGURED = "not_configured"  # no provider for this task has a key, or the task is switched off
NO_ROUTE = "no_route"  # providers exist, but none qualifies (data policy, plan, quality, limits)
OVER_BUDGET = "over_budget"  # the payer's budget for the period can't cover the worst case
PROVIDER_FAILED = "provider_failed"  # every permitted route failed or timed out
INVALID_OUTPUT = "invalid_output"  # a model answered, but not with something that validates
CANCELLED = "cancelled"
IN_PROGRESS = "in_progress"  # the same idempotency key is already running
DUPLICATE = "duplicate"  # the same idempotency key already settled; the first caller holds its result


@dataclass(frozen=True)
class Routed[Result]:
    """What a routed request produced, and what produced it. `value` is None exactly when `source` is unavailable."""

    value: Result | None
    source: Source
    provider: str | None = None
    model: str | None = None
    code: str | None = None
    reason: str = ""
    # Structured results only: claims the caller's `check` removed because nothing in the source supported them.
    unsupported: int = 0

    @property
    def ok(self) -> bool:
        return self.value is not None


def unavailable[Result](code: str, reason: str) -> Routed[Result]:
    return Routed(value=None, source="unavailable", code=code, reason=reason)


class ModelRouter(Protocol):
    """The router as callers see it. services/ai/router/__init__.py says which implementation is in use."""

    def available(self, task: Task) -> bool:
        """Whether any enabled, configured route exists for the task (configuration only: no budget, no network).
        The website uses it to offer the manual way first when the answer is no."""
        ...

    async def transcribe(
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        audio: bytes,
        content_type: str,
        duration_ms: int | None = None,
        language: str | None = None,
    ) -> Routed[Transcript]:
        """Speech to text with timestamps. `audio` is the recording's sound alone (the browser records it beside the
        picture), already checked for type, size and length by the caller."""
        ...

    async def structured[Model: BaseModel](
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        system: str,
        prompt: str,
        schema: type[Model],
        check: Callable[[Model], Model] | None = None,
        max_output_tokens: int = 1500,
    ) -> Routed[Model]:
        """A typed answer. The model's reply is parsed and validated against `schema`; `check` then verifies it
        against the source (citations, quotes) and returns it with anything unsupported removed, or raises
        structured.Rejected to refuse the lot. The caller fences untrusted text in `prompt` itself."""
        ...

    async def speak(
        self, session: AsyncSession, context: RouteContext, *, text: str, voice: str | None = None
    ) -> Routed[Speech]:
        """Text read aloud (a clarifying question, for someone who prefers to listen). Optional everywhere: when it
        is unavailable the question is simply shown."""
        ...
