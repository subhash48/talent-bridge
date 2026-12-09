"""Hirvello Gigs: posting requests, finding them, responding, talking, choosing someone, and keeping it safe.

Ownership is checked on every change: only a request's owner edits, publishes, closes it or changes a response's
status; only the responder withdraws their response; only the two people in a conversation read or write it. A
block stops both ways: no new responses, no messages. Three reports from different people take a request off
the list until an operator looks (python -m app.db.gig_moderation). Everyone is shown by first name and last
initial; contact details are never shown.
"""

import uuid
from datetime import date, timedelta

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, UnprocessableError
from app.core.rate_limit import RateLimiter
from app.models import Candidate, Gig, GigBlock, GigMessage, GigReport, GigResponse, SavedGig
from app.models.base import utcnow
from app.schemas.gigs import (
    CATEGORY_LABELS,
    BlockOut,
    CloseIn,
    GigCreate,
    GigDetail,
    GigFields,
    GigPage,
    GigQuery,
    GigSummary,
    GigUpdate,
    MessageIn,
    MessageOut,
    Person,
    ReportIn,
    ResponseCreate,
    ResponseOut,
    ResponseStatusIn,
    Thread,
)
from app.services.gigs import policy

REPORTS_TO_HOLD = 3
NOT_FOUND = "That request isn't available."
creating = RateLimiter(
    10, 86_400, "You've created a lot of requests today. Try again tomorrow.", code="too_many_requests"
)
responding = RateLimiter(
    20, 3600, "You've responded to a lot of requests this hour. Try again later.", code="too_many_responses"
)
messaging = RateLimiter(60, 3600, "You've sent a lot of messages this hour. Try again later.", code="too_many_messages")


# How people are shown


def person(candidate: Candidate, *, with_profile: bool = False) -> Person:
    initial = f" {candidate.last_name[0]}." if candidate.last_name else ""
    return Person(
        display_name=f"{candidate.first_name}{initial}",
        member_since=candidate.created_at,
        email_verified=candidate.user_id is not None,  # an account exists only once its email is verified
        headline=candidate.headline if with_profile else None,
        skills=list(candidate.skills or [])[:10] if with_profile else [],
    )


async def _people(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, Candidate]:
    if not ids:
        return {}
    return {
        candidate.id: candidate for candidate in await session.scalars(select(Candidate).where(Candidate.id.in_(ids)))
    }


def _summary(gig: Gig, owner: Candidate) -> GigSummary:
    excerpt = " ".join(gig.description.split())
    return GigSummary(
        id=gig.id,
        title=gig.title,
        category=gig.category,  # type: ignore[arg-type]
        category_label=CATEGORY_LABELS[gig.category],
        mode=gig.mode,  # type: ignore[arg-type]
        location=gig.location,
        budget_min=gig.budget_min,
        budget_max=gig.budget_max,
        currency=gig.currency,
        payment_unit=gig.payment_unit,  # type: ignore[arg-type]
        recurrence=gig.recurrence,  # type: ignore[arg-type]
        sessions_per_week=gig.sessions_per_week,
        schedule=gig.schedule,
        skills=gig.skills or [],
        deadline=gig.deadline,
        published_at=gig.published_at,
        status=gig.status,  # type: ignore[arg-type]
        owner=person(owner),
        excerpt=excerpt[:220] + ("…" if len(excerpt) > 220 else ""),
    )


# Listing


def _listed(today: date) -> list[ColumnElement[bool]]:
    return [Gig.status == "published", or_(Gig.deadline.is_(None), Gig.deadline >= today)]


