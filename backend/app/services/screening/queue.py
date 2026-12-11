"""The screening queue for one job: its applicants with the evidence found for each criterion, filtered the way
the recruiter asks and explained in words.

Filters combine with AND and only narrow the list; nobody is rejected, shortlisted or moved by a filter. The
default order is by application date. "Most criteria shown" orders by a count of criteria the material shows,
and says so: it is a count of evidence, not a judgement of anyone. In blind review, names and locations are
withheld and can't be searched.
"""

import uuid
from datetime import UTC, datetime, time

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.dependencies import Workspace
from app.models import Application, ClarificationRequest, EvidenceSubmission, ScreeningReview, ScreeningRun, User
from app.schemas.screening import CriterionResult, EvidenceOut, QueueItem, QueuePage, QueueQuery
from app.services.evidence.matcher import CONTEXT_LABELS
from app.services.screening import redaction
from app.services.screening.criteria import criteria_of, current, own_job

SHOWN = ("evidenced", "partially_evidenced")


def results_of(
    run: ScreeningRun | None, overrides: dict[str, ScreeningReview], names: tuple[str, ...] | None
) -> list[CriterionResult]:
    """A run's results, with each reviewer override, redacted when names are given (blind review)."""
    if run is None:
        return []
    results = []
    for item in run.results:
        override = overrides.get(item["criterion_id"])
        evidence = [
            EvidenceOut(
                quote=(redaction.redact(entry["quote"], names) if names else entry["quote"]) or "",
                source=entry["source"],
                section=entry["section"],
                context=entry["context"],
                context_label=CONTEXT_LABELS.get(entry["context"], entry["context"]),  # type: ignore[arg-type]
                term=entry["term"],
                match=entry["match"],
                entry=redaction.redact(entry.get("entry"), names) if names else entry.get("entry"),
                dates=entry.get("dates"),
                related_to=entry.get("related_to"),
                note=entry.get("note"),
            )
            for entry in item.get("evidence", [])
        ]
        results.append(
            CriterionResult(
                criterion_id=item["criterion_id"],
                label=item["label"],
                importance=item["importance"],
                status=item["status"],
                explanation=item["explanation"],
                years_shown=item.get("years_shown"),
                strongest_context=item.get("strongest_context"),
                evidence=evidence,
                override=override.status if override else None,  # type: ignore[arg-type]
                override_note=override.note if override else None,
            )
        )
    return results


def effective(result: CriterionResult) -> str:
    return result.override or result.status


def identity_names(application: Application) -> tuple[str, ...]:
    candidate = application.candidate
    names = (candidate.first_name, candidate.last_name, candidate.full_name, candidate.email.split("@")[0])
    # Where they live too: "Austin, TX" and, written without its state, "Austin".
    place = (candidate.location or "").strip()
    if not place or place.lower().startswith("remote"):
        return names
    return (*names, place, place.split(",")[0].strip())


async def _latest(
    session: AsyncSession, model: type, application_ids: list[uuid.UUID], order: object
) -> dict[uuid.UUID, object]:
    latest: dict[uuid.UUID, object] = {}
    if not application_ids:
        return latest
    for row in await session.scalars(select(model).where(model.application_id.in_(application_ids)).order_by(order)):  # type: ignore[attr-defined]
        latest[row.application_id] = row
    return latest


