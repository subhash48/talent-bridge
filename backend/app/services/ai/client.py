"""Provider-neutral AI interface and provider selection.

Call sites never name a vendor. AI_PROVIDER picks the implementation: mock (default, offline), one
provider's model, or auto (the model router chooses per request: services/ai/router). Whatever isn't
configured, the mock provider answers, so development and the demo always work.
"""

import logging
import re
from abc import ABC, abstractmethod
from functools import cache
from typing import TYPE_CHECKING

from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.schemas.ai import AskContent, DraftContent, DraftPurpose
from app.schemas.demo import JobPostingBrief, JobPostingContent
from app.schemas.portal import AssistContent, PrepContent
from app.services.ai.context import CandidateContext
from app.services.ai.portal_context import PortalContext

if TYPE_CHECKING:
    from app.schemas.assistant import AssistantIntent

logger = logging.getLogger(__name__)

_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")


class AIProviderError(Exception):
    """The provider failed or returned something unusable."""


class AIProvider(ABC):
    name: str
    model: str

    @abstractmethod
    async def ask_candidate(self, context: CandidateContext, question: str) -> AskContent:
        """Answer a recruiter's question about one application, citing the parts of the record used."""

    @abstractmethod
    async def draft_message(
        self, context: CandidateContext, purpose: DraftPurpose, instructions: str | None = None
    ) -> DraftContent:
        """A message draft for the recruiter to edit and send themselves."""

    # The candidate assistant. It gets a PortalContext, never a CandidateContext, so it can only
    # ever see what the candidate can. A provider without it falls back to the mock provider.

    async def assist_candidate(self, context: PortalContext, question: str) -> AssistContent:
        """Answer the candidate's own question about their application and interviews."""
        raise AIProviderError(f"{self.name} has no candidate assistant")

    async def prepare_candidate(self, context: PortalContext) -> PrepContent:
        """Interview preparation for the candidate's next interview."""
        raise AIProviderError(f"{self.name} has no candidate assistant")

    async def mock_interview_feedback(self, context: PortalContext, question: str, answer: str) -> AssistContent:
        """Coaching on one practice answer: a few short points, never a score or a prediction."""
        raise AIProviderError(f"{self.name} has no candidate assistant")

    # The AI job writer, for the development-only demo jobs. It only ever drafts: the recruiter
    # reviews, edits and publishes. A provider without it falls back to the mock provider.

    async def write_job_posting(self, brief: JobPostingBrief, organization: str, overview: str) -> JobPostingContent:
        """A job posting drafted from the recruiter's brief and the company overview, and nothing else."""
        raise AIProviderError(f"{self.name} has no job writer")

    async def understand_request(self, text: str, context: str) -> "AssistantIntent":
        """The recruiter's request as a structured action. Never executes anything."""
        raise AIProviderError(f"{self.name} has no intent understanding")

    # Structured output for the features built on services/ai/structured.py. Hosted models answer; the mock
    # provider doesn't, and those features use their own rule-based answer instead.

    @property
    def supports_structured(self) -> bool:
        return False

    async def complete_json(self, system: str, prompt: str) -> str:
        """One system + user turn; the model's text, which should be a single JSON object."""
        raise AIProviderError(f"{self.name} has no structured output")

    def parse_json[Model: BaseModel](self, text: str, model: type[Model]) -> Model:
        """The answer validated against model, with any Markdown code fence around it removed."""
        try:
            return model.model_validate_json(_FENCE.sub("", text.strip()))
        except ValidationError as exc:
            raise AIProviderError(f"{self.name} returned an unexpected response shape") from exc

    @property
    def can_transcribe(self) -> bool:
        return False

    async def transcribe(self, audio: bytes, content_type: str, vocabulary: str = "") -> str:
        """Speech to text for the recruiter assistant's voice input. The audio is never stored.
        vocabulary: names and titles the recruiter may say, so they're spelled as in the pipeline."""
        raise AIProviderError(f"{self.name} has no speech transcription")


@cache
def _warn_once(message: str) -> None:
    logger.warning(message)


def get_ai_provider() -> AIProvider:
    """The provider behind the existing AI features, from AI_PROVIDER (docs/ai-router.md):

    - mock (the default): the offline rules.
    - groq, gemini, openai, anthropic or xai: that provider's *_MODEL for every feature. Its key must be set, and
      openai, anthropic and xai must also be approved for candidate data (AI_CANDIDATE_DATA_PROVIDERS).
    - auto: the model router picks a model per request. It needs a spend cap (AI_SPEND_CAP_USD).

    Whatever isn't ready falls back to the mock provider with one warning, so the app always answers.
    """
    from app.services.ai.fallback import MockProvider

    choice = settings.ai_provider
    if choice == "mock":
        return MockProvider()
    from app.core.config import AI_PROVIDER_PINS
    from app.services.ai.router import registry

    if choice in AI_PROVIDER_PINS:
        key = registry.PROVIDERS[choice].key_setting
        if not settings.ai_key(choice):
            _warn_once(f"AI_PROVIDER is {choice} but {key} is empty; using the mock provider.")
        elif choice not in registry.candidate_data_providers(settings):
            _warn_once(
                f"AI_PROVIDER is {choice} but {choice} isn't approved for candidate data "
                "(AI_CANDIDATE_DATA_PROVIDERS); using the mock provider."
            )
        else:
            return _routed()
    elif choice == "auto":
        if settings.ai_spend_cap_usd is None:
            _warn_once("AI_PROVIDER is auto but AI_SPEND_CAP_USD is empty; using the mock provider.")
        elif not any(registry.configured(settings, name) for name in registry.PROVIDERS):
            _warn_once("AI_PROVIDER is auto but no provider has a key; using the mock provider.")
        else:
            return _routed()
    else:
        _warn_once(
            f"Unknown AI_PROVIDER {choice!r} (use mock, gemini, groq, openai, anthropic, xai or auto); "
            "using the mock provider."
        )
    return MockProvider()


def _routed() -> AIProvider:
    from app.services.ai.router.provider import RoutedProvider
    from app.services.ai.router.service import get_service

    return RoutedProvider(get_service())
