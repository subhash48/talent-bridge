"""Shared by the tests of applying by describing your experience: a deterministic stand-in for the model router,
synthetic recordings, and the few steps every test repeats (a job that takes such applications, a draft, an
upload).

Nothing here is a real provider or a real person. FakeRouter answers from what the test scripted, marked
"fixture", and runs the caller's own checks exactly as the real router does, so what a test sees kept or dropped
is what the application would keep or drop.
"""

import uuid
from collections.abc import Callable
from typing import Any

from httpx import AsyncClient
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import AuditEvent
from app.services.ai import structured
from app.services.ai.router import (
    INVALID_OUTPUT,
    NOT_CONFIGURED,
    PROVIDER_FAILED,
    RouteContext,
    Routed,
    Segment,
    Speech,
    Task,
    Transcript,
    Word,
    unavailable,
)
from tests.conftest import ALEX_AUTH, API, bearer
from tests.media_support import parts, webm

ALEX = bearer(ALEX_AUTH)
DESCRIPTION = """Payments platform.

Requirements: Python, Redis, Caching, 3+ years of PostgreSQL

Nice to have: Terraform
"""
PART = 2 * 1024 * 1024


def spoken(*lines: str, pace_ms: int = 400) -> Transcript:
    """A transcript of the given sentences, one segment each, every word timed at an even pace."""
    segments = []
    clock = 0
    for line in lines:
        words = []
        for word in line.split():
            words.append(Word(word, clock, clock + pace_ms - 50))
            clock += pace_ms
        segments.append(Segment(" ".join(line.split()), words[0].start_ms, words[-1].end_ms, tuple(words)))
        clock += 600
    return Transcript(" ".join(segment.text for segment in segments), tuple(segments), duration_ms=clock, language="en")


class FakeRouter:
    """A scripted ModelRouter. For each task, what it answers:

    - a value: a Transcript, or a dict the schema is validated against (a model's JSON reply);
    - a code (NOT_CONFIGURED, PROVIDER_FAILED, ...): unavailable with that code;
    - an Exception: raised, as a timeout inside a provider adapter would be;
    - a callable: called with the prompt, returning any of the above.

    A task with nothing scripted isn't available. Every request is kept in `calls`, without its content.
    """

    def __init__(self, **answers: Any) -> None:
        self.answers: dict[Task, Any] = {Task(name): value for name, value in answers.items()}
        self.calls: list[RouteContext] = []
        self.prompts: list[str] = []

    def script(self, task: Task, answer: Any) -> None:
        self.answers[task] = answer

    def available(self, task: Task) -> bool:
        answer = self.answers.get(task)
        return answer is not None and answer != NOT_CONFIGURED

    def _answer(self, context: RouteContext, prompt: str = "") -> Any:
        self.calls.append(context)
        self.prompts.append(prompt)
        answer = self.answers.get(context.task, NOT_CONFIGURED)
        if callable(answer) and not isinstance(answer, type):
            answer = answer(prompt)
        if isinstance(answer, Exception):
            raise answer
        return answer

    async def transcribe(
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        audio: bytes,
        content_type: str,
        duration_ms: int | None = None,
        language: str | None = None,
    ) -> Routed[Transcript]:
        answer = self._answer(context)
        if isinstance(answer, str):
            return unavailable(answer, "scripted")
        return Routed(value=answer, source="fixture", provider="fixture", model="fixture-stt-1")

    async def structured[Model: BaseModel](
        self,
        session: AsyncSession,
        context: RouteContext,
        *,
        system: str,
        prompt: str,
        schema: type[Model],
        check: Callable[[Model], Model] | None = None,
        max_output_tokens: int = 1500,
    ) -> Routed[Model]:
        answer = self._answer(context, prompt)
        if isinstance(answer, str):
            return unavailable(answer, "scripted")
        try:
            value = schema.model_validate(answer)
            if check is not None:
                value = check(value)
        except ValidationError:
            return unavailable(INVALID_OUTPUT, "the reply didn't match the schema")
        except structured.Rejected as rejected:
            return Routed(
                value=None,
                source="unavailable",
                code=INVALID_OUTPUT,
                reason="rejected",
                unsupported=rejected.unsupported,
            )
        return Routed(value=value, source="fixture", provider="fixture", model="fixture-llm-1")

    async def speak(
        self, session: AsyncSession, context: RouteContext, *, text: str, voice: str | None = None
    ) -> Routed[Speech]:
        answer = self._answer(context)
        if isinstance(answer, str):
            return unavailable(answer, "scripted")
        return Routed(value=answer, source="fixture", provider="fixture", model="fixture-tts-1")


