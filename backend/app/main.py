"""Hirvello API: the backend for the recruiter workspace and the candidate portal.

Routes live under /api/v1; /health is the liveness check, /health/ready the readiness check (it asks the
database) and /docs the interactive API reference.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.router import api_router
from app.core.config import API_PREFIX, settings
from app.core.database import dispose_engine, get_engine, get_sessionmaker, init_database
from app.core.dependencies import SessionDep
from app.core.errors import register_error_handlers
from app.services import job_feeds
from app.services.ai.client import get_ai_provider

logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s: %(message)s")
log = logging.getLogger(__name__)
READY_TIMEOUT_SECONDS = 5


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await init_database()
    refresh: asyncio.Task[None] | None = None
    if settings.job_feed_refresh_minutes > 0 and settings.environment != "test":
        refresh = asyncio.create_task(job_feeds.refresh_forever(get_sessionmaker(), settings.job_feed_refresh_minutes))
    yield
    if refresh is not None:
        refresh.cancel()
    await dispose_engine()


app = FastAPI(title=settings.app_name, version="0.2.0", lifespan=lifespan)

register_error_handlers(app)  # before CORS, so error responses carry CORS headers too
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # A recording is read range by range by the page that plays it, which has to see where each range sits.
    expose_headers=["Content-Range"],
)
app.include_router(api_router, prefix=API_PREFIX)


@app.get("/health", tags=["ops"])
async def health() -> dict[str, str | None]:
    return {
        "status": "ok",
        "database": get_engine().dialect.name,
        "ai_provider": get_ai_provider().name,
        "commit": settings.git_commit_sha,
    }


@app.get("/health/ready", tags=["ops"])
async def ready(session: SessionDep) -> JSONResponse:
    """Readiness: the database answers a trivial query within a few seconds. Deploy checks and the health monitor
    call it (docs/CI-CD.md). It reads nothing and says nothing about why a failure happened: that goes to the log."""
    try:
        await asyncio.wait_for(session.execute(text("select 1")), timeout=READY_TIMEOUT_SECONDS)
    except Exception:  # any failure means not ready; the details stay in the server log
        log.exception("Readiness check: the database didn't answer")
        return JSONResponse({"status": "unavailable", "database": "unreachable"}, status_code=503)
    return JSONResponse({"status": "ok", "database": "ok", "commit": settings.git_commit_sha})