async def queue(session: AsyncSession, workspace: Workspace, job_id: uuid.UUID, query: QueueQuery) -> QueuePage:
    job = await own_job(session, job_id)
    version = await current(session, job.id)
    criteria = {item.id: item for item in criteria_of(version)} if version else {}
    applications = list(
        await session.scalars(
            select(Application)
            .options(selectinload(Application.candidate))
            .where(Application.job_id == job.id, Application.archived_at.is_(None))
            .order_by(Application.applied_at)
        )
    )
    ids = [application.id for application in applications]
    runs: dict[uuid.UUID, ScreeningRun] = await _latest(session, ScreeningRun, ids, ScreeningRun.created_at)  # type: ignore[assignment]
    reviews = (
        list(
            await session.scalars(
                select(ScreeningReview)
                .where(ScreeningReview.application_id.in_(ids))
                .order_by(ScreeningReview.created_at)
            )
        )
        if ids
        else []
    )
    clarifications = (
        list(await session.scalars(select(ClarificationRequest).where(ClarificationRequest.application_id.in_(ids))))
        if ids
        else []
    )
    submissions = (
        list(await session.scalars(select(EvidenceSubmission).where(EvidenceSubmission.application_id.in_(ids))))
        if ids
        else []
    )
    staff = {
        user.id: user.full_name
        for user in await session.scalars(select(User).where(User.company_id == workspace.company.id))
    }

    items: list[QueueItem] = []
    explanation = _explain(query, criteria, job.blind_review)
    for application in applications:
        run = runs.get(application.id)
        own_reviews = [review for review in reviews if review.application_id == application.id]
        overrides = {
            review.criterion_id: review for review in own_reviews if review.kind == "override" and review.criterion_id
        }
        decision = next((review.decision for review in reversed(own_reviews) if review.kind == "decision"), None)
        names = identity_names(application) if job.blind_review else None
        results = results_of(run, overrides, names)
        by_id = {result.criterion_id: result for result in results}
        if not _matches(application, query, by_id, decision, workspace, job.blind_review, run):
            continue
        items.append(
            QueueItem(
                application_id=application.id,
                name=redaction.code(application.id) if job.blind_review else application.candidate.full_name,
                headline=None if job.blind_review else application.candidate.headline,
                stage=application.stage,
                applied_at=application.applied_at,
                assigned_to=application.assigned_to,
                assigned_name=staff.get(application.assigned_to) if application.assigned_to else None,
                review_flag=application.review_flag,
                screened=run is not None,
                stale=bool(run and version and run.criteria_version_id != version.id),
                criteria=results,
                decision=decision,  # type: ignore[arg-type]
                open_clarifications=sum(
                    1 for item in clarifications if item.application_id == application.id and item.status == "open"
                ),
                pending_submissions=sum(
                    1 for item in submissions if item.application_id == application.id and item.status == "pending"
                ),
                conflicts=len(run.conflicts) if run else 0,
            )
        )
    order = "Earliest application first."
    if query.order == "criteria_shown":
        items.sort(key=lambda item: -sum(1 for result in item.criteria if effective(result) in SHOWN))
        order = "Most of the job's criteria shown first, then earliest application. This is a count of evidence, not a judgement of anyone."
    start = (query.page - 1) * query.page_size
    return QueuePage(
        items=items[start : start + query.page_size],
        total=len(items),
        page=query.page,
        page_size=query.page_size,
        blind_review=job.blind_review,
        criteria_version=version.version if version else None,
        explanation=explanation,
        order=order,
    )


def _matches(
    application: Application,
    query: QueueQuery,
    results: dict[str, CriterionResult],
    decision: str | None,
    workspace: Workspace,
    blind: bool,
    run: ScreeningRun | None,
) -> bool:
    if query.stage and application.stage not in query.stage:
        return False
    for criterion_id in query.evidenced:
        if criterion_id not in results or effective(results[criterion_id]) not in SHOWN:
            return False
    for criterion_id in query.missing:
        if criterion_id not in results or effective(results[criterion_id]) in SHOWN:
            return False
    if query.unreviewed and decision is not None:
        return False
    if query.has_conflicts and not (run and run.conflicts):
        return False
    if query.flagged and not application.review_flag:
        return False
    if query.assigned == "me" and application.assigned_to != workspace.user.id:
        return False
    if query.assigned == "none" and application.assigned_to is not None:
        return False
    if query.assigned == "anyone" and application.assigned_to is None:
        return False
    applied = application.applied_at
    if query.applied_after and applied < datetime.combine(query.applied_after, time.min, UTC):
        return False
    if query.applied_before and applied > datetime.combine(query.applied_before, time.max, UTC):
        return False
    if query.available and not set(query.available) <= set(application.availability or []):
        return False
    if not blind:
        location = (application.candidate.location or "").lower()
        if query.location and query.location.lower() not in location:
            return False
        if query.q and query.q.lower() not in application.candidate.full_name.lower():
            return False
    return True


def _explain(query: QueueQuery, criteria: dict[str, object], blind: bool) -> list[str]:
    def label(criterion_id: str) -> str:
        criterion = criteria.get(criterion_id)
        return getattr(criterion, "label", criterion_id)

    parts = []
    if query.stage:
        parts.append(f"In stage: {', '.join(stage.value for stage in query.stage)}.")
    parts += [f"Shows {label(item)} (fully or in part)." for item in query.evidenced]
    parts += [f"Doesn't show {label(item)} in their material." for item in query.missing]
    if query.unreviewed:
        parts.append("No decision recorded yet.")
    if query.has_conflicts:
        parts.append("Has something worth clarifying.")
    if query.flagged:
        parts.append("Flagged for review.")
    if query.assigned:
        parts.append(
            {"me": "Assigned to you.", "none": "Not assigned to anyone.", "anyone": "Assigned to someone."}[
                query.assigned
            ]
        )
    if query.applied_after:
        parts.append(f"Applied on or after {query.applied_after:%d %b %Y}.")
    if query.applied_before:
        parts.append(f"Applied on or before {query.applied_before:%d %b %Y}.")
    if query.available:
        parts.append(f"Said they can work {', '.join(day.value.title() for day in query.available)}.")
    if (query.location or query.q) and blind:
        parts.append("Name and location filters are off during blind review.")
    elif query.location:
        parts.append(f'Location contains "{query.location}".')
    if query.q and not blind:
        parts.append(f'Name contains "{query.q}".')
    return parts or ["Every applicant to this job who isn't archived."]
