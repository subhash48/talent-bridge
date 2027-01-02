"""Sending a video application: the answers frozen as a versioned snapshot, the application created the way every
application from the board is (services/careers.py), so it lands in the employer's workspace like any other.

The snapshot keeps, per question, the three things apart that must never be confused: what the candidate said (the
transcript, with its timestamps), what was read from it (each part quoted from it), and what they wrote themselves
(`edited`, marked material when it says something the recording doesn't). It also keeps the questions as they were
asked (the version the draft started from), any accommodation, and the statuses at the moment of sending.

Sending twice (two tabs, a double click, a retry) makes one application. A guest is emailed their candidate portal
link afterwards, exactly as with the résumé form.

The optional self-identification (gender, veteran status, ethnicity) sent with it goes only to the candidate's own
voluntary answers (candidate_demographics). It is not in the snapshot, the audit event or the log, and nothing an
employer sees, nor any search, sort, score or AI context, reads it.
"""

import copy
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.enums import Weekday
from app.core.errors import ConflictError, UnprocessableError
from app.integrations.email import DisabledEmail, EmailProvider
from app.integrations.media_storage import MediaStorage
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import ApplicationDraft, ApplicationMedia, ApplicationSubmission, Candidate, Job
from app.models.base import utcnow
from app.models.demographics import CandidateDemographics
from app.schemas.video_apply import SelfIdentificationIn, SubmitIn, SubmitOut
from app.services import audit, careers
from app.services.intake import drafts, media
from app.services.intake.submit import digest
from app.services.questions import sets
from app.services.video_apply import evidence, flow

logger = logging.getLogger(__name__)

SNAPSHOT_SCHEMA = 2
KEPT = {"video": ("video", "audio"), "voice": ("audio",), "text": ()}
# The Terms and Privacy Policy an applicant agrees to: frontend/app/terms/page.tsx and privacy/page.tsx, "October 2026".
TERMS_VERSION = "2026-10"


@dataclass
class _Answers:
    """careers.Answers, from a video application."""

    phone: str | None = None
    phone_consent: bool = True
    linkedin_url: str | None = None
    availability: list[Weekday] = field(default_factory=list)
    experience_note: str | None = None


def snapshot_of(
    draft: ApplicationDraft, job: Job, kept: list[ApplicationMedia], terms_at: datetime | None = None
) -> dict[str, Any]:
    details = copy.deepcopy(draft.details or {})
    kept_ids = {str(item.id): item for item in kept}
    answers: dict[str, Any] = {}
    for question in flow.questions_of(details):
        answer = (details.get("answers") or {}).get(question["id"]) or flow.empty_answer()
        recorded = answer.get("media") or {}
        answers[question["id"]] = {
            "media": {
                kind: recorded.get(kind) if recorded.get(kind) in kept_ids else None for kind in ("video", "audio")
            },
            "duration_ms": answer.get("duration_ms"),
            "transcript": answer.get("transcript"),
            "extracted": answer.get("extracted"),
            "edited": answer.get("edited"),
            "written": answer.get("written") if draft.method == "text" else None,
            "processing": {key: (answer.get("processing") or {}).get(key) for key in ("status", "code")},
        }
    snapshot: dict[str, Any] = {
        "schema": SNAPSHOT_SCHEMA,
        "mode": flow.MODE,
        "method": draft.method,
        "job": {"id": str(job.id), "title": job.title},
        "question_set": details.get("set"),
        "questions": flow.questions_of(details),
        "requirements": list(details.get("requirements") or []),
        "answers": answers,
        "accommodation": details.get("accommodation"),
        "contact": {
            "full_name": (draft.contact or {}).get("full_name"),
            "availability": list((draft.contact or {}).get("availability") or []),
        },
        "consent": {
            "version": draft.consent_version,
            "processing_at": draft.processing_consent_at.isoformat() if draft.processing_consent_at else None,
            "recording_at": draft.recording_consent_at.isoformat() if draft.recording_consent_at else None,
            "terms_version": TERMS_VERSION if terms_at else None,
            "terms_at": terms_at.isoformat() if terms_at else None,
        },
        "guest": bool(details.get("guest")),
        "media": [
            {
                "id": str(item.id),
                "kind": item.kind,
                "question_id": next(
                    (qid for qid, answer in answers.items() if str(item.id) in answer["media"].values()), None
                ),
                "duration_ms": item.duration_ms,
                "duration_source": item.duration_source,
                "size_bytes": item.size_bytes,
                "sha256": item.sha256,
            }
            for item in kept
        ],
        # What readers of the single-answer snapshots (schema 1) look for: empty here.
        "source": {"kind": "none", "text": "", "segments": [], "duration_ms": None, "media_id": None},
        "statements": [],
        "skills": [],
        "clarifications": [],
        "extraction": {"source": "questions"},
    }
    snapshot["evidence"] = evidence.summary(snapshot)
    return snapshot


