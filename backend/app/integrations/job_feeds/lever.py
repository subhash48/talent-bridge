"""Lever's Postings API (github.com/lever/postings-api): a company's published postings, public and without
authentication. EU-hosted accounts use api.eu.lever.co.

    GET https://api.lever.co/v0/postings/{site}?mode=json

Each posting has id, text (the title), categories (commitment, department, location, team), createdAt (epoch
milliseconds), descriptionPlain, lists (requirements and the like, as HTML), additionalPlain, hostedUrl,
applyUrl, workplaceType (on-site, remote, hybrid, unspecified) and an optional salaryRange.
"""

from typing import Any

import httpx

from app.core.enums import FeedRegion
from app.integrations.job_feeds.base import (
    MAX_DESCRIPTION,
    FeedError,
    FeedPosting,
    arrangement,
    clean,
    currency,
    employment_type,
    fetch_json,
    html_to_text,
    parse_time,
    period,
    safe_url,
    whole,
)
from app.models import JobSource

BASE_URLS = {
    FeedRegion.GLOBAL: "https://api.lever.co/v0/postings",
    FeedRegion.EU: "https://api.eu.lever.co/v0/postings",
}
HOSTS = ("lever.co",)


async def collect(client: httpx.AsyncClient, source: JobSource) -> list[FeedPosting]:
    data = await fetch_json(client, f"{BASE_URLS[source.region]}/{source.board}", {"mode": "json"})
    if not isinstance(data, list):
        raise FeedError("unexpected response shape")
    return [posting for item in data if (posting := _posting(item)) is not None]


def _posting(item: Any) -> FeedPosting | None:
    if not isinstance(item, dict) or not clean(item.get("id")) or not clean(item.get("text")):
        return None
    posting_url = safe_url(item.get("hostedUrl"), HOSTS)
    if posting_url is None:
        return None
    categories = item.get("categories") if isinstance(item.get("categories"), dict) else {}
    location = clean(categories.get("location"))
    salary = item.get("salaryRange") if isinstance(item.get("salaryRange"), dict) else {}
    low, high = whole(salary.get("min")), whole(salary.get("max"))
    return FeedPosting(
        external_ref=clean(item.get("id")) or "",
        title=clean(item.get("text")) or "",
        posting_url=posting_url,
        apply_url=safe_url(item.get("applyUrl"), HOSTS) or posting_url,
        department=clean(categories.get("department")) or clean(categories.get("team")),
        location=location,
        work_arrangement=arrangement(item.get("workplaceType"), location),
        employment_type=employment_type(categories.get("commitment")),
        salary_min=low,
        salary_max=high,
        salary_currency=currency(salary.get("currency")) if low is not None or high is not None else None,
        salary_period=period(salary.get("interval")) if low is not None or high is not None else None,
        description=_description(item),
        posted_at=parse_time(item.get("createdAt")),
    )


def _description(item: dict[str, Any]) -> str | None:
    plain = item.get("descriptionPlain")
    parts: list[str | None] = [plain.strip() if isinstance(plain, str) and plain.strip() else None]
    for section in item.get("lists") or []:
        if isinstance(section, dict) and clean(section.get("text")):
            body = html_to_text(f"<ul>{section.get('content') or ''}</ul>")
            parts.append(f"{clean(section.get('text'))}:\n{body}" if body else None)
    additional = item.get("additionalPlain")
    parts.append(additional.strip() if isinstance(additional, str) and additional.strip() else None)
    text = "\n\n".join(part for part in parts if part)
    return text[:MAX_DESCRIPTION] or None
