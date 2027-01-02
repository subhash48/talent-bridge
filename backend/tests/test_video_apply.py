"""Applying on video to an employer's questions (api/video_apply.py, services/video_apply), through the API: signed
in and as a guest, one recording per question within its time limit, what was said read into an answer that never
claims more than was said, the candidate's own wording kept apart and labelled, accommodations, sending once, and
what the hiring team then reads: a status in words per question and requirement, the passage and when it was said,
and the recordings only after a shortlist, a request and the candidate's agreement.

The recordings are synthetic (tests/media_support.py) and the model router is the scripted stand-in from
tests/intake_support.py: these tests show what is kept and what is dropped, never that a hosted model works.
"""

import json
import uuid
from collections.abc import Callable
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.integrations.media_storage import LocalMediaStorage
from app.main import app
from app.models import Application, ApplicationMedia, ApplicationSubmission, AuditEvent, Candidate
from app.models.demographics import CandidateDemographics
from app.services.ai.router import PROVIDER_FAILED, Task, Transcript, get_model_router
from tests.conftest import ALEX_EMAIL, API, application_id, link
from tests.intake_support import ALEX, FakeRouter, code, reason, requests_of, spoken
from tests.media_support import parts, webm

Q1 = "Tell us about your most relevant experience for this role."
Q2 = "Which days and times are you available to work?"
Q3 = "Tell us about a time you handled a busy shift."
SAID_1 = "I worked at Rosie's Diner for two years as a line cook. I handled the grill on busy weekend shifts."
SAID_2 = "I can work weekends and most evenings after five."
READ_1 = {
    "addresses": "yes",
    "answer": "Two years as a line cook at Rosie's Diner",
    "quote": "I worked at Rosie's Diner for two years as a line cook",
    "missing": [],
    "facts": [
        {"kind": "experience", "value": "Two years as a line cook",
         "quote": "I worked at Rosie's Diner for two years as a line cook"},
        {"kind": "qualification", "value": "Food hygiene certificate", "quote": "I have a food hygiene certificate"},
        {"kind": "skill", "value": "Grill", "quote": "I handled the grill on busy weekend shifts"},
    ],
}  # fmt: skip
READ_2 = {
    "addresses": "partly",
    "answer": "Weekends and most evenings after five",
    "quote": "I can work weekends and most evenings after five",
    "missing": ["Doesn't say which weekday evenings"],
    "facts": [{"kind": "availability", "value": "Weekends", "quote": "I can work weekends"}],
}
GUEST = {
    "first_name": "Jordan", "last_name": "Rivera", "email": "jordan.rivera@example.net", "phone": "+1 512 555 0142"
}  # fmt: skip


# --- helpers ---------------------------------------------------------------------------------------------------


def use(router: FakeRouter) -> FakeRouter:
    app.dependency_overrides[get_model_router] = lambda: router
    return router


def queue(*answers: Any) -> Callable[[str], Any]:
    """Answers one call after another (a transcription request carries no prompt to tell them apart)."""
    waiting = list(answers)
    return lambda _prompt: waiting.pop(0) if len(waiting) > 1 else waiting[0]


def by_question(**reads: dict[str, Any]) -> Callable[[str], Any]:
    """An extraction answer chosen by which question the prompt carries (keys: q1, q2, ...)."""
    prompts = {"q1": Q1, "q2": Q2, "q3": Q3}
    return lambda prompt: next(read for key, read in reads.items() if prompts[key] in prompt)


def reader(*said: Transcript, **reads: dict[str, Any]) -> FakeRouter:
    return use(FakeRouter(transcription=queue(*said), structured_extraction=by_question(**reads)))


