"""Jobs from employers' public feeds (migration 024): collecting them, and the rule for which are on the board.

Collecting (run_source) reads one enabled source and reconciles what Hirvello holds with the feed:

- A posting in the feed is created or updated, and its last_seen_at and last_verified_at become now. Its
  first_seen_at never changes, and the source's own dates (source_posted_at, source_updated_at) are kept apart
  from Hirvello's.
- A posting that has left the feed gets expired_at: it leaves the board but stays for saved jobs and history.
  If it comes back, it's listed again.
- A failed run changes no posting. The source records the failure (a short reason, never a response body), and
  postings not verified for STALE_AFTER leave the board until a run verifies them again, so the board never
  shows jobs Hirvello can't vouch for.
- Postings with the same company, title and location are one job: the first one seen is listed and the others
  point to it (duplicate_of).

Only enabled sources are collected, and a source can only be added with a permission basis (db/job_sources.py).
"""

import asyncio
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

import httpx
from sqlalchemy import BigInteger, ColumnElement, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import SalaryPeriod
from app.integrations.job_feeds import COLLECTORS, FeedError, FeedPosting
from app.models import ExternalJob, JobSource
from app.models.base import utcnow
from app.schemas.careers import CareerJobDetail, CareerJobSummary, JobBoardQuery
from app.services.evidence import job_text

logger = logging.getLogger(__name__)

STALE_AFTER = timedelta(days=3)
MAX_SEARCH_WORDS = 8
FEED_TIMEOUT_SECONDS = 20.0


@dataclass(frozen=True)
class RunResult:
    source_id: uuid.UUID
    ok: bool
    listed: int = 0  # postings in the feed
    added: int = 0
    expired: int = 0
    error: str | None = None


def dedupe_key(company: str, title: str, location: str | None) -> str:
    """Company, title and location in lowercase words: "ACME Inc" / "Senior Engineer " / "London, UK" and
    "Acme Inc." / "senior engineer" / "London UK" are the same job."""

    def words(text: str | None) -> str:
        return " ".join(re.findall(r"[a-z0-9]+", (text or "").lower()))

    return f"{words(company)}|{words(title)}|{words(location)}"


async def run_source(
    session: AsyncSession, source: JobSource, client: httpx.AsyncClient, now: datetime | None = None
) -> RunResult:
    """Collect one source and reconcile its postings. Flushes; the caller commits."""
    now = now or utcnow()
    source.last_run_at = now
    if not source.enabled:
        return RunResult(source.id, ok=False, error="source is not enabled")
    try:
        postings = await COLLECTORS[source.provider](client, source)
    except FeedError as exc:
        source.last_status, source.last_error = "failed", str(exc)[:200]
        logger.warning("job_feeds.failed source=%s provider=%s: %s", source.id, source.provider, exc)
        return RunResult(source.id, ok=False, error=source.last_error)

    existing = {
        job.external_ref: job
        for job in await session.scalars(select(ExternalJob).where(ExternalJob.source_id == source.id))
    }
    seen: set[str] = set()
    added = 0
    for posting in postings:
        if posting.external_ref in seen or not posting.external_ref:
            continue
        seen.add(posting.external_ref)
        job = existing.get(posting.external_ref)
        if job is None:
            job = ExternalJob(
                id=uuid.uuid4(), source_id=source.id, external_ref=posting.external_ref, first_seen_at=now
            )
            session.add(job)
            added += 1
        _apply(job, posting, source, now)

    expired = 0
    for reference, job in existing.items():
        if reference not in seen and job.expired_at is None:
            job.expired_at = now
            expired += 1

    source.last_status, source.last_error, source.last_job_count = "ok", None, len(seen)
    await session.flush()
    await _mark_duplicates(session)
    return RunResult(source.id, ok=True, listed=len(seen), added=added, expired=expired)


