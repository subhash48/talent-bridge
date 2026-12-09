"""Collecting employers' public job feeds (integrations/job_feeds, services/job_feeds.py)."""

from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import FeedProvider, SalaryPeriod, WorkArrangement
from app.integrations.job_feeds.base import html_to_text, safe_url
from app.models import ExternalJob
from app.models.base import utcnow
from app.services import job_feeds
from tests.feeds_support import add_source, ashby_feed, ashby_job, greenhouse_feed, greenhouse_job, lever_posting, serve

NOW = datetime(2026, 12, 8, 12, tzinfo=UTC)


async def _jobs(session: AsyncSession) -> dict[str, ExternalJob]:
    return {job.external_ref: job for job in await session.scalars(select(ExternalJob))}


async def test_greenhouse_postings_are_normalised_without_inventing_anything(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    transport = serve(
        {
            "/v1/boards/acme/jobs": greenhouse_feed(
                greenhouse_job(), greenhouse_job(2, pay_input_ranges=[], first_published=None)
            )
        }
    )
    async with sessions() as session, httpx.AsyncClient(transport=transport) as client:
        source = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme")
        result = await job_feeds.run_source(session, source, client, NOW)
        jobs = await _jobs(session)
    assert (result.ok, result.listed, result.added) == (True, 2, 2)
    job = jobs["127817"]
    assert job.title == "Backend Engineer" and job.company_name == "Acme" and job.department == "Engineering"
    assert job.work_arrangement == WorkArrangement.HYBRID and job.location == "New York, NY (Hybrid)"
    assert (job.salary_min, job.salary_max, job.salary_currency, job.salary_period) == (
        140000,
        180000,
        "USD",
        SalaryPeriod.YEAR,
    )
    assert job.description == "Build APIs in Python.\n\n- FastAPI\n- PostgreSQL"  # no tags, no script
    assert job.source_posted_at == datetime(2026, 11, 28, 9, tzinfo=UTC)
    assert job.first_seen_at == job.last_verified_at == NOW  # Hirvello's dates are its own
    assert job.apply_url == job.posting_url == "https://boards.greenhouse.io/acme/jobs/127817"
    second = jobs["2"]
    assert second.salary_min is None and second.salary_period is None and second.source_posted_at is None


async def test_lever_and_ashby_postings_are_normalised(sessions: async_sessionmaker[AsyncSession]) -> None:
    transport = serve(
        {
            "/v0/postings/beta": [lever_posting()],
            "/posting-api/job-board/gamma": ashby_feed(ashby_job(), ashby_job("hidden", isListed=False)),
        }
    )
    async with sessions() as session, httpx.AsyncClient(transport=transport) as client:
        lever = await add_source(session, FeedProvider.LEVER, "beta", "Beta")
        ashby = await add_source(session, FeedProvider.ASHBY, "gamma", "Gamma")
        assert (await job_feeds.run_source(session, lever, client, NOW)).listed == 1
        assert (await job_feeds.run_source(session, ashby, client, NOW)).listed == 1  # the unlisted one is left out
        jobs = await _jobs(session)
    analyst = jobs["5ac21346-8e0c-4494-8e7a-3eb92ff77902"]
    assert analyst.employment_type == "Full-time" and analyst.work_arrangement == WorkArrangement.REMOTE
    assert "Requirements:\n- SQL\n- Python or R" in (analyst.description or "")
    assert analyst.apply_url.endswith("/apply") and analyst.salary_period == SalaryPeriod.YEAR
    assert analyst.source_posted_at == datetime.fromtimestamp(1764000000, UTC)
    designer = jobs["8b1e2c1e-1111-4a4a-9a9a-000000000001"]
    assert (designer.salary_currency, designer.salary_min, designer.work_arrangement) == (
        "GBP",
        60000,
        WorkArrangement.ONSITE,
    )
    assert designer.employment_type == "Full-time" and designer.department == "Design"


async def test_a_posting_that_leaves_the_feed_expires_and_one_that_returns_is_listed_again(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    feeds = {"/v1/boards/acme/jobs": greenhouse_feed(greenhouse_job(1), greenhouse_job(2))}
    async with sessions() as session, httpx.AsyncClient(transport=serve(feeds)) as client:
        source = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme")
        await job_feeds.run_source(session, source, client, NOW)
        feeds["/v1/boards/acme/jobs"] = greenhouse_feed(greenhouse_job(1, title="Backend Engineer II"))
        later = NOW + timedelta(hours=6)
        result = await job_feeds.run_source(session, source, client, later)
        jobs = await _jobs(session)
        assert (result.expired, jobs["2"].expired_at, jobs["1"].expired_at) == (1, later, None)
        assert (
            jobs["1"].title == "Backend Engineer II"
            and jobs["1"].first_seen_at == NOW
            and jobs["1"].last_verified_at == later
        )

        feeds["/v1/boards/acme/jobs"] = greenhouse_feed(greenhouse_job(1), greenhouse_job(2))
        await job_feeds.run_source(session, source, client, later + timedelta(hours=6))
        assert (await _jobs(session))["2"].expired_at is None


async def test_a_failed_run_changes_no_posting_and_stale_postings_leave_the_board(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    feeds: dict[str, object] = {"/v1/boards/acme/jobs": greenhouse_feed(greenhouse_job(1))}
    async with sessions() as session, httpx.AsyncClient(transport=serve(feeds)) as client:
        source = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme")
        verified = utcnow() - timedelta(days=4)
        await job_feeds.run_source(session, source, client, verified)
        feeds["/v1/boards/acme/jobs"] = httpx.Response(500, text="<html>secret stack trace</html>")
        result = await job_feeds.run_source(session, source, client)
        assert not result.ok and source.last_status == "failed" and source.last_error == "HTTP 500"
        [job] = (await _jobs(session)).values()
        assert job.expired_at is None and job.last_verified_at == verified
        # Not verified for more than STALE_AFTER: off the board until a run verifies it again.
        assert await job_feeds.listed_job(session, job.id) is None


async def test_disabled_sources_are_never_collected_or_listed(sessions: async_sessionmaker[AsyncSession]) -> None:
    calls: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, json=greenhouse_feed(greenhouse_job()))

    async with sessions() as session, httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        source = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme", enabled=False)
        result = await job_feeds.run_source(session, source, client)
    assert not result.ok and calls == []


async def test_the_same_job_from_two_feeds_is_listed_once(sessions: async_sessionmaker[AsyncSession]) -> None:
    transport = serve(
        {
            "/v1/boards/acme/jobs": greenhouse_feed(
                greenhouse_job(1, title="Data Analyst", location={"name": "Remote - US"})
            ),
            "/v0/postings/acme": [lever_posting()],
        }
    )
    async with sessions() as session, httpx.AsyncClient(transport=transport) as client:
        first = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme Inc")
        second = await add_source(session, FeedProvider.LEVER, "acme", "ACME, Inc.")
        await job_feeds.run_source(session, first, client, NOW)
        await job_feeds.run_source(session, second, client, NOW + timedelta(minutes=1))
        jobs = list((await _jobs(session)).values())
    canonical = next(job for job in jobs if job.source_id == first.id)
    duplicate = next(job for job in jobs if job.source_id == second.id)
    assert canonical.duplicate_of is None and duplicate.duplicate_of == canonical.id
    assert job_feeds.dedupe_key("ACME, Inc.", " Data  Analyst", "Remote - US") == canonical.dedupe_key


def test_only_https_urls_on_the_provider_or_employer_site_are_kept() -> None:
    hosts = ("greenhouse.io", "acme.com")
    assert safe_url("https://boards.greenhouse.io/acme/jobs/1", hosts)
    assert safe_url("https://careers.acme.com/jobs?gh_jid=1", hosts)
    assert safe_url("http://boards.greenhouse.io/acme/jobs/1", hosts) is None
    assert safe_url("https://greenhouse.io.evil.example/x", hosts) is None
    assert safe_url("https://user:pw@boards.greenhouse.io/", hosts) is None
    assert safe_url("javascript:alert(1)", hosts) is None


def test_html_becomes_readable_text() -> None:
    assert html_to_text("<h2>About</h2><p>We&nbsp;build.</p><ul><li>One</li><li>Two</li></ul><style>p{}</style>") == (
        "About\n\nWe build.\n\n- One\n- Two"
    )
    assert html_to_text("") is None


async def test_sources_are_added_disabled_and_only_with_a_recorded_permission(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    import pytest

    from app.core.enums import PermissionBasis
    from app.db import job_sources

    async with sessions() as session:
        with pytest.raises(ValueError, match="who gave permission"):
            await job_sources.add(
                session, FeedProvider.LEVER, "beta", "Beta", PermissionBasis.EMPLOYER_AUTHORIZED, "  "
            )
        with pytest.raises(ValueError, match="https"):
            await job_sources.add(
                session,
                FeedProvider.LEVER,
                "beta",
                "Beta",
                PermissionBasis.OWN_COMPANY,
                "Ours",
                website="http://beta.example",
            )
        source = await job_sources.add(
            session, FeedProvider.LEVER, "beta", "Beta", PermissionBasis.EMPLOYER_AUTHORIZED, "Jane agreed 2026-12-01"
        )
        assert source.enabled is False and "Jane agreed" in job_sources.describe(source)


async def test_run_enabled_collects_each_enabled_source_in_its_own_transaction(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    transport = serve(
        {"/v1/boards/acme/jobs": greenhouse_feed(greenhouse_job()), "/v0/postings/beta": httpx.Response(503)}
    )
    async with sessions() as session:
        good = await add_source(session, FeedProvider.GREENHOUSE, "acme", "Acme")
        bad = await add_source(session, FeedProvider.LEVER, "beta", "Beta")
        await add_source(session, FeedProvider.ASHBY, "off", "Off", enabled=False)
        await session.commit()
    results = {result.source_id: result for result in await job_feeds.run_enabled(sessions, transport)}
    assert set(results) == {good.id, bad.id}
    assert results[good.id].ok and not results[bad.id].ok
    async with sessions() as session:
        assert len(await _jobs(session)) == 1  # the failing feed didn't undo the good one
