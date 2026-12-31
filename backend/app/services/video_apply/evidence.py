"""What the hiring team reads of a video application, without watching anything: for each of the employer's questions
and each of the job's requirements, the candidate's answer, the passage of what they said that supports it, when in
the recording they said it, any clarification they wrote, and a status in words. Never a score, a rank or an order.

The status is worked out by fixed rules from what was submitted, the same for every applicant, every time it is read,
so a candidate's correction is always reconciled with what they said:

    evidence_provided       the answer takes up the question, and the passage that says so is quoted
    partial_evidence        it takes up part of it
    not_mentioned           it doesn't take it up, or there's no answer
    requires_clarification  Hirvello can't tell from the recording alone: it couldn't be turned into text or read,
                            no passage could be pointed to, or the candidate wrote something after recording that
                            the recording doesn't say

Everything is what the candidate says about themselves: nothing here verifies a claim, and nothing looks at the
picture or listens to how anyone sounds. The employer decides.
"""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import Candidate, Job
from app.schemas.video_apply import (
    EvidenceExcerpt,
    FactOut,
    QuestionEvidence,
    QuoteOut,
    RecordingAccess,
    RequirementEvidence,
    VideoAnswersOut,
)
from app.services.intake import access, text
from app.services.intake import submit as intake_submit
from app.services.screening import redaction
from app.services.video_apply import flow

NOTICE = (
    "Everything here is what the candidate says about themselves, in their recordings and in writing. None of it has "
    "been checked, and nothing here judges how anyone looks or sounds. You make every hiring decision."
)
REASONS = {
    "unanswered": "Not answered.",
    "optional_unanswered": "Not answered (this question was optional).",
    "no_transcript": (
        "The recording couldn't be turned into text. Watch it with the candidate's permission, or ask them."
    ),
    "not_read": "The answer wasn't read automatically. Read what they said below.",
    "no_passage": "Hirvello couldn't point to the words that answer this. Read what they said below.",
    "provided": "Answered, in their own words.",
    "partly": "Answered in part.",
    "not_taken_up": "What they said doesn't take up this question.",
    "clarified": ("The candidate wrote this after recording, and the recording doesn't say it. Confirm it with them."),
}


def _times(source: dict[str, Any] | None, start: int, end: int) -> tuple[int | None, int | None]:
    segments = (source or {}).get("segments") or []
    return text.spoken_at(segments, start, end) if segments else (None, None)


def _excerpt(question_id: str, answer: dict[str, Any], quote: dict[str, Any] | None) -> EvidenceExcerpt | None:
    if not quote:
        return None
    began, ended = _times(answer.get("transcript"), quote["start"], quote["end"])
    return EvidenceExcerpt(question_id=question_id, text=quote["text"], start_ms=began, end_ms=ended)


def question_status(answer: dict[str, Any], method: str | None, required: bool) -> tuple[str, str]:
    """The status of one answer and why, by fixed rules (see the module's docstring)."""
    recorded = (answer.get("media") or {}).get("audio") or (answer.get("media") or {}).get("video")
    source = flow.source_of(answer, method)
    if not source.strip() and not (method != "text" and recorded):
        return "not_mentioned", REASONS["unanswered" if required else "optional_unanswered"]
    if not source.strip():
        return "requires_clarification", REASONS["no_transcript"]
    extracted = answer.get("extracted")
    if extracted is None:
        base = ("requires_clarification", REASONS["not_read"])
    elif extracted.get("addresses") == "no":
        base = ("not_mentioned", REASONS["not_taken_up"])
    elif not extracted.get("quote"):
        base = ("requires_clarification", REASONS["no_passage"])
    elif extracted.get("addresses") == "yes":
        base = ("evidence_provided", REASONS["provided"])
    else:
        base = ("partial_evidence", REASONS["partly"])
    edited = answer.get("edited")
    if edited and edited.get("material") and base[0] != "evidence_provided":
        return "requires_clarification", REASONS["clarified"]
    return base


def _fact(answer: dict[str, Any], fact: dict[str, Any]) -> FactOut:
    quote = fact["quote"]
    began, ended = _times(answer.get("transcript"), quote["start"], quote["end"])
    return FactOut(
        id=fact["id"],
        kind=fact["kind"],
        value=fact["value"],
        quote=QuoteOut(text=quote["text"], start=quote["start"], end=quote["end"], start_ms=began, end_ms=ended),
    )


