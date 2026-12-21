"""Load the demo pipeline.

    python -m app.db.seed                            load into an empty database (DATABASE_URL)
    python -m app.db.seed --reset                    replace everything with the demo data
    python -m app.db.seed --add-missing              add demo rows the database doesn't have yet
    python -m app.db.seed --sql ../supabase/seed.sql write it as SQL for the Supabase CLI

Ids are deterministic and times are relative to now, so every load looks the same and current.
"""

import argparse
import asyncio
import json
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import (
    ActivityType,
    ApplicationStage,
    InterviewStatus,
    InterviewType,
    JobSource,
    JobStatus,
    JobVisibility,
    SenderType,
    UserRole,
    WorkArrangement,
    WorkspaceMode,
)
from app.db.seed_data import (
    ANTHROPIC_RECRUITER,
    APPLICATIONS,
    APPLIED_UPDATE,
    CANDIDATES,
    CHECK_IN,
    COMPANIES,
    DAY,
    GOOGLE_RECRUITER,
    HARBOR_RECRUITER,
    INTERVIEWS,
    JOBS,
    LATER_CANDIDATES,
    NO_FOLLOW_UP,
    NOVA_RECRUITER,
    OPENAI_RECRUITER,
    RECRUITER,
    SAM,
    SAMS_APPLICANTS,
    SAMS_JOBS,
    STAGE_UPDATES,
    THREADS,
    WAITING,
    ApplicationSeed,
    CandidateSeed,
    CompanySeed,
    JobSeed,
)
from app.models import (
    AIAnalysis,
    Application,
    Base,
    Candidate,
    CandidateActivity,
    CandidateEngagementEvent,
    CandidateStageHistory,
    Company,
    Interview,
    Job,
    Message,
    PortalSession,
    User,
)
from app.models.base import utcnow
from app.services.account_service import AccountLinkError, link_account

NAMESPACE = uuid.UUID("6f1c0d1e-7a51-4c1e-9b8a-5e1d2c3b4a10")
PIPELINE = [
    ApplicationStage.SOURCED,
    ApplicationStage.SCREENING,
    ApplicationStage.INTERVIEW,
    ApplicationStage.OFFER,
    ApplicationStage.HIRED,
]
TABLES: list[type[Base]] = [
    Company,
    User,
    Job,
    Candidate,
    Application,
    CandidateStageHistory,
    Interview,
    Message,
    CandidateActivity,
    # No longer written (portal activity isn't tracked); listed so a reset clears rows from before.
    PortalSession,
    CandidateEngagementEvent,
]


@dataclass(frozen=True)
class Ago:
    minutes: int


@dataclass(frozen=True)
class OnDay:
    days: int
    at: str  # HH:MM UTC


def seed_id(kind: str, key: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"{kind}:{key}")


def email_for(first: str, last: str) -> str:
    ascii_name = unicodedata.normalize("NFD", f"{first} {last}").encode("ascii", "ignore").decode()
    local = ".".join(part for part in "".join(c if c.isalpha() else " " for c in ascii_name.lower()).split())
    return f"{local}@example.com"


@dataclass
class Recorder:
    """Appends rows for one application with deterministic ids."""

    rows: list[dict[str, Any]]
    kind: str
    key: str
    application_id: uuid.UUID

    def add(self, **values: Any) -> None:
        row_id = seed_id(self.kind, f"{self.key}:{len(self.rows)}")
        self.rows.append({"id": row_id, "application_id": self.application_id, **values})

    def add_event(self, kind: ActivityType, title: str, minutes: int, metadata: dict[str, Any] | None = None) -> None:
        self.add(activity_type=kind.value, title=title, description=None, metadata=metadata, created_at=Ago(minutes))


def company_row(company: CompanySeed) -> dict[str, Any]:
    """A companies row for a seeded employer, with the profile it approved for candidates."""
    return {
        "id": seed_id("company", company.key),
        "slug": company.key,
        "name": company.name,
        "logo_url": company.logo_url,
        "website": company.website,
        "overview": company.overview,
        "mission": company.mission,
        "highlights": [{"title": title, "description": text} for title, text in company.highlights],
        "products": [{"title": title, "description": text} for title, text in company.products],
        "culture": [{"title": title, "description": text} for title, text in company.values],
        "benefits": list(company.benefits),
        "benefits_scope": company.benefits_scope,
        "benefits_note": company.benefits_note,
        "locations": list(company.locations),
        "locations_note": company.locations_note,
        "hiring_process": list(company.hiring_process),
        "hiring_note": company.hiring_note,
        "links": [{"label": label, "url": url} for label, url in company.links],
        "source": company.source,
        "workspace_mode": company.workspace_mode,
        # Seeded employers stand for workspaces that already exist, which migration 029 keeps active and verified.
        "verified_at": Ago(company.created_days_ago * DAY),
        "created_at": Ago(company.created_days_ago * DAY),
        "updated_at": Ago(company.created_days_ago * DAY),
    }


