"""Greenhouse's Job Board API (developers.greenhouse.io/job-board.html): a board's published jobs, public and
without authentication.

    GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true&pay_transparency=true

Each job has id, title, location.name, absolute_url, updated_at, first_published (when the job was first
published), content (the description as entity-escaped HTML), departments, and pay_input_ranges when the
employer publishes pay. Greenhouse hosts the application on the job's own page, so that page is the apply URL.
"""

from typing import Any

import httpx

from app.integrations.job_feeds.base import (
    FeedError,
    FeedPosting,
    arrangement,
    clean,
    currency,
    fetch_json,
    html_to_text,
    parse_time,
    period,
    safe_url,
    site_host,
)
from app.models import JobSource

BASE_URL = "https://boards-api.greenhouse.io/v1/boards"
HOSTS = ("greenhouse.io",)


async def collect(client: httpx.AsyncClient, source: JobSource) -> list[FeedPosting]:
    data = await fetch_json(client, f"{BASE_URL}/{source.board}/jobs", {"content": "true", "pay_transparency": "true"})
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise FeedError("unexpected response shape")
    allowed = (*HOSTS, *site_host(source.company_website))
    return [posting for job in data["jobs"] if (posting := _posting(job, source.board, allowed)) is not None]


def _posting(job: Any, board: str, allowed: tuple[str, ...]) -> FeedPosting | None:
    if not isinstance(job, dict) or not isinstance(job.get("id"), int) or not clean(job.get("title")):
        return None
    hosted = f"https://boards.greenhouse.io/{board}/jobs/{job['id']}"
    url = safe_url(job.get("absolute_url"), allowed) or hosted
    location = clean((job.get("location") or {}).get("name")) if isinstance(job.get("location"), dict) else None
    departments = [clean(d.get("name")) for d in job.get("departments") or [] if isinstance(d, dict)]
    salary_min, salary_max, salary_currency, salary_period = _pay(job.get("pay_input_ranges"))
    return FeedPosting(
        external_ref=str(job["id"]),
        title=clean(job.get("title")) or "",
        posting_url=url,
        apply_url=url,
        department=next((d for d in departments if d), None),
        location=location,
        work_arrangement=arrangement(None, location),
        description=html_to_text(job.get("content"), escaped=True),
        salary_min=salary_min,
        salary_max=salary_max,
        salary_currency=salary_currency,
        salary_period=salary_period,
        posted_at=parse_time(job.get("first_published")),
        updated_at=parse_time(job.get("updated_at")),
        application_deadline=parse_time(job.get("application_deadline")),
    )


def _pay(ranges: Any) -> tuple[int | None, int | None, str | None, Any]:
    """The first published pay range, from cents. Its period only when the range's title or note states one."""
    if not isinstance(ranges, list) or not ranges or not isinstance(ranges[0], dict):
        return None, None, None, None
    first = ranges[0]
    low, high = first.get("min_cents"), first.get("max_cents")
    if not isinstance(low, int) or not isinstance(high, int) or low < 0 or high < low:
        return None, None, None, None
    words = f"{first.get('title') or ''} {html_to_text(first.get('blurb')) or ''}"
    return low // 100, high // 100, currency(first.get("currency_type")), period(words)