async def _self_identify(session: AsyncSession, candidate: Candidate, given: SelfIdentificationIn | None) -> None:
    """The candidate's own voluntary answers: only those given replace what was there."""
    answers = {key: value.value for key, value in (given or SelfIdentificationIn()) if value is not None}
    if not answers:
        return
    row = await session.get(CandidateDemographics, candidate.id)
    if row is None:
        row = CandidateDemographics(candidate_id=candidate.id)
        session.add(row)
    for key, value in answers.items():
        setattr(row, key, value)


def _result(status: str, draft: ApplicationDraft, job: Job) -> SubmitOut:
    return SubmitOut(
        status=status,  # type: ignore[arg-type]
        application_id=draft.application_id,
        job_title=job.title,
        company=job.company.name if job.company else None,
    )


async def submit(
    session: AsyncSession,
    storage: MediaStorage | None,
    candidate: Candidate,
    draft_id: uuid.UUID,
    body: SubmitIn,
    *,
    admin: SupabaseAdmin | None = None,
    mailer: EmailProvider | None = None,
) -> SubmitOut:
    draft = await flow.own(session, candidate, draft_id, open_only=False)
    job = await session.get(Job, draft.job_id)
    assert job is not None
    if draft.status == "submitted" and draft.application_id:
        return _result("already_submitted", draft, job)
    if not body.confirmed:
        raise UnprocessableError("Tick that you've checked your answers.", code="confirmation_required")
    if not body.terms_accepted:
        raise UnprocessableError("Agree to the Terms and Conditions to send your application.", code="terms_required")
    await careers._lock_email(session, candidate.email)
    draft = await flow.locked(session, draft_id)
    if draft.status == "submitted" and draft.application_id:
        await session.commit()
        return _result("already_submitted", draft, job)
    if body.revision != draft.revision:
        raise drafts.StaleDraft("This application was changed in another tab. Reload it to carry on.")
    job = await careers._job_taking_applications(session, draft.job_id)
    if await sets.offering(session, job) is None:
        raise flow.VideoUnavailable(flow.NOT_OFFERED)
    if await careers._application_of(session, candidate, job) is not None:
        raise ConflictError("You've already applied for this job.", code="already_applied")
    rows = await drafts.media_of(session, draft)
    needs = flow.missing(draft, job, rows)
    if needs:
        raise UnprocessableError(needs[0], code="application_incomplete", details={"missing": needs})
    contact = draft.contact or {}
    guest = bool((draft.details or {}).get("guest"))
    answers = _Answers(
        phone=contact.get("phone"),
        availability=[Weekday(day) for day in contact.get("availability") or []],
    )
    if answers.availability:  # only asked for where the page offers days to choose
        careers._check_availability(job, answers.availability)

    now = utcnow()
    application = await careers._create_application(
        session, candidate, job, answers, None, careers.APPLIED if guest else careers.APPLIED_SIGNED_IN, method="video"
    )
    if answers.phone and not candidate.phone:
        candidate.phone = answers.phone
    named = {
        value
        for answer in ((draft.details or {}).get("answers") or {}).values()
        for kind, value in (answer.get("media") or {}).items()
        if value and kind in KEPT[draft.method or "video"]
    }
    kept: list[ApplicationMedia] = []
    for item in rows:
        if item.status == "ready" and str(item.id) in named:
            item.application_id = application.id
            item.expires_at = now + timedelta(days=settings.media_retention_days)
            kept.append(item)
        else:
            await media.erase(session, storage, item, "not_submitted")
    snapshot = snapshot_of(draft, job, kept, terms_at=now)
    await _self_identify(session, candidate, body.self_identification)
    row = ApplicationSubmission(
        id=uuid.uuid4(),
        application_id=application.id,
        draft_id=draft.id,
        version=1,
        method=draft.method or "video",
        snapshot=snapshot,
        sha256=digest(snapshot),
        submitted_at=now,
    )
    session.add(row)
    draft.status = "submitted"
    draft.application_id = application.id
    draft.revision += 1
    questions = flow.questions_of(draft.details or {})
    await audit.record(
        session,
        "application.submitted",
        actor=None,
        actor_role="candidate",
        entity_type="application_submission",
        entity_id=row.id,
        company_id=job.company_id,
        job_id=job.id,
        application_id=application.id,
        details={
            "mode": flow.MODE,
            "method": draft.method,
            "version": row.version,
            "question_version": (snapshot.get("question_set") or {}).get("version"),
            "questions": len(questions),
            "recordings": len(kept),
            "accommodation": list(((draft.details or {}).get("accommodation") or {}).get("types") or []),
            "guest": guest,
            "consent_version": draft.consent_version,
        },
    )
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()  # another request made the application in the same instant
        draft = await flow.own(session, candidate, draft_id, open_only=False)
        if draft.status == "submitted" and draft.application_id:
            return _result("already_submitted", draft, job)
        raise ConflictError("You've already applied for this job.", code="already_applied") from None
    logger.info(
        "video_apply.submitted job=%s application=%s method=%s questions=%s guest=%s",
        job.id, application.id, draft.method, len(questions), guest,
    )  # fmt: skip
    result = _result("submitted", draft, job)
    if guest:
        result.portal_link = await careers._portal_link(
            session, candidate, application, job, admin, mailer or DisabledEmail()
        )
        result.email = candidate.email
    return result