__all__ = ["ALEX", "INVALID_OUTPUT", "NOT_CONFIGURED", "PROVIDER_FAILED", "FakeRouter", "spoken"]


async def open_job(client: AsyncClient, *, title: str = "Platform Engineer", guided: bool = True) -> str:
    """A job on the board with approved criteria (Python, Redis, Caching, PostgreSQL, Terraform), taking
    applications made by describing your experience unless guided=False."""
    job = await client.post(
        f"{API}/jobs",
        headers=ALEX,
        json={"title": title, "status": "open", "location": "Remote", "description": DESCRIPTION},
    )
    assert job.status_code == 201, job.text
    job_id = job.json()["id"]
    state = (await client.get(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX)).json()
    approved = await client.post(
        f"{API}/jobs/{job_id}/screening/criteria",
        headers=ALEX,
        json={"criteria": state["draft"], "settings": {}, "reason": "From the posting"},
    )
    assert approved.status_code == 201, approved.text
    if guided:
        switched = await client.put(f"{API}/jobs/{job_id}/guided-applications", headers=ALEX, json={"enabled": True})
        assert switched.status_code == 200 and switched.json()["offered"] is True, switched.text
    return job_id


async def criteria_ids(client: AsyncClient, job_id: str) -> dict[str, str]:
    """The job's approved criteria: label -> id."""
    state = (await client.get(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX)).json()
    return {item["label"]: item["id"] for item in state["current"]["criteria"]}