async def questions_job(
    client: AsyncClient,
    *,
    requirements: list[str] | None = None,
    work_days: list[str] | None = None,
    optional_third: bool = True,
) -> str:
    created = await client.post(
        f"{API}/jobs",
        headers=ALEX,
        json={
            "title": "Line Cook", "status": "open", "location": "Austin, TX", "description": "Grill work.",
            "work_days": work_days or [],
        },
    )  # fmt: skip
    assert created.status_code == 201, created.text
    job_id = str(created.json()["id"])
    questions = [{"prompt": Q1}, {"prompt": Q2}]
    if optional_third:
        questions.append({"prompt": Q3, "required": False})
    saved = await client.put(
        f"{API}/jobs/{job_id}/application-questions",
        headers=ALEX,
        json={"questions": questions, "requirements": requirements or ["Grill experience", "Cash handling"]},
    )
    assert saved.status_code == 200, saved.text
    return job_id


class Applicant:
    """One applicant's way in: signed in (the /candidate routes) or a guest (/careers, with their token)."""

    def __init__(self, http: AsyncClient, base: str, headers: dict[str, str] | None = None) -> None:
        self.http = http
        self.base = base
        self.headers = headers or {}
        self.draft: dict[str, Any] = {}

    @property
    def path(self) -> str:
        return f"{API}{self.base}/video-applications/{self.draft['id']}"

    async def read(self) -> dict[str, Any]:
        response = await self.http.get(self.path, headers=self.headers)
        assert response.status_code == 200, response.text
        self.draft = response.json()
        return self.draft

    async def patch(self, expect: int = 200, **changes: Any) -> Any:
        response = await self.http.patch(
            self.path, headers=self.headers, json={"revision": self.draft["revision"], **changes}
        )
        assert response.status_code == expect, response.text
        if expect == 200:
            self.draft = response.json()
        return response

    async def record(
        self, question_id: str, *, milliseconds: int = 20_000, kinds: tuple[str, ...] = ("video", "audio")
    ) -> dict[str, Any]:
        """Record one answer: the picture and the sound, each announced, sent in parts and finished."""
        for kind in kinds:
            data = webm(milliseconds, stated=True)
            content_type = "video/webm;codecs=vp8,opus" if kind == "video" else "audio/webm;codecs=opus"
            created = await self.http.post(
                f"{self.path}/answers/{question_id}/media",
                headers=self.headers,
                json={"kind": kind, "content_type": content_type, "bytes": len(data), "duration_ms": milliseconds},
            )
            assert created.status_code == 201, created.text
            media = created.json()
            for index, part in enumerate(parts(data, media["part_bytes"])):
                sent = await self.http.put(
                    f"{self.path}/media/{media['id']}/parts/{index}", headers=self.headers, content=part
                )
                assert sent.status_code == 200, sent.text
            done = await self.http.post(f"{self.path}/media/{media['id']}/complete", headers=self.headers)
            assert done.status_code == 200, done.text
        return await self.read()

    async def submit(self, expect: int = 200, **body: Any) -> Any:
        await self.read()
        response = await self.http.post(
            f"{self.path}/submit",
            headers=self.headers,
            json={"revision": self.draft["revision"], "confirmed": True, "terms_accepted": True, **body},
        )
        assert response.status_code == expect, response.text
        return response.json()


def answer(draft: dict[str, Any], question_id: str) -> dict[str, Any]:
    return next(item for item in draft["questions"] if item["id"] == question_id)


async def signed_in(client: AsyncClient, job_id: str, **body: Any) -> Applicant:
    started = await client.post(
        f"{API}/candidate/jobs/{job_id}/video-application",
        json={"processing_consent": True, "recording_consent": True, "phone": "+1 512 555 0199", **body},
    )
    assert started.status_code == 201, started.text
    applicant = Applicant(client, "/candidate")
    applicant.draft = started.json()
    return applicant


async def guest(anonymous: AsyncClient, job_id: str, **body: Any) -> tuple[Applicant, str]:
    started = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "processing_consent": True, "recording_consent": True, **body},
    )
    assert started.status_code == 201, started.text
    token = started.json()["token"]
    applicant = Applicant(anonymous, "/careers", {"X-Application-Token": token})
    applicant.draft = started.json()["draft"]
    return applicant, token


# --- signed in, start to finish --------------------------------------------------------------------------------


