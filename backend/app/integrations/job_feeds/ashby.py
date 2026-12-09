"""Ashby's Job Posting API (developers.ashbyhq.com/docs/public-job-posting-api): an organisation's published
postings, public and without authentication. Not the Ashby ATS integration (integrations/ashby), which reads one
employer's own pipeline with an API key.

    GET https://api.ashbyhq.com/posting-api/job-board/{job_board_name}?includeCompensation=true

Each job has title, location, department, team, isListed, workplaceType (OnSite, Remote, Hybrid), descriptionPlain,
publishedAt (when it was last published), employmentType (FullTime, PartTime, Intern, Contract, Temporary),
jobUrl, applyUrl and, with includeCompensation, compensation.summaryComponents. A job with isListed false is meant
for direct links only, so it is never collected.
"""

from typing import Any
from urllib.parse import urlsplit

import httpx

from app.integrations.job_feeds.base import (
    MAX_DESCRIPTION,
    FeedError,
    FeedPosting,
    arrangement,
    clean,
    currency,
    employment_type,
    fetch_json,
    parse_time,
    period,
    safe_url,
    whole,
)
from app.models import JobSource

BASE_URL = "https://api.ashbyhq.com/posting-api/job-board"
HOSTS = ("ashbyhq.com",)


async def collect(client: httpx.AsyncClient, source: JobSource) -> list[FeedPosting]:
    data = await fetch_json(client, f"{BASE_URL}/{source.board}", {"includeCompensation": "true"})
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        raise FeedError("unexpected response shape")
    return [posting for job in data["jobs"] if (posting := _posting(job)) is not None]


def _posting(job: Any) -> FeedPosting | None:
    if not isinstance(job, dict) or job.get("isListed") is False or not clean(job.get("title")):
        return None
    posting_url = safe_url(job.get("jobUrl"), HOSTS)
    if posting_url is None:
        return None
    reference = clean(job.get("id")) or urlsplit(posting_url).path.rstrip("/").rsplit("/", 1)[-1]
    location = clean(job.get("location"))
    salary = _salary(job.get("compensation"))
    description = job.get("descriptionPlain")
    return FeedPosting(
        external_ref=reference,
        title=clean(job.get("title")) or "",
        posting_url=posting_url,
        apply_url=safe_url(job.get("applyUrl"), HOSTS) or posting_url,
        department=clean(job.get("department")) or clean(job.get("team")),
        location=location,
        work_arrangement=arrangement(job.get("workplaceType"), location),
        employment_type=employment_type(job.get("employmentType")),
        description=(description.strip()[:MAX_DESCRIPTION] or None) if isinstance(description, str) else None,
        posted_at=parse_time(job.get("publishedAt")),
        **salary,
    )


def _salary(compensation: Any) -> dict[str, Any]:
    """The salary component Ashby summarises, if the employer publishes one."""
    components = compensation.get("summaryComponents") if isinstance(compensation, dict) else None
    for component in components or []:
        if isinstance(component, dict) and component.get("compensationType") == "Salary":
            low, high = whole(component.get("minValue")), whole(component.get("maxValue"))
            if low is None and high is None:
                break
            return {
                "salary_min": low,
                "salary_max": high,
                "salary_currency": currency(component.get("currencyCode")),
                "salary_period": period(component.get("interval")),
            }
    return {}
