"""What a workspace may put on the public job board.

A small business sets itself up (services/signup_service.py): a verified email, the business's name and where it
is, and agreeing to the posting rules. Until Hirvello also verifies the business (companies.verified_at, set by a
platform admin), it may have UNVERIFIED_OPEN_JOBS public jobs open at once. Drafts and private jobs are never
limited, and nothing else about the workspace changes: it's a cap on how far one unverified account can advertise,
so a fake business can't flood the board with jobs to collect applicants' details. A recruiting team's workspace is
verified by Hirvello before it opens, and a suspended workspace can't publish at all (it doesn't open), and its jobs
leave the board (services/careers.public_job_criteria).

Counted in the database, so the limit holds across API processes.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import JobStatus, JobVisibility, WorkspaceMode
from app.core.errors import ForbiddenError
from app.models import Company, Job

UNVERIFIED_OPEN_JOBS = 3
PUBLISH_LIMIT = (
    f"Until Hirvello verifies your business, up to {UNVERIFIED_OPEN_JOBS} jobs can be open on the job board at once. "
    "Close one, keep this one as a draft, or contact support to get verified."
)


async def check_can_open(
    session: AsyncSession, company_id: uuid.UUID, *, visibility: JobVisibility, job_id: uuid.UUID | None = None
) -> None:
    """Raise 403 publish_limit when opening one more public job would take an unverified small business past its
    limit. `job_id` is the job being opened, which doesn't count against itself."""
    if visibility != JobVisibility.PUBLIC:
        return
    company = await session.get(Company, company_id)
    if company is None or company.workspace_mode != WorkspaceMode.SIMPLE or company.verified_at is not None:
        return
    query = select(func.count(Job.id)).where(
        Job.company_id == company_id,
        Job.status == JobStatus.OPEN,
        Job.visibility == JobVisibility.PUBLIC,
        Job.external_id.is_(None),
    )
    if job_id is not None:
        query = query.where(Job.id != job_id)
    if (await session.scalar(query) or 0) >= UNVERIFIED_OPEN_JOBS:
        raise ForbiddenError(PUBLISH_LIMIT, code="publish_limit")