async def test_a_signed_in_candidate_answers_each_question_reviews_and_sends_once(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await questions_job(client)
    router = reader(spoken(SAID_1), spoken(SAID_2), q1=READ_1, q2=READ_2)

    # The questions are there to read before anything is recorded.
    state = (await client.get(f"{API}/candidate/jobs/{job_id}/video-application")).json()
    assert state["offered"] is True and state["draft"] is None and state["applied"] is False
    assert [item["prompt"] for item in state["questions"]] == [Q1, Q2, Q3]
    assert state["limits"]["answer_seconds"] == 60 and state["applicant"]["email"] == "sophia.martinez@example.com"

    # A phone number and both consents are needed to start.
    no_phone = await client.post(
        f"{API}/candidate/jobs/{job_id}/video-application", json={"processing_consent": True, "recording_consent": True}
    )
    assert no_phone.status_code == 422
    unconsented = await client.post(
        f"{API}/candidate/jobs/{job_id}/video-application",
        json={"processing_consent": True, "recording_consent": False, "phone": "+1 512 555 0199"},
    )
    assert unconsented.status_code == 422 and code(unconsented) == "recording_consent_required"

    me = await signed_in(client, job_id)
    assert me.draft["method"] == "video" and me.draft["contact"]["full_name"] == "Sophia Martinez"
    assert (me.draft["contact"]["first_name"], me.draft["contact"]["last_name"]) == ("Sophia", "Martinez")
    assert me.draft["can_submit"] is False
    assert {"Answer question 1.", "Answer question 2."} <= set(me.draft["missing"])
    again = await signed_in(client, job_id)  # starting again picks up the same draft
    assert again.draft["id"] == me.draft["id"]

    # A recording over the answer's limit is refused before a byte is sent.
    too_long = await client.post(
        f"{me.path}/answers/q1/media",
        json={"kind": "audio", "content_type": "audio/webm", "bytes": 1000, "duration_ms": 75_000},
    )
    assert too_long.status_code == 422 and code(too_long) == "media_too_long"
    nowhere = await client.post(
        f"{me.path}/answers/q9/media",
        json={"kind": "audio", "content_type": "audio/webm", "bytes": 1000, "duration_ms": 5_000},
    )
    assert nowhere.status_code == 404 and code(nowhere) == "question_not_found"

    # Question 1: recorded, turned into text, read. What the transcript doesn't carry is dropped.
    await me.record("q1")
    first = answer(me.draft, "q1")
    assert first["answered"] is True and first["processing"] == "ready", first
    assert first["transcript"]["text"] == SAID_1
    read = first["extracted"]
    assert read["answer"] == "Two years as a line cook at Rosie's Diner" and read["addresses"] == "yes"
    assert read["quote"]["text"] == "I worked at Rosie's Diner for two years as a line cook"
    assert read["quote"]["start_ms"] == 0 and read["quote"]["end_ms"] > 0
    assert [fact["value"] for fact in read["facts"]] == ["Two years as a line cook", "Grill"]
    assert read["unsupported"] == 1  # the certificate nobody mentioned
    assert {call.feature for call in router.calls} == {"application.transcription", "application.extraction"}

    # Question 2, then their own wording of it: a rewording stays theirs, a new fact is a clarification.
    await me.record("q2")
    assert answer(me.draft, "q2")["extracted"]["missing"] == ["Doesn't say which weekday evenings"]
    await me.patch(answers=[{"id": "q2", "edited_text": "Weekends, and most evenings after five"}])
    assert answer(me.draft, "q2")["edited"]["material"] is False
    await me.patch(answers=[{"id": "q2", "edited_text": "Weekends, and Monday to Thursday evenings after 5:30"}])
    edited = answer(me.draft, "q2")
    assert edited["edited"]["material"] is True
    assert edited["transcript"]["text"] == SAID_2  # what they said is never rewritten
    await me.patch(answers=[{"id": "q1", "remove_facts": ["f2"]}])
    assert [fact["removed"] for fact in answer(me.draft, "q1")["extracted"]["facts"]] == [False, True]
    stale = await client.patch(me.path, json={"revision": me.draft["revision"] - 1, "phone": "+1 512 555 0100"})
    assert stale.status_code == 409 and code(stale) == "stale_draft"

    # The optional question can stay unanswered. Sending needs an explicit confirmation, then happens once.
    assert me.draft["can_submit"] is True, me.draft["missing"]
    unconfirmed = await me.submit(422, confirmed=False)
    assert unconfirmed["error"]["code"] == "confirmation_required"
    no_terms = await me.submit(422, terms_accepted=False)
    assert no_terms["error"]["code"] == "terms_required"
    sent = await me.submit()
    assert sent["status"] == "submitted" and sent["job_title"] == "Line Cook"
    assert (await me.submit())["status"] == "already_submitted"
    application_id = sent["application_id"]

    async with sessions() as session:
        application = await session.get(Application, uuid.UUID(application_id))
        assert application is not None and application.phone is not None
        (snapshot,) = await session.scalars(
            select(ApplicationSubmission.snapshot).where(ApplicationSubmission.application_id == application.id)
        )
        assert snapshot["mode"] == "questions" and snapshot["schema"] == 2
        assert snapshot["consent"]["terms_version"] == "2026-10" and snapshot["consent"]["terms_at"]
        assert [item["prompt"] for item in snapshot["questions"]] == [Q1, Q2, Q3]
        assert snapshot["answers"]["q2"]["edited"]["material"] is True
        assert snapshot["answers"]["q3"]["media"] == {"video": None, "audio": None}
        assert {item["question_id"] for item in snapshot["media"]} == {"q1", "q2"}
        actions = list(
            await session.scalars(select(AuditEvent.action).where(AuditEvent.application_id == application.id))
        )
        assert "application.submitted" in actions

    # Their portal shows what they sent, question by question.
    portal = (await client.get(f"{API}/candidate/applications/{application_id}/submission")).json()
    assert portal["mode"] == "questions" and portal["guided"] is True
    assert [item["prompt"] for item in portal["questions"]] == [Q1, Q2, Q3]
    assert portal["questions"][1]["edited"] == "Weekends, and Monday to Thursday evenings after 5:30"
    assert portal["questions"][0]["transcript"] == SAID_1

    # Once sent it can be read, never changed.
    late = await client.patch(me.path, json={"revision": me.draft["revision"], "phone": "+1 512 555 0100"})
    assert late.status_code == 409 and code(late) == "already_submitted"
    assert (await client.get(f"{API}/candidate/jobs/{job_id}/video-application")).json()["applied"] is True


async def test_the_hiring_team_reads_evidence_in_words_and_opens_recordings_only_with_consent(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await questions_job(client)
    reader(spoken(SAID_1), spoken(SAID_2), q1=READ_1, q2=READ_2)
    me = await signed_in(client, job_id)
    await me.record("q1")
    await me.record("q2")
    await me.patch(
        answers=[{"id": "q2", "edited_text": "Weekends, and I have cash handling experience from the diner"}]
    )
    application_id = (await me.submit())["application_id"]
    path = f"{API}/applications/{application_id}"

    view = (await client.get(f"{path}/video-answers", headers=ALEX)).json()
    assert view["method"] == "video" and view["question_version"] == 1 and view["redacted"] is False
    statuses = {item["id"]: item["status"] for item in view["questions"]}
    assert statuses == {"q1": "evidence_provided", "q2": "requires_clarification", "q3": "not_mentioned"}
    first = view["questions"][0]
    assert first["answer"] == "Two years as a line cook at Rosie's Diner" and first["answer_source"] == "ai_extracted"
    assert first["excerpt"]["text"] == "I worked at Rosie's Diner for two years as a line cook"
    assert first["excerpt"]["start_ms"] == 0 and first["media_id"] is not None
    second = view["questions"][1]
    assert second["clarification"].startswith("Weekends, and I have cash handling") and second["clarification_material"]
    requirements = {item["requirement"]: item["status"] for item in view["requirements"]}
    assert requirements == {"Grill experience": "evidence_provided", "Cash handling": "requires_clarification"}
    assert "none of it has been checked" in view["notice"].lower()
    # Nothing ranks or scores anyone.
    assert not any(key in str(view).lower() for key in ("score", "rank", "fit"))

    # The recordings stay private until a shortlist, a request and the candidate's agreement.
    assert view["recording"]["state"] == "not_shortlisted" and view["recording"]["can_play"] is False
    media_id = first["media_id"]
    assert reason(await client.get(f"{path}/recording?media={media_id}", headers=ALEX)) == "not_shortlisted"
    assert (await client.post(f"{path}/shortlist", headers=ALEX)).status_code == 200
    assert (await client.post(f"{path}/recording/request", headers=ALEX, json={})).status_code == 200
    assert reason(await client.get(f"{path}/recording?media={media_id}", headers=ALEX)) == "not_approved"
    request = (await requests_of(client, application_id))[0]
    decided = await client.post(
        f"{API}/candidate/recording-requests/{request['id']}/decision", json={"approve": True, "sharing_consent": True}
    )
    assert decided.status_code == 200, decided.text
    opened = (await client.get(f"{path}/video-answers", headers=ALEX)).json()
    assert opened["recording"]["can_play"] is True
    played = await client.get(f"{path}/recording?media={media_id}", headers=ALEX)
    assert played.status_code == 200 and played.headers["content-type"].startswith("video/")
    second_media = opened["questions"][1]["media_id"]
    assert (await client.get(f"{path}/recording?media={second_media}", headers=ALEX)).status_code == 200
    stranger = await client.get(f"{path}/recording?media={uuid.uuid4()}", headers=ALEX)
    assert stranger.status_code in (403, 404)

    # Another company sees none of it.
    sam = await link(sessions, "sam@samscafe.example")
    assert (await client.get(f"{path}/video-answers", headers=sam)).status_code == 404
    assert (await client.get(f"{path}/recording?media={media_id}", headers=sam)).status_code == 404


async def test_a_resume_application_is_not_a_video_application(client: AsyncClient, guided: LocalMediaStorage) -> None:
    missing = await client.get(f"{API}/applications/{application_id('sophia-martinez')}/video-answers", headers=ALEX)
    assert missing.status_code == 404 and code(missing) == "not_a_video_application"


# --- reading that fails, or claims too much ---------------------------------------------------------------------


async def test_an_answer_that_cannot_be_read_keeps_its_recording_and_can_be_tried_again(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client, optional_third=False)
    router = use(FakeRouter(transcription=PROVIDER_FAILED, structured_extraction=by_question(q1=READ_1, q2=READ_2)))
    me = await signed_in(client, job_id)
    await me.record("q1")
    failed = answer(me.draft, "q1")
    assert failed["answered"] is True  # the recording counts: the candidate isn't held up by our failure
    assert (failed["processing"], failed["processing_code"]) == ("needs_input", "transcription_failed")
    assert failed["processing_message"] and failed["transcript"] is None and failed["extracted"] is None

    router.script(Task.TRANSCRIPTION, spoken(SAID_1))
    retried = await client.post(f"{me.path}/answers/q1/process")
    assert retried.status_code == 202, retried.text
    done = answer(await me.read(), "q1")
    assert done["processing"] == "ready" and done["extracted"]["answer"] == READ_1["answer"]


async def test_a_reading_that_claims_more_than_was_said_is_cut_back_to_what_was(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client, optional_third=False)
    invented = {
        "addresses": "yes",
        "answer": "Five years as head chef at a Michelin restaurant",
        "quote": "I was head chef for five years",
        "missing": ["Seems nervous", "Doesn't say which grill"],
        "facts": [{"kind": "qualification", "value": "ServSafe Manager", "quote": "I hold ServSafe Manager"}],
    }
    reader(spoken(SAID_1), q1=invented)
    me = await signed_in(client, job_id)
    await me.record("q1")
    read = answer(me.draft, "q1")["extracted"]
    assert read["answer"] is None and read["quote"] is None and read["facts"] == []
    assert read["unsupported"] == 3


async def test_re_recording_replaces_the_earlier_take_and_its_reading(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await questions_job(client, optional_third=False)
    reader(spoken(SAID_1), spoken("I cooked at a food truck for a summer."), q1=READ_1)
    me = await signed_in(client, job_id)
    await me.record("q1")
    old = {item["id"] for item in answer(me.draft, "q1")["media"]}
    deleted = await client.delete(f"{me.path}/answers/q1")
    assert deleted.status_code == 200
    cleared = answer(deleted.json(), "q1")
    assert cleared["media"] == [] and cleared["transcript"] is None and cleared["answered"] is False
    use(FakeRouter(transcription=spoken("I cooked at a food truck for a summer."), structured_extraction={
        "addresses": "partly", "answer": "Cooked at a food truck for a summer",
        "quote": "I cooked at a food truck for a summer", "missing": [], "facts": []}))  # fmt: skip
    await me.record("q1")
    retaken = answer(me.draft, "q1")
    assert retaken["transcript"]["text"] == "I cooked at a food truck for a summer."
    assert {item["id"] for item in retaken["media"]}.isdisjoint(old)
    async with sessions() as session:
        statuses = {
            str(row.id): row.status
            for row in await session.scalars(
                select(ApplicationMedia).where(ApplicationMedia.id.in_([uuid.UUID(item) for item in old]))
            )
        }
        assert set(statuses.values()) == {"deleted"}


# --- accommodations ---------------------------------------------------------------------------------------------


async def test_an_accommodation_changes_how_they_answer_and_is_shown_to_the_employer(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client, optional_third=False)
    reader(spoken(SAID_1), q1=READ_1, q2=READ_2)
    me = await signed_in(client, job_id)

    await me.patch(accommodation={"types": ["more_time"], "note": "I need longer to answer."})
    assert me.draft["limits"]["answer_seconds"] == 120 and me.draft["method"] == "video"
    await me.patch(accommodation={"types": ["camera_off"]})
    assert me.draft["method"] == "voice" and me.draft["limits"]["answer_seconds"] == 60
    await me.record("q1", kinds=("audio",))
    assert answer(me.draft, "q1")["answered"] is True
    picture = await client.post(
        f"{me.path}/answers/q2/media",
        json={"kind": "video", "content_type": "video/webm", "bytes": 1000, "duration_ms": 5_000},
    )
    assert picture.status_code == 409 and code(picture) == "method_mismatch"

    # Written answers, read the same way as spoken ones.
    await me.patch(accommodation={"types": ["written"], "note": "I can't use a camera or microphone."})
    assert me.draft["method"] == "text"
    await me.patch(answers=[{"id": "q2", "written": SAID_2}])
    written = answer(await me.read(), "q2")
    assert written["written"] == SAID_2 and written["extracted"]["answer"] == READ_2["answer"]
    await me.patch(answers=[{"id": "q1", "written": SAID_1}])
    application_id = (await me.submit())["application_id"]

    view = (await client.get(f"{API}/applications/{application_id}/video-answers", headers=ALEX)).json()
    assert view["method"] == "text" and view["accommodation"]["types"] == ["written"]
    assert view["accommodation"]["note"] == "I can't use a camera or microphone."
    assert view["questions"][1]["answer_source"] == "ai_extracted"


async def test_written_answers_are_only_for_the_written_accommodation(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client)
    me = await signed_in(client, job_id)
    refused = await me.patch(409, answers=[{"id": "q1", "written": "I worked at a diner."}])
    assert code(refused) == "written_not_requested"
    nothing = await me.patch(409, answers=[{"id": "q1", "edited_text": "I worked at a diner."}])
    assert code(nothing) == "nothing_to_edit"


# --- guests -----------------------------------------------------------------------------------------------------


async def test_a_guest_applies_without_an_account_and_only_their_token_opens_the_draft(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await questions_job(client, optional_third=False)
    reader(spoken(SAID_1), spoken(SAID_2), q1=READ_1, q2=READ_2)
    state = (await anonymous.get(f"{API}/careers/jobs/{job_id}/video-application")).json()
    assert state["offered"] is True and state["applicant"] is None and len(state["questions"]) == 2

    missing_phone = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "phone": "", "processing_consent": True, "recording_consent": True},
    )
    assert missing_phone.status_code == 422
    missing_last_name = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "last_name": "  ", "processing_consent": True, "recording_consent": True},
    )
    assert missing_last_name.status_code == 422

    me, token = await guest(anonymous, job_id)
    assert me.draft["guest"] is True and me.draft["contact"]["email"] == GUEST["email"]
    assert len(token) >= 40
    async with sessions() as session:
        stored = str((await session.scalars(select(Candidate).where(Candidate.email == GUEST["email"]))).one().email)
        assert stored == GUEST["email"]
        rows = await session.execute(select(Application).where(Application.job_id == uuid.UUID(job_id)))
        assert rows.first() is None  # nothing is an application until it is sent

    # Without the token, with a wrong one, or from the signed-in routes, the draft doesn't exist.
    bare = await anonymous.get(me.path)
    assert bare.status_code == 404 and code(bare) == "draft_not_found"
    assert (await anonymous.get(me.path, headers={"X-Application-Token": "x" * 43})).status_code == 404
    assert (await client.get(f"{API}/candidate/video-applications/{me.draft['id']}")).status_code == 404
    other, _ = await guest(anonymous, job_id, email="casey.lee@example.net", first_name="Casey", last_name="Lee")
    assert (await anonymous.get(other.path, headers=me.headers)).status_code == 404

    await me.patch(first_name="Jordan A.")
    contact = me.draft["contact"]
    assert (contact["first_name"], contact["last_name"], contact["full_name"]) == (
        "Jordan A.",
        "Rivera",
        "Jordan A. Rivera",
    )
    await me.record("q1")
    await me.record("q2")
    sent = await me.submit()
    assert sent["status"] == "submitted" and sent["email"] == GUEST["email"]
    async with sessions() as session:
        application = await session.get(Application, uuid.UUID(sent["application_id"]))
        assert application is not None and application.phone is not None
    view = (await client.get(f"{API}/applications/{sent['application_id']}/video-answers", headers=ALEX)).json()
    assert view["questions"][0]["status"] == "evidence_provided"


