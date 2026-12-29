"""What's waiting for a candidate across Hirvello, for the bell in their portal: a hiring team's questions about an
application, a request to open the recording they applied with, gig messages and responses, being chosen for a
gig, and new jobs matching an alert.

Derived from the records each time, never stored: answering, reading or marking as seen is what clears one. Messages,
interviews and stage changes come with /candidate/me and aren't repeated here.
"""

from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Application,
    Candidate,
    ClarificationRequest,
    Company,
    Gig,
    GigMessage,
    GigResponse,
    Job,
    MediaAccessGrant,
)
from app.models.base import utcnow
from app.schemas.notices import Notice
from app.services import career
from app.services.gigs import service as gigs

CHOSEN_FOR = timedelta(days=14)  # "you were chosen" is news for this long


def _count(number: int, one: str, many: str) -> str:
    return one if number == 1 else f"{number} {many}"


async def notices(session: AsyncSession, candidate: Candidate) -> list[Notice]:
    """Newest and most pressing kinds first. Nothing from anyone the candidate blocked, or who blocked them."""
    out: list[Notice] = []
    questions = await session.execute(
        select(ClarificationRequest, Company.name)
        .join(Application, Application.id == ClarificationRequest.application_id)
        .join(Job, Job.id == Application.job_id)
        .join(Company, Company.id == Job.company_id)
        .where(Application.candidate_id == candidate.id, ClarificationRequest.status == "open")
        .order_by(ClarificationRequest.asked_at.desc())
    )
    for question, company in questions.all():
        out.append(
            Notice(
                id=f"question:{question.id}",
                kind="question",
                title=f"{company} has a question about your application",
                description=question.question,
                href=f"/candidate/application/{question.application_id}",
                application_id=question.application_id,
            )
        )

    # A hiring team asking to open the recording the candidate applied with. It stays closed until they answer.
    requests = await session.execute(
        select(MediaAccessGrant, Company.name)
        .join(Application, Application.id == MediaAccessGrant.application_id)
        .join(Job, Job.id == Application.job_id)
        .join(Company, Company.id == Job.company_id)
        .where(
            Application.candidate_id == candidate.id,
            Application.withdrawn_at.is_(None),
            MediaAccessGrant.status == "requested",
        )
        .order_by(MediaAccessGrant.requested_at.desc())
    )
    for grant, company in requests.all():
        out.append(
            Notice(
                id=f"recording_request:{grant.id}",
                kind="question",
                title=f"{company} asked to see your recording",
                description="It stays private unless you agree. You decide, and you can change your mind later.",
                href=f"/candidate/application/{grant.application_id}",
                application_id=grant.application_id,
            )
        )

    blocked = await gigs.blocked_ids(session, candidate.id)
    messages = await session.execute(
        select(GigResponse.id, Gig.id, Gig.title, Gig.owner_id, func.count())
        .select_from(GigMessage)
        .join(GigResponse, GigResponse.id == GigMessage.response_id)
        .join(Gig, Gig.id == GigResponse.gig_id)
        .where(
            GigMessage.read_at.is_(None),
            GigMessage.sender_id != candidate.id,
            GigMessage.sender_id.not_in(blocked),
            or_(GigResponse.responder_id == candidate.id, Gig.owner_id == candidate.id),
        )
        .group_by(GigResponse.id, Gig.id, Gig.title, Gig.owner_id)
        .order_by(func.max(GigMessage.created_at).desc())
    )
    for response_id, gig_id, title, owner_id, number in messages.all():
        mine = owner_id == candidate.id
        out.append(
            Notice(
                id=f"gig_message:{response_id}:{number}",
                kind="gig",
                title=_count(number, "New message", "new messages") + f" about “{title}”",
                href=f"/candidate/gigs/{gig_id}" if mine else f"/candidate/gig-responses?open={response_id}",
            )
        )

    responses = await session.execute(
        select(Gig.id, Gig.title, func.count())
        .join(GigResponse, GigResponse.gig_id == Gig.id)
        .where(
            Gig.owner_id == candidate.id,
            Gig.status == "published",
            GigResponse.status == "submitted",
            GigResponse.responder_id.not_in(blocked),
        )
        .group_by(Gig.id, Gig.title)
        .order_by(func.max(GigResponse.created_at).desc())
    )
    for gig_id, title, number in responses.all():
        out.append(
            Notice(
                id=f"gig_responses:{gig_id}:{number}",
                kind="gig",
                title=_count(number, "New response", "new responses") + f" to “{title}”",
                href=f"/candidate/gigs/{gig_id}",
            )
        )

    chosen = await session.execute(
        select(GigResponse.id, Gig.title)
        .join(Gig, Gig.id == GigResponse.gig_id)
        .where(
            GigResponse.responder_id == candidate.id,
            GigResponse.status == "selected",
            GigResponse.updated_at > utcnow() - CHOSEN_FOR,
            Gig.owner_id.not_in(blocked),
        )
        .order_by(GigResponse.updated_at.desc())
    )
    for response_id, title in chosen.all():
        out.append(
            Notice(
                id=f"gig_chosen:{response_id}",
                kind="gig",
                title=f"You were chosen for “{title}”",
                href=f"/candidate/gig-responses?open={response_id}",
                attention=False,
            )
        )

    for alert in await career.alerts(session, candidate):
        if alert.active and alert.new_matches:
            out.append(
                Notice(
                    id=f"alert:{alert.id}:{alert.new_matches}",
                    kind="alert",
                    title=f"{alert.new_matches} new job{'' if alert.new_matches == 1 else 's'} for “{alert.name}”",
                    href="/candidate/saved?tab=alerts",
                    attention=False,
                )
            )
    return out
