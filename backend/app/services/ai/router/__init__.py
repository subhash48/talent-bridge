"""The model router: one server-side place that decides which model does a classified AI task, for whom and at
what cost. contract.py is what callers see; docs/ai-router.md is the policy.

    router: RouterDep
    result = await router.transcribe(session, context, audio=sound, content_type="audio/webm")
    if not result.ok: ...  # offer the manual way; result.code says why

get_model_router() is the FastAPI dependency, so a test swaps in its own router with dependency_overrides.
"""

from typing import Annotated

from fastapi import Depends

from app.services.ai.router.contract import (
    CANCELLED,
    DUPLICATE,
    IN_PROGRESS,
    INVALID_OUTPUT,
    NO_ROUTE,
    NOT_CONFIGURED,
    OVER_BUDGET,
    PROVIDER_FAILED,
    ModelRouter,
    Payer,
    RouteContext,
    Routed,
    Segment,
    Source,
    Speech,
    Task,
    Transcript,
    Word,
    unavailable,
)
from app.services.ai.router.offline import OfflineRouter

__all__ = [
    "CANCELLED",
    "DUPLICATE",
    "INVALID_OUTPUT",
    "IN_PROGRESS",
    "NOT_CONFIGURED",
    "NO_ROUTE",
    "OVER_BUDGET",
    "PROVIDER_FAILED",
    "ModelRouter",
    "Payer",
    "RouteContext",
    "Routed",
    "RouterDep",
    "Segment",
    "Source",
    "Speech",
    "Task",
    "Transcript",
    "Word",
    "get_model_router",
    "unavailable",
]


def get_model_router() -> ModelRouter:
    """The router in use: the routing service (service.py) once anything is set up for it, which is a provider's key
    or, outside production, the local fixture provider. With nothing set up it is the offline one: every task is
    unavailable, and the manual ways through an application and its review are what work."""
    from app.core.config import settings
    from app.services.ai.router import registry

    if settings.ai_fixtures_enabled or any(registry.configured(settings, name) for name in registry.PROVIDERS):
        from app.services.ai.router.service import get_service

        return get_service()
    return OfflineRouter()


RouterDep = Annotated[ModelRouter, Depends(get_model_router)]