def question_evidence(question: dict[str, Any], answer: dict[str, Any], method: str | None) -> QuestionEvidence:
    status, reason = question_status(answer, method, bool(question.get("required", True)))
    extracted = answer.get("extracted") or {}
    source = flow.source_of(answer, method)
    edited = answer.get("edited")
    if extracted.get("answer"):
        answer_text, answer_source = extracted["answer"], "ai_extracted"
    elif method == "text" and source:
        answer_text, answer_source = source, "written"  # their own words, as written
    elif extracted.get("quote"):
        answer_text, answer_source = extracted["quote"]["text"], "transcript"
    elif source:
        answer_text, answer_source = None, "transcript"
    else:
        answer_text, answer_source = None, "none"
    facts = [_fact(answer, fact) for fact in extracted.get("facts") or [] if not fact.get("removed")]
    return QuestionEvidence(
        id=question["id"],
        prompt=question["prompt"],
        required=bool(question.get("required", True)),
        position=int(question.get("position", 0)),
        status=status,  # type: ignore[arg-type]
        status_reason=reason,
        answer=answer_text,
        answer_source=answer_source,  # type: ignore[arg-type]
        excerpt=_excerpt(question["id"], answer, extracted.get("quote")),
        facts=facts,
        missing=list(extracted.get("missing") or []) if status != "evidence_provided" else [],
        clarification=edited["text"] if edited else None,
        clarification_material=bool(edited and edited.get("material")),
        transcript=flow.transcript_out(answer.get("transcript")) if method != "text" else None,
        duration_ms=answer.get("duration_ms"),
    )


# Words that say what kind of requirement it is rather than what it is about: "Grill experience" is about the
# grill, and "I handled the grill" says nothing about "Cash handling".
GENERIC = frozenset(
    text.content_words(
        "experience experienced handling skills knowledge ability able working work years strong good excellent "
        "proven solid basic familiarity familiar understanding"
    )
)


def meaningful(requirement: str) -> list[str]:
    """The requirement's words that say what it is about (all of them, when every one is generic)."""
    words = text.content_words(requirement)
    return [word for word in words if word not in GENERIC] or words


def _sentence_with(requirement: str, source: str) -> tuple[str, text.Span] | None:
    """The first sentence of `source` that names the requirement or every one of its meaningful words ("full"),
    else the first with at least half of two or more meaningful words ("partial"), else None."""
    wanted = meaningful(requirement)
    best: tuple[str, text.Span] | None = None
    for span in text.sentences(source):
        sentence = span.of(source)
        known = set(text.content_words(sentence))
        hits = sum(1 for word in wanted if word in known)
        if text.mentions(requirement, sentence) or (wanted and hits == len(wanted)):
            return "full", span
        if best is None and len(wanted) >= 2 and hits / len(wanted) >= 0.5:
            best = ("partial", span)
    return best


def requirement_evidence(
    requirement: str, questions: list[dict[str, Any]], answers: dict[str, Any], method: str | None
) -> RequirementEvidence:
    """Where, if anywhere, what the candidate said takes up one of the job's requirements: named in an answer
    (evidence provided), half named (partial), only in something they wrote after recording (requires
    clarification), or nowhere (not mentioned). The words decide, never a model."""
    partial: RequirementEvidence | None = None
    clarified: str | None = None
    for question in questions:
        answer = answers.get(question["id"]) or {}
        source = flow.source_of(answer, method)
        if source:
            found = _sentence_with(requirement, source)
            if found is not None:
                kind, span = found
                began, ended = _times(answer.get("transcript"), span.start, span.end)
                excerpt = EvidenceExcerpt(
                    question_id=question["id"], text=span.of(source).strip(), start_ms=began, end_ms=ended
                )
                if kind == "full":
                    return RequirementEvidence(
                        requirement=requirement,
                        status="evidence_provided",
                        status_reason=f"Mentioned in their answer to “{question['prompt']}”.",
                        excerpt=excerpt,
                    )
                partial = partial or RequirementEvidence(
                    requirement=requirement,
                    status="partial_evidence",
                    status_reason=f"Partly mentioned in their answer to “{question['prompt']}”.",
                    excerpt=excerpt,
                )
        edited = answer.get("edited")
        if clarified is None and edited and _sentence_with(requirement, edited.get("text") or "") is not None:
            clarified = edited["text"]
    if partial is not None:
        return partial
    if clarified is not None:
        return RequirementEvidence(
            requirement=requirement,
            status="requires_clarification",
            status_reason="Only in something the candidate wrote after recording. Confirm it with them.",
            clarification=clarified,
        )
    return RequirementEvidence(requirement=requirement, status="not_mentioned", status_reason="Not mentioned.")


