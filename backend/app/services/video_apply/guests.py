"""Applying on video without an account.

The applicant is who the email says, as with the résumé form (services/careers.apply): the application they send is
created straight away and their candidate portal link goes to that email. While they record, their draft is opened by
a random token only their browser holds (sent as X-Application-Token); the database keeps only its SHA-256, so a
copy of the database opens nothing. The token opens that one draft and nothing else: no other application, no
career profile, no other recording.

Someone who has signed in to Hirvello with that email before signs in to apply (409 sign_in_required), so a guest can
never reach an account's own draft. Starting again with the same email as a guest starts the guest draft over (its
recordings deleted, a new token): a guest's draft can't be opened by knowing an email.
"""

import hashlib
import hmac
import secrets
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import PortalAccountStatus, UserRole
from app.core.errors import ConflictError, NotFoundError
from app.models import ApplicationDraft, Candidate, User
from app.models.base import utcnow
from app.schemas.video_apply import GuestStartIn, GuestStartOut
from app.services import careers
from app.services.ai.router import ModelRouter
from app.services.intake import drafts
from app.services.questions import sets
from app.services.video_apply import flow

TOKEN_HEADER = "X-Application-Token"


class SignInRequired(ConflictError):
    code = "sign_in_required"


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def split_name(full_name: str) -> tuple[str, str]:
    first, _, rest = " ".join(full_name.split()).partition(" ")
    return first[:100], rest[:100]


async def start(
    session: AsyncSession, router: ModelRouter | None, storage: object, job_id: uuid.UUID, body: GuestStartIn
) -> GuestStartOut:
    job = await careers._job_taking_applications(session, job_id)
    found = await sets.offering(session, job)
    if found is None:
        raise flow.VideoUnavailable(flow.NOT_OFFERED)
    email = body.email
    staff = await session.scalar(select(User).where(User.email == email, User.role != UserRole.CANDIDATE))
    if staff is not None:
        raise careers.EmailNotAccepted("Apply with a personal email address, not a staff account.")
    await careers._lock_email(session, email)
    candidate = await session.scalar(select(Candidate).where(Candidate.email == email))
    if candidate is None:
        first, last = split_name(body.full_name)
        candidate = Candidate(
            first_name=first,
            last_name=last,
            email=email,
            phone=body.phone,
            portal_status=PortalAccountStatus.PENDING_INVITATION,
        )
        session.add(candidate)
        await session.flush()
    elif candidate.user_id is not None or candidate.portal_status == PortalAccountStatus.ACTIVE:
        raise SignInRequired("You have a Hirvello account with this email. Sign in to apply.")
    existing = await session.scalar(
        select(ApplicationDraft).where(ApplicationDraft.candidate_id == candidate.id, ApplicationDraft.job_id == job.id)
    )
    if (
        existing is not None
        and existing.status == "open"
        and flow.is_questions(existing)
        and not (existing.details or {}).get("guest")
    ):
        raise SignInRequired("You started this application signed in. Sign in to carry on.")
    token = secrets.token_urlsafe(32)
    contact = {
        "full_name": body.full_name,
        "email": email,
        "phone": body.phone,
        "availability": [day.value for day in body.availability],
    }
    draft = await flow.begin(
        session,
        storage,
        candidate,
        job,
        found,
        body,
        contact,
        guest={"token": digest(token), "started_at": utcnow().isoformat()},
    )
    await session.commit()
    await session.refresh(draft)
    return GuestStartOut(draft=flow.view(draft, job, await drafts.media_of(session, draft), router), token=token)


async def candidate_for(session: AsyncSession, draft_id: uuid.UUID, token: str | None) -> Candidate:
    """Who a guest's token says they are, for this one draft; 404 for anything else, as if it didn't exist."""
    draft = await session.get(ApplicationDraft, draft_id)
    stored = ((draft.details or {}).get("guest") or {}).get("token") if draft is not None else None
    if draft is None or not stored or not token or not hmac.compare_digest(str(stored), digest(token)):
        raise NotFoundError("We couldn't find that application.", code="draft_not_found")
    candidate = await session.get(Candidate, draft.candidate_id)
    if candidate is None:
        raise NotFoundError("We couldn't find that application.", code="draft_not_found")
    return candidate
