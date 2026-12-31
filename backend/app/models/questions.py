"""The questions a job's applicants answer on video (migration 033), one version per change.

A version is never edited. Each application's draft and frozen submission carry a copy of the version it answered,
so changing the questions later never changes what an applicant was asked. Only the job's own workspace can load a
set (core/tenancy.py); the candidate side reads the one in force through services/questions/sets.py."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, UUIDPrimaryKey, utcnow


class JobQuestionSet(UUIDPrimaryKey, Base):
    __tablename__ = "job_application_question_sets"
    __table_args__ = (UniqueConstraint("job_id", "version"),)

    job_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    version: Mapped[int]
    questions: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list)
    requirements: Mapped[list[str]] = mapped_column(JSONType, default=list)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
