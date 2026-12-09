"""The drafts and project plans a candidate keeps from the Career Copilot: their own, and nobody else's."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import ProjectStatus
from app.core.errors import NotFoundError
from app.models import Candidate, CareerProject, CopilotDocument
from app.models.base import utcnow
from app.schemas.copilot import (
    DocumentCreate,
    DocumentItem,
    DocumentUpdate,
    ProjectCreate,
    ProjectItem,
    ProjectPlan,
    ProjectUpdate,
)
from app.services.career import job_columns, job_ref_of

MAX_DOCUMENTS = 100
MAX_PROJECTS = 30


def _document(row: CopilotDocument) -> DocumentItem:
    ref = job_ref_of(row)
    return DocumentItem(
        id=row.id,
        kind=row.kind,
        title=row.title,
        body=row.body,
        job_id=ref.job_id if ref else None,
        origin=ref.origin if ref else None,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


async def documents(session: AsyncSession, candidate: Candidate) -> list[DocumentItem]:
    rows = await session.scalars(
        select(CopilotDocument)
        .where(CopilotDocument.candidate_id == candidate.id)
        .order_by(CopilotDocument.updated_at.desc())
        .limit(MAX_DOCUMENTS)
    )
    return [_document(row) for row in rows]


async def _own_document(session: AsyncSession, candidate: Candidate, document_id: uuid.UUID) -> CopilotDocument:
    row = await session.get(CopilotDocument, document_id)
    if row is None or row.candidate_id != candidate.id:
        raise NotFoundError("Document not found.", code="document_not_found")
    return row


async def save_document(session: AsyncSession, candidate: Candidate, body: DocumentCreate) -> DocumentItem:
    row = CopilotDocument(
        id=uuid.uuid4(),
        candidate_id=candidate.id,
        kind=body.kind,
        title=body.title,
        body=body.body,
        **(job_columns(body.job) if body.job else {}),
    )
    session.add(row)
    await session.commit()
    return _document(row)


async def update_document(
    session: AsyncSession, candidate: Candidate, document_id: uuid.UUID, body: DocumentUpdate
) -> DocumentItem:
    row = await _own_document(session, candidate, document_id)
    if body.title is not None:
        row.title = body.title
    if body.body is not None:
        row.body = body.body
    row.updated_at = utcnow()
    await session.commit()
    return _document(row)


async def delete_document(session: AsyncSession, candidate: Candidate, document_id: uuid.UUID) -> None:
    await session.delete(await _own_document(session, candidate, document_id))
    await session.commit()


def _project(row: CareerProject) -> ProjectItem:
    ref = job_ref_of(row)
    return ProjectItem(
        id=row.id,
        title=row.title,
        plan=ProjectPlan.model_validate(row.plan),
        status=row.status,
        steps_done=row.steps_done or [],
        notes=row.notes,
        job_id=ref.job_id if ref else None,
        origin=ref.origin if ref else None,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


async def projects(session: AsyncSession, candidate: Candidate) -> list[ProjectItem]:
    rows = await session.scalars(
        select(CareerProject)
        .where(CareerProject.candidate_id == candidate.id)
        .order_by(CareerProject.updated_at.desc())
        .limit(MAX_PROJECTS)
    )
    return [_project(row) for row in rows]


async def _own_project(session: AsyncSession, candidate: Candidate, project_id: uuid.UUID) -> CareerProject:
    row = await session.get(CareerProject, project_id)
    if row is None or row.candidate_id != candidate.id:
        raise NotFoundError("Project not found.", code="project_not_found")
    return row


async def save_project(session: AsyncSession, candidate: Candidate, body: ProjectCreate) -> ProjectItem:
    row = CareerProject(
        id=uuid.uuid4(),
        candidate_id=candidate.id,
        title=body.plan.title[:200],
        plan=body.plan.model_dump(),
        status=ProjectStatus.SAVED,
        steps_done=[],
        **(job_columns(body.job) if body.job else {}),
    )
    session.add(row)
    await session.commit()
    return _project(row)


async def update_project(
    session: AsyncSession, candidate: Candidate, project_id: uuid.UUID, body: ProjectUpdate
) -> ProjectItem:
    row = await _own_project(session, candidate, project_id)
    if body.steps_done is not None:
        steps = len(ProjectPlan.model_validate(row.plan).steps)
        row.steps_done = sorted({step for step in body.steps_done if step < steps})
        if row.status == ProjectStatus.SAVED and row.steps_done:
            row.status = ProjectStatus.IN_PROGRESS
    if body.status is not None:
        row.status = body.status  # only ever the candidate marks a project completed
    if body.notes is not None:
        row.notes = body.notes or None
    row.updated_at = utcnow()
    await session.commit()
    return _project(row)


async def delete_project(session: AsyncSession, candidate: Candidate, project_id: uuid.UUID) -> None:
    await session.delete(await _own_project(session, candidate, project_id))
    await session.commit()
