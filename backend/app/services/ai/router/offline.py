"""The router with nothing to route to. It never produces an answer: every request is unavailable, with the reason,
so whatever asked falls back to its manual way. Nothing here can be mistaken for a model's output."""

from collections.abc import Callable

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.ai.router.contract import (
    NOT_CONFIGURED,
    RouteContext,
    Routed,
    Speech,
    Task,
    Transcript,
    unavailable,
)

REASON = "No AI provider is configured for this task."


class OfflineRouter:
    def available(self, task: Task) -> bool:
        return False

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
        return unavailable(NOT_CONFIGURED, REASON)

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
        return unavailable(NOT_CONFIGURED, REASON)

    async def speak(
        self, session: AsyncSession, context: RouteContext, *, text: str, voice: str | None = None
    ) -> Routed[Speech]:
        return unavailable(NOT_CONFIGURED, REASON)