def job_row(job: JobSeed, mode: WorkspaceMode) -> dict[str, Any]:
    """A jobs row for a seeded job, posted by a company that hires in `mode`."""
    low, high, currency, period = job.salary or (None, None, None, None)
    return {
        "id": seed_id("job", job.key),
        "company_id": seed_id("company", job.company),
        "external_id": None,
        "title": job.title,
        "department": job.department or None,
        "location": job.location,
        "description": job.description,
        "status": job.status,
        "employment_type": job.employment_type,
        "hiring_manager": job.hiring_manager,
        "pay": job.pay,
        "shift": job.shift,
        "work_days": list(job.work_days),
        "openings": job.openings,
        # The job board (migration 022): who posted it is how its company hires.
        "posted_by": JobSource.for_mode(mode),
        "work_arrangement": job.work_arrangement or WorkArrangement.mentioned_in(job.location),
        "salary_min": low,
        "salary_max": high,
        "salary_currency": currency,
        "salary_period": period,
        "visibility": JobVisibility.PUBLIC,
        "published_at": None if job.status == JobStatus.DRAFT else Ago(job.opened_days_ago * DAY),
        "expires_at": None,
        "created_at": Ago(job.opened_days_ago * DAY),
        "updated_at": Ago(job.opened_days_ago * DAY),
    }