def _contains(text: str) -> str:
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def search(session: AsyncSession, query: GigQuery, viewer: Candidate | None = None) -> GigPage:
    filters = _listed(utcnow().date())
    for word in (query.q or "").split()[:8]:
        pattern = _contains(word)
        filters.append(or_(Gig.title.ilike(pattern, escape="\\"), Gig.description.ilike(pattern, escape="\\")))
    if query.category:
        filters.append(Gig.category == query.category)
    if query.mode == "remote":
        filters.append(Gig.mode.in_(("remote", "either")))
    elif query.mode == "in_person":
        filters.append(Gig.mode.in_(("in_person", "either")))
    if query.location:
        filters.append(Gig.location.ilike(_contains(query.location), escape="\\"))
    if query.payment_unit:
        filters.append(Gig.payment_unit == query.payment_unit)
    if query.budget_min is not None:
        filters.append(func.coalesce(Gig.budget_max, Gig.budget_min) >= query.budget_min)
    if query.recurrence:
        filters.append(Gig.recurrence == query.recurrence)
    if viewer is not None:
        blocked = await _blocked_ids(session, viewer.id)
        if blocked:
            filters.append(Gig.owner_id.not_in(blocked))
    total = await session.scalar(select(func.count()).select_from(Gig).where(*filters)) or 0
    gigs = list(
        await session.scalars(
            select(Gig)
            .where(*filters)
            .order_by(Gig.published_at.desc(), Gig.id)
            .limit(query.limit)
            .offset(query.offset)
        )
    )
    owners = await _people(session, {gig.owner_id for gig in gigs})
    return GigPage(
        items=[_summary(gig, owners[gig.owner_id]) for gig in gigs], total=total, limit=query.limit, offset=query.offset
    )


async def detail(session: AsyncSession, gig_id: uuid.UUID, viewer: Candidate | None = None) -> GigDetail:
    """A listed request, or any of the viewer's own (with its response count and moderation note)."""
    gig = await session.get(Gig, gig_id)
    is_owner = viewer is not None and gig is not None and gig.owner_id == viewer.id
    listed = gig is not None and gig.status == "published" and (gig.deadline is None or gig.deadline >= utcnow().date())
    if gig is None or not (listed or is_owner) or gig.status == "removed" and not is_owner:
        raise NotFoundError(NOT_FOUND, code="gig_not_found")
    if viewer is not None and not is_owner and gig.owner_id in await _blocked_ids(session, viewer.id):
        raise NotFoundError(NOT_FOUND, code="gig_not_found")
    owner = (await _people(session, {gig.owner_id}))[gig.owner_id]
    mine = None
    saved = False
    if viewer is not None and not is_owner:
        mine = await session.scalar(
            select(GigResponse.id).where(GigResponse.gig_id == gig.id, GigResponse.responder_id == viewer.id)
        )
        saved = bool(
            await session.scalar(
                select(SavedGig.id).where(SavedGig.gig_id == gig.id, SavedGig.candidate_id == viewer.id)
            )
        )
    count = None
    if is_owner:
        count = (
            await session.scalar(select(func.count()).select_from(GigResponse).where(GigResponse.gig_id == gig.id)) or 0
        )
    return GigDetail(
        **_summary(gig, owner).model_dump(),
        description=gig.description,
        duration=gig.duration,
        contact_preference=gig.contact_preference,  # type: ignore[arg-type]
        response_count=count,
        is_owner=is_owner,
        my_response_id=mine,
        saved=saved,
        moderation_note=gig.moderation_note if is_owner else None,
    )


# Posting


async def _own_gig(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID) -> Gig:
    gig = await session.get(Gig, gig_id)
    if gig is None or gig.owner_id != candidate.id:
        raise NotFoundError(NOT_FOUND, code="gig_not_found")  # someone else's is as good as missing
    return gig


def _fields(gig: Gig) -> GigFields:
    return GigFields.model_validate(
        {name: getattr(gig, name) for name in GigFields.model_fields}  # type: ignore[attr-defined]
    )


def _refuse(fields: GigFields) -> bool:
    problems, needs_review = policy.check(fields)
    if problems:
        raise UnprocessableError(" ".join(problems), code="gig_not_allowed", details={"problems": problems})
    return needs_review


async def my_gigs(session: AsyncSession, candidate: Candidate) -> list[GigDetail]:
    gigs = list(
        await session.scalars(
            select(Gig).where(Gig.owner_id == candidate.id, Gig.status != "removed").order_by(Gig.updated_at.desc())
        )
    )
    return [await detail(session, gig.id, candidate) for gig in gigs]


async def create(session: AsyncSession, candidate: Candidate, body: GigCreate) -> GigDetail:
    """A new request, as a draft: nothing is listed until it's published."""
    creating.check(str(candidate.id))
    _refuse(body)
    gig = Gig(id=uuid.uuid4(), owner_id=candidate.id, status="draft", **body.model_dump())
    session.add(gig)
    await session.commit()
    return await detail(session, gig.id, candidate)


