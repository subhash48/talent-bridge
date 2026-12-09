"""Hirvello Gigs (migration 027): people hiring people for services. Every row belongs to candidate accounts; gigs
never touch employers' workspaces, and no workspace query reads these tables."""

import uuid
from datetime import date, datetime

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, JSONType, Timestamps, UUIDPrimaryKey, utcnow


class Gig(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "gigs"
    __table_args__ = (
        Index("gigs_listed_idx", "status", "published_at"),
        Index("gigs_owner_idx", "owner_id", "updated_at"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    mode: Mapped[str] = mapped_column(Text, default="remote")  # remote, in_person or either
    location: Mapped[str | None] = mapped_column(Text)
    budget_min: Mapped[int | None]
    budget_max: Mapped[int | None]
    currency: Mapped[str] = mapped_column(Text, default="USD")
    payment_unit: Mapped[str] = mapped_column(Text, default="hour")  # hour, session, week, month or fixed
    recurrence: Mapped[str] = mapped_column(Text, default="one_time")  # one_time or recurring
    sessions_per_week: Mapped[int | None]
    duration: Mapped[str | None] = mapped_column(Text)
    schedule: Mapped[str | None] = mapped_column(Text)
    skills: Mapped[list[str]] = mapped_column(JSONType, default=list)
    contact_preference: Mapped[str] = mapped_column(Text, default="in_app")
    deadline: Mapped[date | None]
    status: Mapped[str] = mapped_column(Text, default="draft")  # draft, published, under_review, closed, removed
    moderation_note: Mapped[str | None] = mapped_column(Text)
    report_count: Mapped[int] = mapped_column(default=0)
    published_at: Mapped[datetime | None]
    closed_at: Mapped[datetime | None]
    close_reason: Mapped[str | None] = mapped_column(Text)

    responses: Mapped[list["GigResponse"]] = relationship(back_populates="gig", passive_deletes=True)


class GigResponse(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "gig_responses"
    __table_args__ = (
        UniqueConstraint("gig_id", "responder_id"),
        Index("gig_responses_responder_idx", "responder_id", "created_at"),
    )

    gig_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("gigs.id", ondelete="CASCADE"))
    responder_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    message: Mapped[str] = mapped_column(Text)
    proposed_rate: Mapped[str | None] = mapped_column(Text)
    availability: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        Text, default="submitted"
    )  # submitted, shortlisted, selected, declined, withdrawn

    gig: Mapped[Gig] = relationship(back_populates="responses", lazy="joined")


class GigMessage(UUIDPrimaryKey, Base):
    __tablename__ = "gig_messages"
    __table_args__ = (Index("gig_messages_response_idx", "response_id", "created_at"),)

    response_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("gig_responses.id", ondelete="CASCADE"))
    sender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    read_at: Mapped[datetime | None]


class GigReport(UUIDPrimaryKey, Base):
    __tablename__ = "gig_reports"

    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    gig_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("gigs.id", ondelete="CASCADE"))
    response_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("gig_responses.id", ondelete="CASCADE"))
    reason: Mapped[str] = mapped_column(Text)  # spam, scam, inappropriate, unsafe or other
    details: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="open")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class GigBlock(UUIDPrimaryKey, Base):
    __tablename__ = "gig_blocks"
    __table_args__ = (UniqueConstraint("blocker_id", "blocked_id"),)

    blocker_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    blocked_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class SavedGig(UUIDPrimaryKey, Base):
    __tablename__ = "saved_gigs"
    __table_args__ = (UniqueConstraint("candidate_id", "gig_id"),)

    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"))
    gig_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("gigs.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