def build_seed() -> dict[type[Base], list[dict[str, Any]]]:
    rows: dict[type[Base], list[dict[str, Any]]] = {table: [] for table in TABLES}
    recruiter_id = seed_id("user", RECRUITER["email"])
    # Each recruiter hires for one company, and sees that company's workspace only.
    recruiters = (
        (RECRUITER, "encord", 120),
        (NOVA_RECRUITER, "nova-ai", 90),
        (HARBOR_RECRUITER, "harbor-robotics", 60),
        (OPENAI_RECRUITER, "openai", 50),
        (ANTHROPIC_RECRUITER, "anthropic", 50),
        (GOOGLE_RECRUITER, "google", 50),
    )
    staff = [(person, company, days, UserRole.RECRUITER) for person, company, days in recruiters]
    staff.append((SAM, "sams-cafe", 40, UserRole.ADMIN))  # the owner: he may change how Sam's Cafe hires
    for person, company, days, role in staff:
        rows[User].append(
            {
                "id": seed_id("user", person["email"]),
                "email": person["email"],
                "full_name": person["full_name"],
                "role": role,
                "company_id": seed_id("company", company),
                "created_at": Ago(days * DAY),
                "updated_at": Ago(days * DAY),
            }
        )

    rows[Company].extend(company_row(company) for company in COMPANIES)

    job_ids: dict[str, uuid.UUID] = {}
    modes = {company.key: company.workspace_mode for company in COMPANIES}
    for job in (*JOBS, *SAMS_JOBS):
        job_ids[job.key] = seed_id("job", job.key)
        rows[Job].append(job_row(job, modes[job.company]))

    application_ids: dict[str, uuid.UUID] = {}
    confirmations: dict[str, int] = {}

    def add_candidate(seed: CandidateSeed, recruiter: uuid.UUID = recruiter_id) -> None:
        candidate_id = seed_id("candidate", seed.key)
        added = seed.added_minutes_ago
        rows[Candidate].append(
            {
                "id": candidate_id,
                "external_id": None,
                "first_name": seed.first_name,
                "last_name": seed.last_name,
                "email": email_for(seed.first_name, seed.last_name),
                "phone": seed.phone,
                "location": seed.location,
                "avatar_url": None,
                "headline": seed.headline,
                "resume_url": None,
                "pronouns": seed.pronouns,
                "skills": list(seed.skills),
                "created_at": Ago(added),
                "updated_at": Ago(added),
            }
        )
        _add_application(rows, seed.key, candidate_id, job_ids[seed.job], seed, recruiter, seed.phone)

    # In this order, so every row's id stays what it was when it was first seeded (see LATER_CANDIDATES).
    for seed in CANDIDATES:
        add_candidate(seed)
    phones = {seed.key: seed.phone for seed in (*CANDIDATES, *LATER_CANDIDATES)}
    for extra in APPLICATIONS:
        candidate_id = seed_id("candidate", extra.candidate)
        recruiter = seed_id("user", extra.recruiter)
        _add_application(rows, extra.key, candidate_id, job_ids[extra.job], extra, recruiter, phones[extra.candidate])
    for seed in LATER_CANDIDATES:
        add_candidate(seed)
    for seed in SAMS_APPLICANTS:
        add_candidate(seed, seed_id("user", SAM["email"]))
    for seed in (*CANDIDATES, *LATER_CANDIDATES, *APPLICATIONS, *SAMS_APPLICANTS):
        application_ids[seed.key] = seed_id("application", seed.key)
        confirmations[seed.key] = next(
            (e.minutes_ago for e in seed.events if e.type == ActivityType.INTERVIEW_CONFIRMED), DAY
        )

    for interview in INTERVIEWS:
        past = interview.days < 0
        rows[Interview].append(
            {
                "id": seed_id("interview", f"{interview.candidate}:{interview.title}"),
                "application_id": application_ids[interview.candidate],
                "title": interview.title,
                "interview_type": interview.interview_type,
                "scheduled_at": OnDay(interview.days, interview.at),
                "duration_minutes": interview.duration_minutes,
                "status": interview.status,
                "meeting_url": (
                    f"https://meet.example.com/{interview.candidate.replace('@', '-')}"
                    if interview.interview_type == InterviewType.VIDEO and interview.status != InterviewStatus.COMPLETED
                    else None
                ),
                "notes": interview.notes,
                "interviewers": list(interview.interviewers),
                "confirmed_at": (
                    (Ago((2 - interview.days) * DAY) if past else Ago(confirmations[interview.candidate]))
                    if interview.confirmed
                    else None
                ),
                "created_at": Ago((7 - interview.days) * DAY if past else 3 * DAY),
                "updated_at": Ago(-interview.days * DAY if past else 3 * DAY),
            }
        )

    for thread in THREADS:
        from_candidate = [m for m in thread.messages if m.sender == SenderType.CANDIDATE]
        unread = {id(m) for m in from_candidate[len(from_candidate) - thread.unread :]} if thread.unread else set()
        for index, message in enumerate(thread.messages):
            is_candidate = message.sender == SenderType.CANDIDATE
            # The candidate read a recruiter message by the time they replied to it.
            reply = next((m for m in thread.messages[index + 1 :] if m.sender == SenderType.CANDIDATE), None)
            if is_candidate:
                read_at = Ago(max(message.minutes_ago - 30, 0)) if id(message) not in unread else None
            else:
                read_at = Ago(reply.minutes_ago) if reply else None
            rows[Message].append(
                {
                    "id": seed_id("message", f"{thread.candidate}:{index}"),
                    "application_id": application_ids[thread.candidate],
                    "sender_type": message.sender,
                    "content": message.content,
                    "created_at": Ago(message.minutes_ago),
                    "read_at": read_at,
                }
            )

    # As migration 018 left real databases: a conversation the candidate already took part in stays open;
    # every other application waits for a recruiter to turn messaging on.
    talking = {
        application_ids[thread.candidate]
        for thread in THREADS
        if any(message.sender == SenderType.CANDIDATE for message in thread.messages)
    }
    for row in rows[Application]:
        row["candidate_messaging_enabled"] = row["id"] in talking

    upcoming = {i.candidate for i in INTERVIEWS if i.days > 0 and i.status == InterviewStatus.SCHEDULED}
    threaded = {thread.candidate for thread in THREADS}
    for seed in (*CANDIDATES, *LATER_CANDIDATES):
        if seed.key in threaded or seed.key in WAITING:
            continue
        for index, (minutes, text) in enumerate(_updates(seed, has_interview_booked=seed.key in upcoming)):
            rows[Message].append(
                {
                    "id": seed_id("message", f"{seed.key}:update:{index}"),
                    "application_id": application_ids[seed.key],
                    "sender_type": SenderType.RECRUITER,
                    "content": text.format(first=seed.first_name, job=seed.job),
                    "created_at": Ago(minutes),
                    "read_at": Ago(minutes - 60) if minutes > DAY else None,
                }
            )
    return rows