async def start(
    client: AsyncClient, job_id: str, method: str = "text", headers: dict[str, str] | None = None
) -> dict[str, Any]:
    response = await client.post(
        f"{API}/candidate/jobs/{job_id}/intake",
        headers=headers,
        json={"method": method, "processing_consent": True, "recording_consent": method != "text"},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def save(
    client: AsyncClient, draft: dict[str, Any], headers: dict[str, str] | None = None, **changes: Any
) -> dict[str, Any]:
    response = await client.patch(
        f"{API}/candidate/intake/{draft['id']}", headers=headers, json={"revision": draft["revision"], **changes}
    )
    assert response.status_code == 200, response.text
    return response.json()


async def read(client: AsyncClient, draft_id: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    response = await client.get(f"{API}/candidate/intake/{draft_id}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def process(client: AsyncClient, draft_id: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    """Ask for the answer to be read and return the draft once that has finished. (With the test client the work
    queued behind the response has run by the time the response is back.)"""
    response = await client.post(f"{API}/candidate/intake/{draft_id}/process", headers=headers)
    assert response.status_code == 202, response.text
    return await read(client, draft_id, headers)


async def upload(
    client: AsyncClient,
    draft_id: str,
    kind: str = "audio",
    *,
    data: bytes | None = None,
    milliseconds: int = 20_000,
    content_type: str | None = None,
    headers: dict[str, str] | None = None,
    complete: bool = True,
) -> dict[str, Any]:
    """Announce a recording, send every part and finish it. Returns the recording as the API describes it."""
    data = data if data is not None else webm(milliseconds, stated=True)
    content_type = content_type or ("video/webm;codecs=vp8,opus" if kind == "video" else "audio/webm;codecs=opus")
    created = await client.post(
        f"{API}/candidate/intake/{draft_id}/media",
        headers=headers,
        json={"kind": kind, "content_type": content_type, "bytes": len(data), "duration_ms": milliseconds},
    )
    assert created.status_code == 201, created.text
    media = created.json()
    for index, part in enumerate(parts(data, media["part_bytes"])):
        sent = await client.put(
            f"{API}/candidate/intake/{draft_id}/media/{media['id']}/parts/{index}", headers=headers, content=part
        )
        assert sent.status_code == 200, sent.text
        media = sent.json()
    if complete:
        done = await client.post(f"{API}/candidate/intake/{draft_id}/media/{media['id']}/complete", headers=headers)
        assert done.status_code == 200, done.text
        media = done.json()
    return media


async def submit(
    client: AsyncClient, draft_id: str, headers: dict[str, str] | None = None, **extra: Any
) -> dict[str, Any]:
    draft = await read(client, draft_id, headers)
    assert draft["can_submit"], draft["missing"]
    response = await client.post(
        f"{API}/candidate/intake/{draft_id}/submit",
        headers=headers,
        json={"revision": draft["revision"], "confirm": True, **extra},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def typed_application(
    client: AsyncClient, job_id: str, answer: str, headers: dict[str, str] | None = None
) -> str:
    """A written application with nothing read by a model: the candidate's own words, submitted. Returns the
    application's id."""
    draft = await start(client, job_id, "text", headers)
    await save(client, draft, headers, answer_text=answer)
    return (await submit(client, draft["id"], headers))["application_id"]


# What a candidate says in the tests of review and retention: one concrete example that never names Redis, and one
# bare claim.
SAID = (
    "I worked at Northwind Pay as a backend engineer. "
    "I added a write-through cache in front of the ledger service so repeat reads stopped hitting the database. "
    "I also know Terraform."
)


def code(response: Any) -> str:
    return str(response.json()["error"]["code"])


def reason(response: Any) -> str:
    """Why a recording was refused (403 recording_not_available carries the reason's code)."""
    assert response.status_code == 403 and code(response) == "recording_not_available", response.text
    return str(response.json()["error"]["details"]["reason"])


async def recorded_application(client: AsyncClient, job_id: str, *, data: bytes | None = None, said: str = SAID) -> str:
    """A submitted application with a (synthetic) video recording and its answer typed by the candidate, as when
    no model is available to read the recording. Returns the application's id."""
    draft = await start(client, job_id, "video")
    await upload(client, draft["id"], "video", data=data or webm(20_000, stated=True, filler=400))
    await upload(client, draft["id"], "audio")
    await save(client, await read(client, draft["id"]), answer_text=said)
    return str((await submit(client, draft["id"]))["application_id"])


async def audit_of(sessions: async_sessionmaker[AsyncSession], application_id: str) -> list[str]:
    """The audit trail's actions for one application, oldest first."""
    async with sessions() as session:
        return list(
            await session.scalars(
                select(AuditEvent.action)
                .where(AuditEvent.application_id == uuid.UUID(application_id))
                .order_by(AuditEvent.created_at)
            )
        )


async def requests_of(client: AsyncClient, application_id: str) -> list[dict[str, Any]]:
    """The requests for the recording, as the candidate sees them (newest first)."""
    response = await client.get(f"{API}/candidate/applications/{application_id}/submission")
    assert response.status_code == 200, response.text
    return list(response.json()["access"])


async def share_recording(client: AsyncClient, application_id: str) -> dict[str, Any]:
    """Shortlist, ask, and have the candidate agree. Returns the approval as the candidate sees it."""
    path = f"{API}/applications/{application_id}"
    assert (await client.post(f"{path}/shortlist", headers=ALEX)).status_code == 200
    assert (await client.post(f"{path}/recording/request", headers=ALEX, json={})).status_code == 200
    request = (await requests_of(client, application_id))[0]
    answered = await client.post(
        f"{API}/candidate/recording-requests/{request['id']}/decision", json={"approve": True, "sharing_consent": True}
    )
    assert answered.status_code == 200, answered.text
    return dict(answered.json()["access"][0])