async def update(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID, body: GigUpdate) -> GigDetail:
    gig = await _own_gig(session, candidate, gig_id)
    if gig.status not in ("draft", "published"):
        raise ConflictError("Only a draft or a listed request can be edited.", code="gig_not_editable")
    merged = GigFields.model_validate({**_fields(gig).model_dump(), **body.model_dump(exclude_unset=True)})
    needs_review = _refuse(merged)
    for name, value in merged.model_dump().items():
        setattr(gig, name, value)
    if gig.status == "published" and needs_review:
        gig.status, gig.moderation_note = "under_review", "Held for a quick review because of its budget."
    gig.updated_at = utcnow()
    await session.commit()
    return await detail(session, gig.id, candidate)


async def publish(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID) -> GigDetail:
    """List a draft, after the same checks as posting. An unusual budget is held for review instead."""
    gig = await _own_gig(session, candidate, gig_id)
    if gig.status != "draft":
        raise ConflictError("Only a draft can be published.", code="gig_not_draft")
    fields = _fields(gig)
    needs_review = _refuse(fields)
    fingerprint = policy.fingerprint(fields)
    recent = await session.scalars(
        select(Gig).where(
            Gig.owner_id == candidate.id,
            Gig.id != gig.id,
            Gig.status.in_(("published", "under_review")),
            Gig.published_at >= utcnow() - timedelta(days=30),
        )
    )
    if any(policy.fingerprint(_fields(other)) == fingerprint for other in recent):
        raise ConflictError("You've already posted this request. Edit that one instead.", code="duplicate_gig")
    now = utcnow()
    gig.published_at = now
    gig.updated_at = now
    if needs_review:
        gig.status, gig.moderation_note = "under_review", "Held for a quick review because of its budget."
    else:
        gig.status, gig.moderation_note = "published", None
    await session.commit()
    return await detail(session, gig.id, candidate)


async def close(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID, body: CloseIn) -> GigDetail:
    gig = await _own_gig(session, candidate, gig_id)
    if gig.status in ("closed", "removed"):
        return await detail(session, gig.id, candidate)
    gig.status, gig.close_reason, gig.closed_at, gig.updated_at = "closed", body.reason, utcnow(), utcnow()
    await session.commit()
    return await detail(session, gig.id, candidate)


# Responding


async def _blocked_ids(session: AsyncSession, candidate_id: uuid.UUID) -> set[uuid.UUID]:
    """Everyone this person blocked or was blocked by: blocks work both ways."""
    rows = await session.execute(
        select(GigBlock.blocker_id, GigBlock.blocked_id).where(
            or_(GigBlock.blocker_id == candidate_id, GigBlock.blocked_id == candidate_id)
        )
    )
    return {blocked if blocker == candidate_id else blocker for blocker, blocked in rows.all()}


async def _response_out(session: AsyncSession, response: GigResponse, viewer: Candidate) -> ResponseOut:
    gig = response.gig
    people = await _people(session, {response.responder_id, gig.owner_id})
    viewer_is_owner = gig.owner_id == viewer.id
    other = response.responder_id if viewer_is_owner else gig.owner_id
    unread = await session.scalar(
        select(func.count())
        .select_from(GigMessage)
        .where(GigMessage.response_id == response.id, GigMessage.sender_id != viewer.id, GigMessage.read_at.is_(None))
    )
    return ResponseOut(
        id=response.id,
        gig_id=gig.id,
        gig_title=gig.title,
        status=response.status,  # type: ignore[arg-type]
        message=response.message,
        proposed_rate=response.proposed_rate,
        availability=response.availability,
        created_at=response.created_at,
        updated_at=response.updated_at,
        responder=person(people[response.responder_id], with_profile=True) if viewer_is_owner else None,
        requester=person(people[gig.owner_id]) if not viewer_is_owner else None,
        unread=unread or 0,
        blocked=other in await _blocked_ids(session, viewer.id),
    )


async def respond(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID, body: ResponseCreate) -> ResponseOut:
    responding.check(str(candidate.id))
    gig = await session.get(Gig, gig_id)
    if gig is None or gig.status != "published" or (gig.deadline and gig.deadline < utcnow().date()):
        raise NotFoundError(NOT_FOUND, code="gig_not_found")
    if gig.owner_id == candidate.id:
        raise ConflictError("You can't respond to your own request.", code="own_gig")
    if gig.owner_id in await _blocked_ids(session, candidate.id):
        raise NotFoundError(NOT_FOUND, code="gig_not_found")
    if await session.scalar(
        select(GigResponse.id).where(GigResponse.gig_id == gig.id, GigResponse.responder_id == candidate.id)
    ):
        raise ConflictError("You've already responded to this request.", code="already_responded")
    if policy.has_contact(" ".join(filter(None, [body.message, body.proposed_rate, body.availability]))):
        raise UnprocessableError(policy.CONTACT, code="contact_details")
    response = GigResponse(
        id=uuid.uuid4(), gig_id=gig.id, responder_id=candidate.id, status="submitted", **body.model_dump()
    )
    session.add(response)
    await session.commit()
    await session.refresh(response)
    return await _response_out(session, response, candidate)


