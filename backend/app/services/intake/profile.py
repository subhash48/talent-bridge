"""The candidate's own career profile: the work examples they confirmed in earlier applications, kept so the next
application starts from them and asks only what is specific to the new role.

It belongs to the candidate. They read it, change it and delete it; no employer query can load it
(core/tenancy.py), and an employer only ever sees what a submitted application included. An example enters the
profile when the candidate submits an application that includes it, as they left it after reviewing.

A profile example keeps the confirmed details and not the passage of the earlier answer they were read from: that
answer was given to another employer. In a new application its details are marked as coming from the profile.
"""

import copy
import uuid
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.models import Candidate, CandidateCareerProfile
from app.schemas.intake import CareerProfileOut, CareerProfileUpdate
from app.services.evidence.criteria import Criterion
from app.services.intake import clarify, drafts, statements, text

MAX_EXPERIENCES = 40


async def _row(session: AsyncSession, candidate: Candidate) -> CandidateCareerProfile | None:
    return await session.scalar(
        select(CandidateCareerProfile).where(CandidateCareerProfile.candidate_id == candidate.id)
    )


def _key(statement: dict[str, Any]) -> str:
    """What makes two examples the same one: its name, else what happened, else what they did."""
    return text.normalise(
        statements.value(statement, "title")
        or statements.value(statement, "outcome")
        or statements.value(statement, "action")
        or ""
    )


def _as_profile(statement: dict[str, Any], statement_id: str) -> dict[str, Any]:
    kept = statements.empty(statement_id, "profile")
    for name in statements.FIELDS:
        value = statements.value(statement, name)
        if value:
            kept["fields"][name] = statements.field(value, "profile")
    kept["tools"] = {"value": statements.tools(statement), "source": "profile", "edited": False, "original": None}
    return kept


def out(row: CandidateCareerProfile | None) -> CareerProfileOut:
    if row is None:
        return CareerProfileOut(experiences=[], skills=[], revision=1, updated_at=None)
    return CareerProfileOut(
        experiences=[drafts.statement_out(item) for item in row.experiences],
        skills=[str(skill) for skill in row.skills],
        revision=row.revision,
        updated_at=row.updated_at,
    )


async def get(session: AsyncSession, candidate: Candidate) -> CareerProfileOut:
    return out(await _row(session, candidate))


async def seed(session: AsyncSession, candidate: Candidate, criteria: list[Criterion]) -> dict[str, Any]:
    """A new draft's starting details: the profile's examples, each one included only if it names something the
    job's approved criteria name. The candidate sees them all and decides; the rest are one tap away."""
    row = await _row(session, candidate)
    if row is None:
        return {"statements": [], "skills": []}
    brought = []
    for number, item in enumerate(row.experiences[: statements.MAX_STATEMENTS], start=1):
        statement = _as_profile(item, f"p{number}")
        statement["include"] = bool(criteria) and clarify._relevant(statement, criteria)
        brought.append(statement)
    return {"statements": brought, "skills": []}


async def absorb(
    session: AsyncSession, candidate: Candidate, included: list[dict[str, Any]], skills: list[str]
) -> None:
    """Keep what a submitted application included: a new example is added, one already there takes the newer
    details. Flushes with the caller's transaction."""
    row = await _row(session, candidate)
    if row is None:
        row = CandidateCareerProfile(id=uuid.uuid4(), candidate_id=candidate.id, experiences=[], skills=[], revision=1)
        session.add(row)
    experiences = copy.deepcopy(row.experiences)
    by_key = {_key(item): item for item in experiences if _key(item)}
    for statement in included:
        key = _key(statement)
        if not key:
            continue
        fresh = _as_profile(statement, "")
        existing = by_key.get(key)
        if existing is None:
            if len(experiences) >= MAX_EXPERIENCES:
                continue
            experiences.append(fresh)
            by_key[key] = fresh
            continue
        for name in statements.FIELDS:
            if statements.value(fresh, name):
                existing["fields"][name] = fresh["fields"][name]
        if statements.tools(fresh):
            existing["tools"] = fresh["tools"]
    for number, item in enumerate(experiences, start=1):
        item["id"] = f"e{number}"
    row.experiences = experiences
    row.skills = list(dict.fromkeys([*(str(skill) for skill in row.skills), *skills]))[: statements.MAX_SKILLS]
    row.revision += 1


async def update(session: AsyncSession, candidate: Candidate, body: CareerProfileUpdate) -> CareerProfileOut:
    """Replace the profile with what the candidate left after editing it."""
    row = await _row(session, candidate)
    if row is None:
        row = CandidateCareerProfile(id=uuid.uuid4(), candidate_id=candidate.id, experiences=[], skills=[], revision=1)
        session.add(row)
    elif body.revision != row.revision:
        raise ConflictError("Your profile was changed in another tab. Reload it to carry on.", code="stale_profile")
    by_id = {item["id"]: item for item in row.experiences}
    kept: list[dict[str, Any]] = []
    for item in body.experiences[:MAX_EXPERIENCES]:
        if item.remove:
            continue
        statement = copy.deepcopy(by_id[item.id]) if item.id in by_id else statements.empty("", "profile")
        for name, value in item.fields.items():
            statement["fields"][name] = statements.field(value[: statements.LIMITS[name]] if value else None, "profile")
        if item.tools is not None:
            statements.set_tools(statement, item.tools, by_candidate=False)
            statement["tools"]["source"] = "profile"
        if any(statements.value(statement, name) for name in statements.FIELDS):
            kept.append(statement)
    for number, statement in enumerate(kept, start=1):
        statement["id"] = f"e{number}"
    row.experiences = kept
    row.skills = list(dict.fromkeys(skill for skill in body.skills if skill))
    row.revision += 1
    await session.commit()
    await session.refresh(row)
    return out(row)


async def remove(session: AsyncSession, candidate: Candidate) -> None:
    """Delete the whole profile. Applications already submitted keep what they included."""
    await session.execute(delete(CandidateCareerProfile).where(CandidateCareerProfile.candidate_id == candidate.id))
    await session.commit()