def _apply(job: ExternalJob, posting: FeedPosting, source: JobSource, now: datetime) -> None:
    job.title = posting.title
    job.company_name = source.company_name
    job.company_logo_url = source.company_logo_url
    job.department = posting.department
    job.location = posting.location
    job.work_arrangement = posting.work_arrangement
    job.employment_type = posting.employment_type
    job.salary_min, job.salary_max = posting.salary_min, posting.salary_max
    job.salary_currency, job.salary_period = posting.salary_currency, posting.salary_period
    job.description = posting.description
    job.posting_url, job.apply_url = posting.posting_url, posting.apply_url
    job.recruiter_name, job.recruiter_contact = posting.recruiter_name, posting.recruiter_contact
    job.application_deadline = posting.application_deadline
    job.source_posted_at, job.source_updated_at = posting.posted_at, posting.updated_at
    job.last_seen_at = job.last_verified_at = now
    job.expired_at = None
    job.dedupe_key = dedupe_key(source.company_name, posting.title, posting.location)


async def _mark_duplicates(session: AsyncSession) -> None:
    """Among live postings with the same dedupe key, the first seen is listed and the rest point to it."""
    live = await session.scalars(
        select(ExternalJob)
        .where(ExternalJob.expired_at.is_(None))
        .order_by(ExternalJob.dedupe_key, ExternalJob.first_seen_at, ExternalJob.id)
    )
    canonical: dict[str, uuid.UUID] = {}
    for job in live:
        first = canonical.setdefault(job.dedupe_key, job.id)
        job.duplicate_of = None if first == job.id else first
    await session.flush()


async def run_enabled(
    factory: async_sessionmaker[AsyncSession], transport: httpx.AsyncBaseTransport | None = None
) -> list[RunResult]:
    """Collect every enabled source, each in its own transaction, so one failing feed never blocks another."""
    async with factory() as session:
        ids = list(
            await session.scalars(
                select(JobSource.id).where(JobSource.enabled.is_(True)).order_by(JobSource.created_at)
            )
        )
    results: list[RunResult] = []
    async with httpx.AsyncClient(timeout=FEED_TIMEOUT_SECONDS, transport=transport, follow_redirects=False) as client:
        for source_id in ids:
            async with factory() as session:
                source = await session.get(JobSource, source_id)
                if source is None:
                    continue
                try:
                    results.append(await run_source(session, source, client))
                    await session.commit()
                except Exception:
                    await session.rollback()
                    logger.exception("job_feeds.crashed source=%s", source_id)
                    results.append(RunResult(source_id, ok=False, error="collector crashed"))
    return results


def listed_criteria(now: datetime) -> list[ColumnElement[bool]]:
    """The one rule for which collected postings are on the board: from an enabled source, still in its feed,
    verified recently, not a duplicate, and not past a deadline the posting gives."""
    return [
        ExternalJob.expired_at.is_(None),
        ExternalJob.duplicate_of.is_(None),
        ExternalJob.last_verified_at >= now - STALE_AFTER,
        ExternalJob.source.has(and_(JobSource.enabled.is_(True))),
        (ExternalJob.application_deadline.is_(None)) | (ExternalJob.application_deadline > now),
    ]


async def listed_job(session: AsyncSession, job_id: uuid.UUID) -> ExternalJob | None:
    return await session.scalar(select(ExternalJob).where(ExternalJob.id == job_id, *listed_criteria(utcnow())))


async def refresh_forever(factory: async_sessionmaker[AsyncSession], minutes: int) -> None:
    """Collect every enabled source every few minutes, for as long as the API runs (JOB_FEED_REFRESH_MINUTES).
    A failure is logged and the next round runs as usual."""
    while True:
        try:
            results = await run_enabled(factory)
            if results:
                logger.info(
                    "job_feeds.refreshed ok=%d failed=%d", sum(r.ok for r in results), sum(not r.ok for r in results)
                )
        except Exception:
            logger.exception("job_feeds.refresh_failed")
        await asyncio.sleep(minutes * 60)


# On the board