async def test_self_identification_is_kept_only_with_the_candidates_own_answers(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    """Gender, veteran status and ethnicity are optional, and the employer never sees them: they go to the
    candidate's own voluntary answers, never into the application, its snapshot, its audit event, the hiring team's
    views or the assistant's context."""
    job_id = await questions_job(client, optional_third=False)
    reader(spoken(SAID_1), spoken(SAID_2), q1=READ_1, q2=READ_2)
    me, _ = await guest(anonymous, job_id)
    await me.record("q1")
    await me.record("q2")
    wrong = await me.submit(422, self_identification={"gender": "robot"})
    assert wrong["error"]["code"] == "validation_error"
    given = {"gender": "non_binary", "veteran_status": "protected_veteran", "race_ethnicity": "hispanic_latino"}
    sent = await me.submit(self_identification=given)
    application_id = sent["application_id"]

    async with sessions() as session:
        candidate = (await session.scalars(select(Candidate).where(Candidate.email == GUEST["email"]))).one()
        row = await session.get(CandidateDemographics, candidate.id)
        assert row is not None
        assert (row.gender, row.veteran_status, row.race_ethnicity) == (
            "non_binary",
            "protected_veteran",
            "hispanic_latino",
        )
        assert row.region is None and row.disability_status is None and row.sexual_orientation is None
        (snapshot,) = await session.scalars(
            select(ApplicationSubmission.snapshot).where(
                ApplicationSubmission.application_id == uuid.UUID(application_id)
            )
        )
        audits = list(
            await session.scalars(
                select(AuditEvent.details).where(AuditEvent.application_id == uuid.UUID(application_id))
            )
        )
    seen = [json.dumps(snapshot), json.dumps(audits)]
    for path in (
        f"{API}/applications/{application_id}/video-answers",
        f"{API}/applications/{application_id}/evidence",
        f"{API}/candidates?job_id={job_id}",
        f"{API}/candidates/{candidate.id}",
    ):
        response = await client.get(path, headers=ALEX)
        assert response.status_code == 200, (path, response.text)
        seen.append(response.text)
    for text in seen:
        for word in ("non_binary", "protected_veteran", "hispanic_latino", "veteran", "gender", "ethnicity"):
            assert word not in text.lower(), word

    # Answering again with fewer answers keeps the others; "prefer not to say" is an answer too.
    async with sessions() as session:
        from app.schemas.video_apply import SelfIdentificationIn
        from app.services.video_apply import submit as sending

        await sending._self_identify(session, candidate, SelfIdentificationIn(gender="prefer_not_to_say"))
        await session.commit()
        row = await session.get(CandidateDemographics, candidate.id)
        assert row is not None and (row.gender, row.veteran_status) == ("prefer_not_to_say", "protected_veteran")


async def test_a_guest_with_an_account_signs_in_and_staff_emails_are_refused(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client)
    account = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "email": "sophia.martinez@example.com", "processing_consent": True, "recording_consent": True},
    )
    assert account.status_code == 409 and code(account) == "sign_in_required"
    staff = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "email": ALEX_EMAIL, "processing_consent": True, "recording_consent": True},
    )
    assert staff.status_code == 422 and code(staff) == "email_not_accepted"


