"""Jobs from employers' careers sites on the public job board, next to Hirvello's own."""

from datetime import timedelta

import httpx
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import FeedProvider
from app.models import ExternalJob, JobSource
from app.models.base import utcnow
from app.services import job_feeds
from tests.conftest import API
from tests.feeds_support import add_source, greenhouse_feed, greenhouse_job, lever_posting, serve


async def _collect(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    """Acme's Greenhouse board (two jobs) and Beta's Lever postings (one), collected now. Returns title -> id."""
    transport = serve(
        {
            "/v1/boards/acme/jobs": greenhouse_feed(
                greenhouse_job(1, title="Platform Engineer", location={"name": "Remote - US"}),
                greenhouse_job(2, title="Support Specialist", pay_input_ranges=[], location={"name": "Austin, TX"}),
            ),
            "/v0/postings/beta": [lever_posting()],
        }
    )
    async with sessions() as session, httpx.AsyncClient(transport=transport) as client:
        for provider, board, company in (
            (FeedProvider.GREENHOUSE, "acme", "Acme"),
            (FeedProvider.LEVER, "beta", "Beta"),
        ):
            await job_feeds.run_source(session, await add_source(session, provider, board, company), client)
        await session.commit()
        return {job.title: str(job.id) for job in await session.scalars(select(ExternalJob))}


async def test_career_site_jobs_have_their_own_tab_and_join_all(anonymous: AsyncClient, sessions) -> None:
    ids = await _collect(sessions)
    before = (await anonymous.get(f"{API}/careers/search")).json()
    assert before["counts"]["career_sites"] == 3
    assert before["counts"]["all"] == before["counts"]["recruiter"] + before["counts"]["small_business"] + 3

    tab = (await anonymous.get(f"{API}/careers/search", params={"source": "career_sites"})).json()
    assert tab["total"] == 3 and {item["origin"] for item in tab["items"]} == {"career_site"}
    platform = next(item for item in tab["items"] if item["id"] == ids["Platform Engineer"])
    assert platform["company"] == "Acme" and platform["source_provider"] == "Greenhouse"
    assert platform["apply_url"] == "https://boards.greenhouse.io/acme/jobs/1"
    assert (
        platform["published_at"].startswith("2026-11-28") and platform["first_seen_at"] and platform["last_verified_at"]
    )

    # In All, every job is in one list, newest first; each page is a slice of it.
    everything = (await anonymous.get(f"{API}/careers/search", params={"limit": 50})).json()
    assert {item["id"] for item in everything["items"]} >= set(ids.values())
    dates = [item["published_at"] or "" for item in everything["items"]]
    assert dates == sorted(dates, reverse=True)
    first = (await anonymous.get(f"{API}/careers/search", params={"limit": 2, "offset": 0})).json()["items"]
    second = (await anonymous.get(f"{API}/careers/search", params={"limit": 2, "offset": 2})).json()["items"]
    assert [item["id"] for item in first + second] == [item["id"] for item in everything["items"][:4]]


async def test_board_filters_apply_to_career_site_jobs(anonymous: AsyncClient, sessions) -> None:
    ids = await _collect(sessions)

    async def found(**filters: str) -> set[str]:
        response = await anonymous.get(f"{API}/careers/search", params={"source": "career_sites", **filters})
        assert response.status_code == 200, response.text
        return {item["id"] for item in response.json()["items"]}

    assert await found(q="platform acme") == {ids["Platform Engineer"]}
    assert await found(location="austin") == {ids["Support Specialist"]}
    assert await found(arrangement="remote") == {ids["Platform Engineer"], ids["Data Analyst"]}
    assert await found(type="full_time") == {ids["Data Analyst"]}  # Greenhouse doesn't say, so it isn't guessed
    assert await found(salary="100000") == {ids["Platform Engineer"], ids["Data Analyst"]}
    assert await found(salary="listed") == {ids["Platform Engineer"], ids["Data Analyst"]}
    assert ids["Support Specialist"] not in await found(salary="1")  # no salary is never "at least" anything


async def test_a_career_site_job_page_shows_its_sections_and_leaves_with_the_feed(
    anonymous: AsyncClient, sessions
) -> None:
    ids = await _collect(sessions)
    page = await anonymous.get(f"{API}/careers/career-sites/jobs/{ids['Data Analyst']}")
    assert page.status_code == 200, page.text
    job = page.json()
    assert job["requirements"] == ["SQL", "Python or R"] and "SQL" in job["skills"]
    assert job["apply_url"].startswith("https://jobs.lever.co/") and job["origin"] == "career_site"
    # Hirvello's own job routes never serve it, and it isn't a Hirvello job to apply for here.
    assert (await anonymous.get(f"{API}/careers/jobs/{ids['Data Analyst']}")).status_code == 404

    async with sessions() as session:
        source = await session.scalar(select(JobSource).where(JobSource.board == "beta"))
        source.enabled = False
        await session.commit()
    assert (await anonymous.get(f"{API}/careers/career-sites/jobs/{ids['Data Analyst']}")).status_code == 404
    assert (await anonymous.get(f"{API}/careers/search", params={"source": "career_sites"})).json()["total"] == 2

    async with sessions() as session:
        job_row = await session.get(ExternalJob, __import__("uuid").UUID(ids["Platform Engineer"]))
        job_row.expired_at = utcnow() - timedelta(minutes=1)
        await session.commit()
    assert (await anonymous.get(f"{API}/careers/search", params={"source": "career_sites"})).json()["total"] == 1
