"""Collectors for employers' public job feeds, one per provider. services/job_feeds.py decides which sources are
collected (only enabled ones, each with a recorded permission basis) and stores what they return."""

from collections.abc import Awaitable, Callable

import httpx

from app.core.enums import FeedProvider
from app.integrations.job_feeds import ashby, greenhouse, lever
from app.integrations.job_feeds.base import FeedError, FeedPosting
from app.models import JobSource

Collector = Callable[[httpx.AsyncClient, JobSource], Awaitable[list[FeedPosting]]]

COLLECTORS: dict[FeedProvider, Collector] = {
    FeedProvider.GREENHOUSE: greenhouse.collect,
    FeedProvider.LEVER: lever.collect,
    FeedProvider.ASHBY: ashby.collect,
}

__all__ = ["COLLECTORS", "Collector", "FeedError", "FeedPosting"]