# --- the other way of applying stays apart ----------------------------------------------------------------------


async def test_the_single_answer_routes_never_open_a_video_application(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client)
    me = await signed_in(client, job_id)
    assert (await client.get(f"{API}/candidate/intake/{me.draft['id']}")).status_code == 404
    intake = (await client.get(f"{API}/candidate/jobs/{job_id}/intake")).json()
    assert intake["draft"] is None and intake["offered"] is False
    refused = await client.post(
        f"{API}/candidate/jobs/{job_id}/intake",
        json={"method": "text", "processing_consent": True, "recording_consent": False},
    )
    assert refused.status_code == 409


async def test_with_the_feature_off_no_video_application_starts(client: AsyncClient, anonymous: AsyncClient) -> None:
    created = await client.post(
        f"{API}/jobs", headers=ALEX, json={"title": "Line Cook", "status": "open", "location": "Austin, TX"}
    )
    job_id = created.json()["id"]
    refused = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "processing_consent": True, "recording_consent": True},
    )
    assert refused.status_code == 409 and code(refused) == "video_not_available"
    signed = await client.post(
        f"{API}/candidate/jobs/{job_id}/video-application",
        json={"processing_consent": True, "recording_consent": True, "phone": "+1 512 555 0199"},
    )
    assert signed.status_code == 409 and code(signed) == "video_not_available"