def evaluate(snapshot: dict[str, Any]) -> tuple[list[QuestionEvidence], list[RequirementEvidence]]:
    """Every question's and requirement's evidence, from a frozen snapshot (or a draft's details). Pure."""
    method = snapshot.get("method")
    questions = list(snapshot.get("questions") or [])
    answers = snapshot.get("answers") or {}
    return (
        [question_evidence(question, answers.get(question["id"]) or {}, method) for question in questions],
        [requirement_evidence(item, questions, answers, method) for item in snapshot.get("requirements") or []],
    )


def summary(snapshot: dict[str, Any]) -> dict[str, Any]:
    """The statuses alone, kept in the snapshot as they were when it was sent (for the audit trail)."""
    questions, requirements = evaluate(snapshot)
    return {
        "questions": {item.id: item.status for item in questions},
        "requirements": {item.requirement: item.status for item in requirements},
    }


def _redact(item: QuestionEvidence, names: tuple[str, ...]) -> QuestionEvidence:
    def clean(value: str | None) -> str | None:
        return redaction.redact(value, names)

    if item.excerpt:
        item.excerpt.text = clean(item.excerpt.text) or ""
    item.answer = clean(item.answer)
    item.clarification = clean(item.clarification)
    for fact in item.facts:
        fact.value = clean(fact.value) or ""
        fact.quote.text = clean(fact.quote.text) or ""
    if item.transcript:
        item.transcript.text = clean(item.transcript.text) or ""
        for segment in item.transcript.segments:
            segment.text = clean(segment.text) or ""
    return item


async def view(session: AsyncSession, application_id: uuid.UUID) -> VideoAnswersOut:
    """The hiring team's view of one video application. The session is scoped to their workspace, so another
    employer's application answers 404 exactly as if it didn't exist."""
    application = await access._application(session, application_id)
    row = await intake_submit.latest(session, application.id)
    if row is None or (row.snapshot or {}).get("mode") != flow.MODE:
        raise NotFoundError("This application wasn't made on video.", code="not_a_video_application")
    job = await session.get(Job, application.job_id)
    assert job is not None
    snapshot = row.snapshot
    questions, requirements = evaluate(snapshot)
    live = {
        str(item.id): item for item in await intake_submit.recordings(session, application.id) if item.status == "ready"
    }
    answers = snapshot.get("answers") or {}
    for item in questions:
        recorded = (answers.get(item.id) or {}).get("media") or {}
        for kind in ("video", "audio"):
            if recorded.get(kind) in live:
                item.media_id = live[recorded[kind]].id
                item.media_kind = kind  # type: ignore[assignment]
                break
    gate = await access.state(session, application, job)
    names: tuple[str, ...] = ()
    if job.blind_review:
        candidate = await session.get(Candidate, application.candidate_id)
        names = tuple(part for part in (candidate.first_name, candidate.last_name) if part) if candidate else ()
        names += tuple(((snapshot.get("contact") or {}).get("full_name") or "").split())
        questions = [_redact(item, names) for item in questions]
        for requirement in requirements:
            if requirement.excerpt:
                requirement.excerpt.text = redaction.redact(requirement.excerpt.text, names) or ""
            requirement.clarification = redaction.redact(requirement.clarification, names)
    return VideoAnswersOut(
        application_id=application.id,
        job_id=job.id,
        question_version=int((snapshot.get("question_set") or {}).get("version") or 0),
        method=snapshot.get("method") or "video",
        submitted_at=row.submitted_at,
        shortlisted=application.shortlisted_at is not None,
        accommodation=flow.accommodation_out(snapshot.get("accommodation")),
        questions=questions,
        requirements=requirements,
        recording=RecordingAccess(
            state=str(gate["state"]),
            why=str(gate["why"]),
            can_request=bool(gate["can_request"]),
            can_play=bool(gate["can_play"]),
            expires_at=gate.get("expires_at"),  # type: ignore[arg-type]
        ),
        notice=NOTICE,
        redacted=row.redacted_at is not None,
    )
