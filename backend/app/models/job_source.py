import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.enums import FeedProvider, FeedRegion, PermissionBasis, SalaryPeriod, WorkArrangement
from app.models.base import Base, Timestamps, UUIDPrimaryKey, text_enum, utcnow


class JobSource(UUIDPrimaryKey, Timestamps, Base):
    """An employer's public job feed Hirvello may collect (migration 024). Collected only while enabled, and
    only with a recorded permission basis: public access is not permission to republish."""

    __tablename__ = "job_sources"
    __table_args__ = (UniqueConstraint("provider", "board", "region"),)

    provider: Mapped[FeedProvider] = mapped_column(text_enum(FeedProvider))
    board: Mapped[str] = mapped_column(Text)
    region: Mapped[FeedRegion] = mapped_column(text_enum(FeedRegion), default=FeedRegion.GLOBAL)
    company_name: Mapped[str] = mapped_column(Text)
    company_website: Mapped[str | None] = mapped_column(Text)
    company_logo_url: Mapped[str | None] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(default=False)
    permission_basis: Mapped[PermissionBasis] = mapped_column(text_enum(PermissionBasis))
    permission_note: Mapped[str] = mapped_column(Text)
    permission_recorded_at: Mapped[datetime] = mapped_column(default=utcnow)
    last_run_at: Mapped[datetime | None]
    last_status: Mapped[str | None] = mapped_column(Text)  # ok or failed
    last_error: Mapped[str | None] = mapped_column(Text)  # a short summary, never a response body
    last_job_count: Mapped[int | None]

    jobs: Mapped[list["ExternalJob"]] = relationship(back_populates="source", passive_deletes=True)


class ExternalJob(UUIDPrimaryKey, Base):
    """One posting collected from a job source (migration 024). The source's own dates stay apart from when
    Hirvello first saw the posting and last verified it was still in the feed."""

    __tablename__ = "external_jobs"
    __table_args__ = (
        UniqueConstraint("source_id", "external_ref"),
        Index("external_jobs_dedupe_idx", "dedupe_key"),
        Index("external_jobs_listed_idx", "expired_at", "source_posted_at"),
    )

    source_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("job_sources.id", ondelete="CASCADE"))
    external_ref: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    company_name: Mapped[str] = mapped_column(Text)
    company_logo_url: Mapped[str | None] = mapped_column(Text)
    department: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(Text)
    work_arrangement: Mapped[WorkArrangement | None] = mapped_column(text_enum(WorkArrangement))
    employment_type: Mapped[str | None] = mapped_column(Text)
    salary_min: Mapped[int | None]
    salary_max: Mapped[int | None]
    salary_currency: Mapped[str | None] = mapped_column(Text)
    salary_period: Mapped[SalaryPeriod | None] = mapped_column(text_enum(SalaryPeriod))
    description: Mapped[str | None] = mapped_column(Text)
    posting_url: Mapped[str] = mapped_column(Text)
    apply_url: Mapped[str] = mapped_column(Text)
    recruiter_name: Mapped[str | None] = mapped_column(Text)
    recruiter_contact: Mapped[str | None] = mapped_column(Text)
    application_deadline: Mapped[datetime | None]
    source_posted_at: Mapped[datetime | None]
    source_updated_at: Mapped[datetime | None]
    first_seen_at: Mapped[datetime] = mapped_column(default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(default=utcnow)
    last_verified_at: Mapped[datetime] = mapped_column(default=utcnow)
    expired_at: Mapped[datetime | None]
    dedupe_key: Mapped[str] = mapped_column(Text)
    duplicate_of: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("external_jobs.id", ondelete="SET NULL"))

    source: Mapped[JobSource] = relationship(back_populates="jobs", lazy="joined")