@pytest.mark.parametrize("phone", ["12", "call me", "+1 (512) 555-0199 ext 4444444444444"])
async def test_a_phone_number_must_look_like_one(client: AsyncClient, guided: LocalMediaStorage, phone: str) -> None:
    job_id = await questions_job(client)
    response = await client.post(
        f"{API}/candidate/jobs/{job_id}/video-application",
        json={"processing_consent": True, "recording_consent": True, "phone": phone},
    )
    assert response.status_code == 422


async def test_someone_who_cannot_be_recorded_starts_with_written_answers(
    anonymous: AsyncClient, client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await questions_job(client, optional_third=False)
    reader(q1=READ_1, q2=READ_2)
    started = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={
            **GUEST,
            "processing_consent": True,
            "recording_consent": False,
            "accommodation": {"types": ["written"], "note": "I can't use a camera."},
        },
    )
    assert started.status_code == 201, started.text
    draft = started.json()["draft"]
    assert draft["method"] == "text" and draft["recording_consent"] is False
    assert draft["accommodation"]["types"] == ["written"]
    assert "Agree to be recorded." not in draft["missing"]
    # Without that adjustment, recording needs consent.
    refused = await anonymous.post(
        f"{API}/careers/jobs/{job_id}/video-application",
        json={**GUEST, "email": "sam.ortiz@example.net", "processing_consent": True, "recording_consent": False},
    )
    assert refused.status_code == 422 and code(refused) == "recording_consent_required"
