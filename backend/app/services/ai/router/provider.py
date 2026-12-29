"""The provider the existing AI features get when AI_PROVIDER isn't mock: every one of their requests goes through
the routing service, with nothing changed at the call sites.

It is an LLMProvider, so the prompts, the parsing and the schemas are the ones in services/ai/llm.py; only the HTTP
call is the router's (RoutingService.complete). What it reports as its name and model:

- AI_PROVIDER names a provider (groq, gemini, openai, anthropic, xai): that name and its *_MODEL, as before.
- AI_PROVIDER=auto: "auto", and the model that answered the current request once one has (services/ai/scope.py).
"""

from app.services.ai import scope as ai_scope
from app.services.ai.llm import LLMProvider
from app.services.ai.router.service import RoutingService


class RoutedProvider(LLMProvider):
    def __init__(self, service: RoutingService) -> None:
        pin = service.pin()
        super().__init__(api_key="", model=pin[1] if pin else "auto", timeout=service.config.ai_timeout_seconds)
        self.name = pin[0] if pin else "auto"
        self._service = service
        self._pinned = pin is not None

    @property
    def model(self) -> str:  # type: ignore[override]
        current = ai_scope.current()
        if not self._pinned and current is not None and current.model:
            return current.model
        return self._model

    @model.setter
    def model(self, value: str) -> None:
        self._model = value

    async def _generate(self, system: str, prompt: str) -> str:
        return await self._service.complete(system, prompt)

    @property
    def can_transcribe(self) -> bool:
        return self._service.can_transcribe

    async def transcribe(self, audio: bytes, content_type: str, vocabulary: str = "") -> str:
        return await self._service.transcribe_text(audio, content_type, vocabulary)