async def _own_response(session: AsyncSession, candidate: Candidate, response_id: uuid.UUID) -> GigResponse:
    """A response the candidate is part of (as the requester or the responder). 404 otherwise."""
    response = await session.get(GigResponse, response_id)
    if response is None or candidate.id not in (response.responder_id, response.gig.owner_id):
        raise NotFoundError("Response not found.", code="response_not_found")
    return response


async def responses_to(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID) -> list[ResponseOut]:
    gig = await _own_gig(session, candidate, gig_id)
    rows = await session.scalars(
        select(GigResponse).where(GigResponse.gig_id == gig.id).order_by(GigResponse.created_at)
    )
    return [await _response_out(session, row, candidate) for row in rows]


async def my_responses(session: AsyncSession, candidate: Candidate) -> list[ResponseOut]:
    rows = await session.scalars(
        select(GigResponse).where(GigResponse.responder_id == candidate.id).order_by(GigResponse.created_at.desc())
    )
    return [await _response_out(session, row, candidate) for row in rows]


async def set_status(
    session: AsyncSession, candidate: Candidate, response_id: uuid.UUID, body: ResponseStatusIn
) -> ResponseOut:
    """The requester shortlists, selects or declines a response."""
    response = await _own_response(session, candidate, response_id)
    if response.gig.owner_id != candidate.id:
        raise ForbiddenError("Only the person who posted the request can do that.", code="not_requester")
    if response.status == "withdrawn":
        raise ConflictError("This response was withdrawn.", code="response_withdrawn")
    response.status, response.updated_at = body.status, utcnow()
    await session.commit()
    return await _response_out(session, response, candidate)


async def withdraw(session: AsyncSession, candidate: Candidate, response_id: uuid.UUID) -> ResponseOut:
    response = await _own_response(session, candidate, response_id)
    if response.responder_id != candidate.id:
        raise ForbiddenError("Only the person who responded can withdraw it.", code="not_responder")
    response.status, response.updated_at = "withdrawn", utcnow()
    await session.commit()
    return await _response_out(session, response, candidate)


# Messages


async def thread(session: AsyncSession, candidate: Candidate, response_id: uuid.UUID) -> Thread:
    response = await _own_response(session, candidate, response_id)
    rows = list(
        await session.scalars(
            select(GigMessage).where(GigMessage.response_id == response.id).order_by(GigMessage.created_at)
        )
    )
    now = utcnow()
    for row in rows:
        if row.sender_id != candidate.id and row.read_at is None:
            row.read_at = now
    await session.commit()
    out = await _response_out(session, response, candidate)
    can_send, note = _can_send(response, out.blocked)
    return Thread(
        response=out,
        messages=[
            MessageOut(id=row.id, mine=row.sender_id == candidate.id, body=row.body, created_at=row.created_at)
            for row in rows
        ],
        can_send=can_send,
        note=note,
    )


def _can_send(response: GigResponse, blocked: bool) -> tuple[bool, str | None]:
    if blocked:
        return False, "One of you has blocked the other, so messages are off."
    if response.status in ("withdrawn", "declined"):
        return False, "This response is closed, so messages are off."
    if response.gig.status in ("closed", "removed") and response.status != "selected":
        return False, "This request is closed."
    return True, "Keep payment and personal details private until you've agreed. Hirvello doesn't handle payments."


async def send(session: AsyncSession, candidate: Candidate, response_id: uuid.UUID, body: MessageIn) -> Thread:
    messaging.check(str(candidate.id))
    response = await _own_response(session, candidate, response_id)
    other = response.gig.owner_id if response.responder_id == candidate.id else response.responder_id
    can_send, note = _can_send(response, other in await _blocked_ids(session, candidate.id))
    if not can_send:
        raise ConflictError(note or "Messages are off.", code="messages_off")
    session.add(
        GigMessage(
            id=uuid.uuid4(), response_id=response.id, sender_id=candidate.id, body=body.body, created_at=utcnow()
        )
    )
    await session.commit()
    return await thread(session, candidate, response.id)


