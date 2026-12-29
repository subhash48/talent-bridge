"""The model router's admin page: provider status, the manual connection test and the dry-run simulator.

Platform admins only (users.is_platform_admin), enforced for every route here by router.py. Nothing here returns a
key or any part of one: a provider's key is "set" or "not set", named by its environment variable. The status and
the simulator send nothing to a provider. The connection test sends one authenticated read that runs no model, only
when an admin presses the button. See services/ai/router/console.py and docs/ai-router.md.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.dependencies import PlatformAdminDep, SessionDep
from app.schemas.ai_router import AIStatus, ConnectionTestRead, SimulationRead, SimulationRequest
from app.services.ai.router import console
from app.services.ai.router.service import RoutingService, get_service

router = APIRouter(prefix="/admin/ai", tags=["admin"])

ServiceDep = Annotated[RoutingService, Depends(get_service)]


@router.get("/status", response_model=AIStatus, summary="Every AI provider: configured, missing or disabled")
async def status(session: SessionDep, service: ServiceDep) -> AIStatus:
    """What each provider can do, which plans may use its models, this month's usage and budgets, its last
    sanitized error, and what a typical request for each AI task would do now."""
    return await console.status(session, service)


@router.post("/providers/{provider}/test", response_model=ConnectionTestRead, summary="Test one provider's connection")
async def test_provider(
    provider: str, admin: PlatformAdminDep, session: SessionDep, service: ServiceDep
) -> ConnectionTestRead:
    """One authenticated read at the provider. It runs no model and sends no data, so it costs nothing."""
    return await console.check_connection(session, service, provider, by=admin.id)


@router.post("/simulate", response_model=SimulationRead, summary="Dry run: where a request would go, and why")
async def simulate(body: SimulationRequest, session: SessionDep, service: ServiceDep) -> SimulationRead:
    """The routing decision for a synthetic request described by its sizes: the model that would be chosen, its
    projected cost, the fallbacks in order, and why every other model was left out. Nothing is sent or recorded."""
    return await console.simulate(session, service, body)
