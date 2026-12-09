"""Feed responses in each provider's documented shape, served by an httpx mock transport, and a helper that
registers a source the way db/job_sources.py does."""

import json
import uuid
from collections.abc import Callable
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import FeedProvider, PermissionBasis
from app.models import JobSource


def greenhouse_feed(*jobs: dict[str, Any]) -> dict[str, Any]:
    return {"jobs": list(jobs), "meta": {"total": len(jobs)}}


def greenhouse_job(job_id: int = 127817, **changes: Any) -> dict[str, Any]:
    job = {
        "id": job_id,
        "title": "Backend Engineer",
        "updated_at": "2026-12-01T10:55:28-05:00",
        "first_published": "2026-11-28T09:00:00Z",
        "location": {"name": "New York, NY (Hybrid)"},
        "absolute_url": f"https://boards.greenhouse.io/acme/jobs/{job_id}",
        "content": "&lt;p&gt;Build APIs in &lt;strong&gt;Python&lt;/strong&gt;.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;FastAPI&lt;/li&gt;&lt;li&gt;PostgreSQL&lt;/li&gt;&lt;/ul&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
        "departments": [{"id": 1, "name": "Engineering"}],
        "pay_input_ranges": [
            {
                "min_cents": 14000000,
                "max_cents": 18000000,
                "currency_type": "USD",
                "title": "Annual base salary",
                "blurb": "",
            }
        ],
    }
    job.update(changes)
    return job


def lever_posting(posting_id: str = "5ac21346-8e0c-4494-8e7a-3eb92ff77902", **changes: Any) -> dict[str, Any]:
    posting = {
        "id": posting_id,
        "text": "Data Analyst",
        "categories": {
            "commitment": "Full Time",
            "department": "Analytics",
            "location": "Remote - US",
            "team": "Insights",
        },
        "createdAt": 1764000000000,
        "descriptionPlain": "Analyse product data.",
        "lists": [{"text": "Requirements", "content": "<li>SQL</li><li>Python or R</li>"}],
        "additionalPlain": "We sponsor learning budgets.",
        "hostedUrl": f"https://jobs.lever.co/beta/{posting_id}",
        "applyUrl": f"https://jobs.lever.co/beta/{posting_id}/apply",
        "workplaceType": "remote",
        "salaryRange": {"currency": "USD", "interval": "per-year-salary", "min": 90000, "max": 110000},
    }
    posting.update(changes)
    return posting


def ashby_feed(*jobs: dict[str, Any]) -> dict[str, Any]:
    return {"apiVersion": "1", "jobs": list(jobs)}


def ashby_job(slug: str = "8b1e2c1e-1111-4a4a-9a9a-000000000001", **changes: Any) -> dict[str, Any]:
    job = {
        "id": slug,
        "title": "Product Designer",
        "location": "London, UK",
        "department": "Design",
        "team": "Growth",
        "isListed": True,
        "isRemote": False,
        "workplaceType": "OnSite",
        "descriptionPlain": "Design the product.",
        "publishedAt": "2026-12-02T16:21:55.393+00:00",
        "employmentType": "FullTime",
        "jobUrl": f"https://jobs.ashbyhq.com/gamma/{slug}",
        "applyUrl": f"https://jobs.ashbyhq.com/gamma/{slug}/application",
        "compensation": {
            "summaryComponents": [
                {
                    "compensationType": "Salary",
                    "interval": "1 YEAR",
                    "currencyCode": "GBP",
                    "minValue": 60000,
                    "maxValue": 75000,
                }
            ]
        },
    }
    job.update(changes)
    return job


Handler = Callable[[httpx.Request], httpx.Response]


def serve(routes: dict[str, Any]) -> httpx.MockTransport:
    """A transport answering each path with its JSON body, or with the given httpx.Response."""

    def handle(request: httpx.Request) -> httpx.Response:
        body = routes.get(request.url.path)
        if body is None:
            return httpx.Response(404, json={"error": "not found"})
        if isinstance(body, httpx.Response):
            return body
        return httpx.Response(200, content=json.dumps(body).encode(), headers={"Content-Type": "application/json"})

    return httpx.MockTransport(handle)


async def add_source(
    session: AsyncSession,
    provider: FeedProvider,
    board: str,
    company: str,
    *,
    enabled: bool = True,
    website: str | None = None,
) -> JobSource:
    source = JobSource(
        id=uuid.uuid4(),
        provider=provider,
        board=board,
        company_name=company,
        company_website=website,
        enabled=enabled,
        permission_basis=PermissionBasis.EMPLOYER_AUTHORIZED,
        permission_note="Test: authorised in writing.",
    )
    session.add(source)
    await session.flush()
    return source