def _add_application(
    rows: dict[type[Base], list[dict[str, Any]]],
    key: str,
    candidate_id: uuid.UUID,
    job_id: uuid.UUID,
    seed: CandidateSeed | ApplicationSeed,
    recruiter_id: uuid.UUID,
    phone: str | None,
) -> None:
    """One application with its stage history and its timeline. phone: the number it came with."""
    application_id = seed_id("application", key)
    added = seed.added_minutes_ago
    latest = min((event.minutes_ago for event in seed.events), default=added)
    rows[Application].append(
        {
            "id": application_id,
            "candidate_id": candidate_id,
            "job_id": job_id,
            "stage": seed.stage,
            "source": seed.source,
            "applied_at": Ago(added),
            "updated_at": Ago(latest),
            "archived_at": None,
            "phone": phone,
            "availability": list(getattr(seed, "availability", ())),
            "experience_note": getattr(seed, "experience_note", None),
        }
    )
    history = Recorder(rows[CandidateStageHistory], "history", key, application_id)
    activity = Recorder(rows[CandidateActivity], "activity", key, application_id)
    history.add(previous_stage=None, new_stage=ApplicationStage.SOURCED, changed_by=recruiter_id, changed_at=Ago(added))
    activity.add_event(ActivityType.APPLICATION_CREATED, seed.created_title, added, {"source": seed.source})
    previous = ApplicationStage.SOURCED
    for stage, minutes in zip(PIPELINE[1 : PIPELINE.index(seed.stage) + 1], _moves(seed, latest), strict=True):
        history.add(previous_stage=previous, new_stage=stage, changed_by=recruiter_id, changed_at=Ago(minutes))
        activity.add_event(
            ActivityType.STAGE_CHANGED, f"Moved to {stage.label}", minutes, {"from": previous, "to": stage}
        )
        previous = stage
    for event in seed.events:
        activity.add_event(event.type, event.title, event.minutes_ago)


