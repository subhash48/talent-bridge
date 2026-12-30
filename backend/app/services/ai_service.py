"""Recruiter AI for one application: the assistant's status questions about the record, and drafts
of messages to the candidate. It never evaluates or ranks anyone, changes a stage or sends a message:
people send.
"""

import uuid
from dataclasses import replace

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import metering
from app.models import User
from app.models.base import utcnow
from app.schemas.ai import (
    AskCandidateResponse,
    DraftMessageResponse,
    DraftPurpose,
)
from app.services.ai.client import AIProvider
from app.services.ai.context import CandidateContext, build_candidate_context


async def ask_candidate(
    session: AsyncSession, application_id: uuid.UUID, question: str, provider: AIProvider, actor: User | None
) -> AskCandidateResponse:
    context = await _context(session, application_id, actor)
    content, model_name = await metering.run(
        session,
        user=actor,
        action="recruiter.ask",
        provider=provider,
        call=lambda p: p.ask_candidate(context, question),
    )
    return AskCandidateResponse(answer=content.answer, sources=content.sources, model_name=model_name)


async def draft_message(
    session: AsyncSession,
    application_id: uuid.UUID,
    purpose: DraftPurpose,
    instructions: str | None,
    provider: AIProvider,
    actor: User | None,
    *,
    can_reply: bool | None = None,
) -> DraftMessageResponse:
    """can_reply: whether they'll be able to reply when it's sent; by default, whether their messaging is on."""
    context = await candidate_context(session, application_id, actor, can_reply=can_reply)
    content, model_name = await metering.run(
        session,
        user=actor,
        action="recruiter.draft",
        provider=provider,
        call=lambda p: p.draft_message(context, purpose, instructions),
    )
    return DraftMessageResponse(subject=content.subject, body=content.body, purpose=purpose, model_name=model_name)


async def candidate_context(
    session: AsyncSession, application_id: uuid.UUID, actor: User | None, *, can_reply: bool | None = None
) -> CandidateContext:
    """What the AI may know about one application, for drafting and answering about it."""
    context = await _context(session, application_id, actor)
    return context if can_reply is None else replace(context, can_reply=can_reply)


async def _context(session: AsyncSession, application_id: uuid.UUID, actor: User | None) -> CandidateContext:
    return await build_candidate_context(
        session,
        application_id,
        recruiter_name=actor.full_name if actor else "the recruiting team",
        now=utcnow(),
    )