def posted() -> ColumnElement[datetime]:
    """When a collected job counts as posted, for ordering and "Posted within": the provider's own date, or
    when Hirvello first saw it if the feed gives none."""
    return func.coalesce(ExternalJob.source_posted_at, ExternalJob.first_seen_at)


def board_filters(query: JobBoardQuery, now: datetime) -> list[ColumnElement[bool]]:
    """The job board's filters for collected jobs, with the same meaning as for Hirvello's own
    (services/careers._filters)."""
    filters: list[ColumnElement[bool]] = []
    for word in (query.q or "").split()[:MAX_SEARCH_WORDS]:
        pattern = contains(word)
        filters.append(
            or_(
                ExternalJob.title.ilike(pattern, escape="\\"),
                ExternalJob.department.ilike(pattern, escape="\\"),
                ExternalJob.description.ilike(pattern, escape="\\"),
                ExternalJob.location.ilike(pattern, escape="\\"),
                ExternalJob.company_name.ilike(pattern, escape="\\"),
            )
        )
    if query.location:
        filters.append(ExternalJob.location.ilike(contains(query.location), escape="\\"))
    if query.arrangement:
        filters.append(ExternalJob.work_arrangement.in_(query.arrangement))
    if query.type:
        normalised = func.lower(func.coalesce(ExternalJob.employment_type, ""))
        for character in (" ", "-", "_"):
            normalised = func.replace(normalised, character, "")
        filters.append(normalised.in_([kind.replace("_", "") for kind in query.type]))
    if query.salary == "listed":
        filters.append(or_(ExternalJob.salary_min.is_not(None), ExternalJob.salary_max.is_not(None)))
    elif query.salary is not None:
        amount = cast(func.coalesce(ExternalJob.salary_max, ExternalJob.salary_min), BigInteger)
        per_year = case(
            *(
                (ExternalJob.salary_period == period, period.per_year)
                for period in SalaryPeriod
                if period.per_year != 1
            ),
            else_=1,
        )
        # Like Hirvello's own jobs: US dollars only, and only a salary with a stated period is compared.
        filters.append(
            and_(
                amount.is_not(None),
                ExternalJob.salary_currency == "USD",
                ExternalJob.salary_period.is_not(None),
                amount * per_year >= int(query.salary),
            )
        )
    if query.posted_within is not None:
        filters.append(posted() >= now - timedelta(days=query.posted_within))
    return filters


def contains(text: str) -> str:
    """A LIKE pattern for text anywhere, with the text's own % and _ matched literally."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def summary(job: ExternalJob) -> CareerJobSummary:
    sections = job_text.sections(job.description)
    salary_given = job.salary_min is not None or job.salary_max is not None
    return CareerJobSummary(
        id=job.id,
        title=job.title,
        company=job.company_name,
        source=None,
        company_logo_url=job.company_logo_url,
        department=job.department,
        location=job.location,
        work_arrangement=job.work_arrangement.label if job.work_arrangement else None,
        employment_type=job.employment_type or "",  # empty when the feed doesn't say: the board leaves it out
        salary_min=job.salary_min,
        salary_max=job.salary_max,
        salary_currency=job.salary_currency if salary_given else None,
        salary_period=job.salary_period if salary_given else None,
        summary=sections.about[0] if sections.about else None,
        published_at=job.source_posted_at,
        expires_at=job.application_deadline,
        origin="career_site",
        source_provider=job.source.provider.label,
        posting_url=job.posting_url,
        apply_url=job.apply_url,
        first_seen_at=job.first_seen_at,
        last_verified_at=job.last_verified_at,
    )


def detail(job: ExternalJob) -> CareerJobDetail:
    sections = job_text.sections(job.description)
    return CareerJobDetail(
        **summary(job).model_dump(),
        about_role="\n\n".join(sections.about[1:]) or None,
        responsibilities=sections.responsibilities,
        requirements=sections.requirements,
        preferred_qualifications=sections.preferred,
        skills=sections.skills,
    )