# Safety


async def report(session: AsyncSession, candidate: Candidate, body: ReportIn) -> dict[str, str]:
    """Report a request or a response. Three reports from different people hold a request for review."""
    gig_id = body.gig_id
    if body.response_id is not None:
        response = await _own_response(session, candidate, body.response_id)
        gig_id = None
    else:
        gig = await session.get(Gig, body.gig_id)
        if gig is None or gig.status == "removed":
            raise NotFoundError(NOT_FOUND, code="gig_not_found")
        if gig.owner_id == candidate.id:
            raise ConflictError("You can't report your own request.", code="own_gig")
        response = None
    target = (GigReport.gig_id == gig_id) if gig_id else (GigReport.response_id == body.response_id)
    if await session.scalar(select(GigReport.id).where(GigReport.reporter_id == candidate.id, target)):
        return {"status": "already_reported"}
    session.add(
        GigReport(
            id=uuid.uuid4(),
            reporter_id=candidate.id,
            gig_id=gig_id,
            response_id=response.id if response else None,
            reason=body.reason,
            details=body.details,
            created_at=utcnow(),
        )
    )
    if gig_id:
        gig = await session.get(Gig, gig_id)
        assert gig is not None
        gig.report_count += 1
        if gig.report_count >= REPORTS_TO_HOLD and gig.status == "published":
            gig.status, gig.moderation_note = (
                "under_review",
                "Reported by several people; held until a person reviews it.",
            )
    await session.commit()
    return {"status": "reported"}


async def block(session: AsyncSession, candidate: Candidate, response_id: uuid.UUID) -> list[BlockOut]:
    response = await _own_response(session, candidate, response_id)
    other = response.gig.owner_id if response.responder_id == candidate.id else response.responder_id
    if not await session.scalar(
        select(GigBlock.id).where(GigBlock.blocker_id == candidate.id, GigBlock.blocked_id == other)
    ):
        session.add(GigBlock(id=uuid.uuid4(), blocker_id=candidate.id, blocked_id=other, created_at=utcnow()))
        await session.commit()
    return await blocks(session, candidate)


async def blocks(session: AsyncSession, candidate: Candidate) -> list[BlockOut]:
    rows = list(
        await session.scalars(
            select(GigBlock).where(GigBlock.blocker_id == candidate.id).order_by(GigBlock.created_at.desc())
        )
    )
    people = await _people(session, {row.blocked_id for row in rows})
    return [
        BlockOut(id=row.id, display_name=person(people[row.blocked_id]).display_name, created_at=row.created_at)
        for row in rows
    ]


async def unblock(session: AsyncSession, candidate: Candidate, block_id: uuid.UUID) -> list[BlockOut]:
    row = await session.get(GigBlock, block_id)
    if row is None or row.blocker_id != candidate.id:
        raise NotFoundError("Block not found.", code="block_not_found")
    await session.delete(row)
    await session.commit()
    return await blocks(session, candidate)


# Saved requests


async def save(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID) -> None:
    await detail(session, gig_id, candidate)  # 404 unless it's listed (or theirs)
    if not await session.scalar(
        select(SavedGig.id).where(SavedGig.candidate_id == candidate.id, SavedGig.gig_id == gig_id)
    ):
        session.add(SavedGig(id=uuid.uuid4(), candidate_id=candidate.id, gig_id=gig_id, created_at=utcnow()))
        await session.commit()


async def unsave(session: AsyncSession, candidate: Candidate, gig_id: uuid.UUID) -> None:
    row = await session.scalar(select(SavedGig).where(SavedGig.candidate_id == candidate.id, SavedGig.gig_id == gig_id))
    if row is not None:
        await session.delete(row)
        await session.commit()


async def saved(session: AsyncSession, candidate: Candidate) -> list[GigSummary]:
    rows = await session.scalars(
        select(Gig)
        .join(SavedGig, SavedGig.gig_id == Gig.id)
        .where(SavedGig.candidate_id == candidate.id, *_listed(utcnow().date()))
        .order_by(SavedGig.created_at.desc())
    )
    gigs = list(rows)
    owners = await _people(session, {gig.owner_id for gig in gigs})
    return [_summary(gig, owners[gig.owner_id]) for gig in gigs]