def _updates(seed: CandidateSeed, *, has_interview_booked: bool) -> list[tuple[int, str]]:
    """The recruiter's status updates to a candidate, oldest first, in minutes ago."""
    latest = min((event.minutes_ago for event in seed.events), default=seed.added_minutes_ago)
    stages = PIPELINE[1 : PIPELINE.index(seed.stage) + 1]
    updates = [
        (max(minutes - 120, minutes // 2), STAGE_UPDATES[stage])
        for stage, minutes in zip(stages, _moves(seed, latest), strict=True)
    ]
    if not updates and seed.added_minutes_ago > DAY:
        updates.append((seed.added_minutes_ago - 12 * 60, APPLIED_UPDATE))
    last = min((minutes for minutes, _ in updates), default=seed.added_minutes_ago)
    check_in = DAY + DAY // 2
    waited_too_long = last > 3 * DAY and seed.added_minutes_ago > check_in
    if (
        seed.stage != ApplicationStage.HIRED
        and not has_interview_booked
        and seed.key not in NO_FOLLOW_UP
        and waited_too_long
    ):
        updates.append((check_in, CHECK_IN))
    return sorted(updates, reverse=True)


def _moves(seed: CandidateSeed | ApplicationSeed, latest: int) -> list[int]:
    """Minutes ago for each stage move: as given, or spread between joining and the latest event."""
    count = PIPELINE.index(seed.stage)
    if seed.moves is not None:
        return list(seed.moves)
    span = seed.added_minutes_ago - latest
    return [round(seed.added_minutes_ago - span * (i + 1) / (count + 1)) for i in range(count)]


def resolve(value: Any, now: datetime) -> Any:
    if isinstance(value, Ago):
        return now - timedelta(minutes=value.minutes)
    if isinstance(value, OnDay):
        # Wall-clock time in the server's time zone, so a local demo shows interviews at 10:00, not
        # 10:00 UTC. A server running in UTC (as hosted ones do) keeps UTC.
        hours, minutes = (int(part) for part in value.at.split(":"))
        midnight = now.astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        return (midnight + timedelta(days=value.days, hours=hours, minutes=minutes)).astimezone(UTC)
    return value


async def load_seed(session: AsyncSession, now: datetime | None = None) -> None:
    now = now or utcnow()
    for table, items in build_seed().items():
        if not items:
            continue
        await session.execute(
            insert(table.__table__), [{key: resolve(value, now) for key, value in row.items()} for row in items]
        )
    await session.commit()


async def seed_if_empty(session: AsyncSession) -> bool:
    """Load the demo data unless the database already has jobs. Returns whether it loaded."""
    if await session.scalar(select(func.count()).select_from(Job)):
        return False
    await load_seed(session)
    return True


async def add_missing(session: AsyncSession, now: datetime | None = None) -> dict[str, int]:
    """Insert the demo rows the database doesn't have yet (matched by id), for one seeded before newer demo
    data (another employer, another application) was added. Nothing already there is changed or deleted,
    and it all goes in one transaction. Returns how many rows each table got."""
    now = now or utcnow()
    added: dict[str, int] = {}
    for table, items in build_seed().items():
        if not items:
            continue
        existing = set((await session.scalars(select(table.__table__.c.id))).all())
        new = [row for row in items if row["id"] not in existing]
        if new:
            await session.execute(
                insert(table.__table__), [{key: resolve(value, now) for key, value in row.items()} for row in new]
            )
            added[table.__tablename__] = len(new)
    await session.commit()
    return added


async def reset_and_seed(session: AsyncSession) -> None:
    """Replace everything with the demo data. Sign-in links are kept: whoever was linked to Alex Chen
    or a demo candidate before the reset still is afterwards."""
    links = (await session.execute(select(User.email, User.auth_user_id).where(User.auth_user_id.is_not(None)))).all()
    for table in [AIAnalysis, *reversed(TABLES)]:
        await session.execute(delete(table))
    await load_seed(session)
    for email, auth_user_id in links:
        try:
            await link_account(session, email, auth_user_id)
        except AccountLinkError:  # that person isn't in the demo data
            await session.rollback()


# SQL output for supabase/seed.sql


def render_sql() -> str:
    lines = [
        "-- Hirvello demo data: the recruiter dashboard's candidates, jobs, interviews and threads.",
        "-- Generated by `python -m app.db.seed --sql ../supabase/seed.sql` from backend/app/db/seed_data.py.",
        "-- Edit the Python data and regenerate rather than editing this file.",
        "-- Times are relative to now(), so the demo always looks current.",
        "",
        "begin;",
        "",
    ]
    for table, items in build_seed().items():
        if not items:
            continue
        columns = list(items[0])
        lines.append(f"insert into public.{table.__tablename__} ({', '.join(columns)}) values")
        values = [f"  ({', '.join(_literal(row[column]) for column in columns)})" for row in items]
        lines.append(",\n".join(values) + ";")
        lines.append("")
    lines.append("commit;")
    return "\n".join(lines) + "\n"


def _literal(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, Ago):
        return f"now() - interval '{value.minutes} minutes'"
    if isinstance(value, OnDay):
        hours, minutes = value.at.split(":")
        return f"date_trunc('day', now()) + interval '{value.days} days {int(hours)} hours {int(minutes)} minutes'"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, list | dict):
        return f"{_quote(json.dumps(value, ensure_ascii=False))}::jsonb"
    if isinstance(value, StrEnum | uuid.UUID | str):
        return _quote(str(value))
    raise TypeError(f"Can't write {value!r} as SQL")


def _quote(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


async def _seed_database(reset: bool, missing: bool = False) -> None:
    from app.core.database import create_tables, dispose_engine, get_engine, get_sessionmaker

    engine = get_engine()
    if engine.dialect.name == "sqlite":
        await create_tables(engine)
    async with get_sessionmaker()() as session:
        if missing:
            added = await add_missing(session)
            where = engine.url.render_as_string(hide_password=True)
            summary = (
                ", ".join(f"{count} {table}" for table, count in added.items()) or "nothing; it has every demo row"
            )
            print(f"Added to {where}: {summary}.")
        elif reset:
            await reset_and_seed(session)
            print(f"Replaced the data in {engine.url.render_as_string(hide_password=True)} with the demo pipeline.")
        elif await seed_if_empty(session):
            print(f"Loaded the demo pipeline into {engine.url.render_as_string(hide_password=True)}.")
        else:
            print("The database already has data, so nothing was loaded. Use --reset to replace it.")
    await dispose_engine()


def main() -> None:
    parser = argparse.ArgumentParser(description="Load the Hirvello demo pipeline.")
    parser.add_argument("--reset", action="store_true", help="delete all existing data first")
    parser.add_argument("--sql", type=Path, metavar="FILE", help="write the seed as SQL to FILE instead")
    parser.add_argument(
        "--add-missing", action="store_true", help="add only the demo rows the database doesn't have yet"
    )
    args = parser.parse_args()
    if args.sql:
        args.sql.write_text(render_sql(), encoding="utf-8")
        print(f"Wrote {args.sql}")
        return
    asyncio.run(_seed_database(args.reset, args.add_missing))


if __name__ == "__main__":
    main()
