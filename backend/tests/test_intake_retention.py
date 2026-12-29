"""Retention (services/intake/retention.py and its command, python -m app.db.media): what is deleted, when, what a
hold keeps, and that keeping never opens anything.

Time is moved by ageing the records, never by waiting. Everything recorded here is synthetic.
"""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.db import media as cli
from app.integrations.media_storage import LocalMediaStorage
from app.models import (
    ApplicationDraft,
    ApplicationEvidence,
    ApplicationMedia,
    ApplicationSubmission,
    AuditEvent,
    MediaAccessGrant,
    ScreeningRun,
)
from app.models.base import utcnow
from app.services.evidence import support
from app.services.intake import retention
from tests.conftest import API
from tests.intake_support import (
    ALEX,
    SAID,
    audit_of,
    code,
    open_job,
    reason,
    recorded_application,
    requests_of,
    share_recording,
    start,
    typed_application,
    upload,
)

Sessions = async_sessionmaker[AsyncSession]


async def sweep(sessions: Sessions, store: LocalMediaStorage | None, **options: Any) -> dict[str, int]:
    async with sessions() as session:
        return await retention.sweep(session, store, **options)


async def age(sessions: Sessions, model: Any, row_id: Any, **values: Any) -> None:
    """Set dates on one record, as if time had passed."""
    async with sessions() as session:
        await session.execute(update(model).where(model.id == uuid.UUID(str(row_id))).values(**values))
        await session.commit()


async def recordings(sessions: Sessions) -> list[ApplicationMedia]:
    async with sessions() as session:
        return list(await session.scalars(select(ApplicationMedia).order_by(ApplicationMedia.created_at)))


def loose_key() -> str:
    return f"{uuid.uuid4()}/{uuid.uuid4()}"


# --- uploads and drafts ----------------------------------------------------------------------------------------


async def test_an_upload_never_finished_goes_after_its_window_with_its_parts(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    draft = await start(client, job_id, "video")
    unfinished = await upload(client, draft["id"], "video", complete=False)
    assert unfinished["status"] == "uploading" and len(await guided.keys()) == 1

    assert (await sweep(sessions, guided))["uploads_abandoned"] == 0  # inside its window: left alone
    assert len(await guided.keys()) == 1
    await age(
        sessions,
        ApplicationMedia,
        unfinished["id"],
        updated_at=utcnow() - timedelta(hours=settings.orphan_upload_hours + 1),
    )
    done = await sweep(sessions, guided)
    assert done["uploads_abandoned"] == 1 and await guided.keys() == []
    (row,) = await recordings(sessions)
    assert (row.status, row.deleted_reason) == ("deleted", "orphan_upload") and row.deleted_at is not None
    assert (await sweep(sessions, guided))["uploads_abandoned"] == 0  # once

    # The application itself is untouched, and they can record again.
    assert (await upload(client, draft["id"], "video"))["status"] == "ready"


async def test_an_application_left_unfinished_goes_with_its_recording_and_not_before(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    draft = await start(client, job_id, "video")
    video = await upload(client, draft["id"], "video")
    # The recording's own date passing removes nothing while the application is still being made.
    await age(sessions, ApplicationMedia, video["id"], expires_at=utcnow() - timedelta(days=1))
    done = await sweep(sessions, guided)
    assert (done["recordings_deleted"], done["drafts_expired"]) == (0, 0) and len(await guided.keys()) == 1

    await age(sessions, ApplicationDraft, draft["id"], expires_at=utcnow() - timedelta(minutes=1))
    done = await sweep(sessions, guided)
    assert done["drafts_expired"] == 1 and await guided.keys() == []
    (row,) = await recordings(sessions)
    assert (row.status, row.deleted_reason, row.draft_id) == ("deleted", "draft_expired", None)
    state = (await client.get(f"{API}/candidate/jobs/{job_id}/intake")).json()
    assert state["draft"] is None and state["applied"] is False and state["available"] is True
    assert (await client.get(f"{API}/candidate/intake/{draft['id']}")).status_code == 404
    # Nothing stops them starting again.
    assert (await start(client, job_id, "text"))["method"] == "text"


async def test_a_reading_left_running_by_a_process_that_stopped_is_put_to_rest(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    draft = await start(client, job_id, "text")
    await age(
        sessions, ApplicationDraft, draft["id"], processing_status="extracting",
        processing_started_at=utcnow() - timedelta(minutes=1),
    )  # fmt: skip
    assert (await sweep(sessions, guided))["stale_readings"] == 0  # may well still be running
    await age(sessions, ApplicationDraft, draft["id"], processing_started_at=utcnow() - timedelta(minutes=30))
    assert (await sweep(sessions, guided))["stale_readings"] == 1
    read = (await client.get(f"{API}/candidate/intake/{draft['id']}")).json()
    assert (read["processing"], read["processing_code"]) == ("failed", "processing_error")
    assert read["processing_message"]  # says what to do next, in words


# --- the store -------------------------------------------------------------------------------------------------


async def test_a_file_with_no_record_is_removed_but_never_most_of_the_store_at_once(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    await recorded_application(client, job_id)
    kept = await guided.keys()
    assert len(kept) == 2  # the picture and the sound

    await guided.write_part(loose_key(), 0, b"left behind by a deleted account")
    done = await sweep(sessions, guided)
    assert done["stray_objects"] == 1 and "stray_objects_left" not in done
    assert await guided.keys() == kept  # what has a record is untouched

    # A store this database knows almost nothing of is likelier the wrong database than that many deleted
    # accounts, and deleting can't be undone: nothing goes until an operator says so.
    many = retention.STRAYS_AT_ONCE + 1
    for _ in range(many):
        await guided.write_part(loose_key(), 0, b"x")
    done = await sweep(sessions, guided)
    assert (done["stray_objects"], done["stray_objects_left"]) == (0, many)
    assert len(await guided.keys()) == many + 2
    done = await sweep(sessions, guided, all_strays=True)
    assert done["stray_objects"] == many and "stray_objects_left" not in done
    assert await guided.keys() == kept


async def test_without_a_recording_store_the_sweep_still_tidies_the_records(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    grant = await share_recording(client, application_id)
    await age(sessions, MediaAccessGrant, grant["id"], expires_at=utcnow() - timedelta(minutes=1))
    done = await sweep(sessions, None)
    assert done == {"stale_readings": 0, "approvals_expired": 1, "submissions_emptied": 0, "submissions_held": 0}
    assert (await requests_of(client, application_id))[0]["status"] == "expired"
    assert len(await guided.keys()) == 2


# --- recordings ------------------------------------------------------------------------------------------------


async def test_recordings_go_on_their_date_and_are_closed_from_that_date_even_before_the_sweep(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"{API}/applications/{application_id}"
    await share_recording(client, application_id)
    assert (await client.get(f"{path}/recording", headers=ALEX)).status_code == 200

    rows = await recordings(sessions)
    assert [row.kind for row in rows] == ["video", "audio"]
    for row in rows:  # dated at submission, from the setting
        assert row.expires_at is not None
        left = row.expires_at - utcnow()
        assert timedelta(days=settings.media_retention_days - 1) < left <= timedelta(days=settings.media_retention_days)
    done = await sweep(sessions, guided)
    assert (done["recordings_deleted"], done["recordings_held"]) == (0, 0) and len(await guided.keys()) == 2

    # The date passes. Nobody has run the sweep yet, and it is closed all the same.
    for row in rows:
        await age(sessions, ApplicationMedia, row.id, expires_at=utcnow() - timedelta(minutes=1))
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "deleted"
    state = (await client.get(f"{path}/evidence", headers=ALEX)).json()["recording"]
    assert (state["exists"], state["can_play"], state["can_request"]) == (False, False, False)
    assert "retention date" in state["why"]
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert asked.status_code == 409 and code(asked) == "no_recording"
    queue = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX)).json()
    assert queue["items"][0]["has_recording"] is False

    done = await sweep(sessions, guided)
    assert (done["recordings_deleted"], done["recordings_held"]) == (2, 0) and await guided.keys() == []
    assert {(row.status, row.deleted_reason) for row in await recordings(sessions)} == {("deleted", "retention")}
    assert (await requests_of(client, application_id))[0]["status"] == "revoked"
    assert (await sweep(sessions, guided))["recordings_deleted"] == 0  # once

    # What they said stays with the application until its own, longer, period ends.
    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["recording"]["state"] == "deleted" and detail["source"]["text"] == SAID and detail["criteria"]
    async with sessions() as session:
        events = list(
            await session.scalars(select(AuditEvent).where(AuditEvent.application_id == uuid.UUID(application_id)))
        )
    deleted = next(event for event in events if event.action == "media.deleted")
    assert deleted.actor_role == "system" and deleted.actor_user_id is None
    assert deleted.details == {"deleted": 2, "held": 0, "why": "retention"}
    revoked = next(event for event in events if event.action == "media.access_revoked")
    assert revoked.actor_role == "system" and revoked.details == {"was": "approved", "why": "retention"}


async def test_a_hold_keeps_a_recording_past_its_date_and_never_opens_it(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"{API}/applications/{application_id}"
    await share_recording(client, application_id)
    async with sessions() as session:
        # Two recordings and the submission.
        assert await retention.hold(session, uuid.UUID(application_id), "Claim 2027-014") == 3
        assert await retention.hold(session, uuid.UUID(application_id), "Claim 2027-014") == 0  # already held
        assert await retention.hold(session, uuid.uuid4(), "No such application") == 0
    # A hold changes nothing about access while the recording is within its period.
    assert (await client.get(f"{path}/recording", headers=ALEX)).status_code == 200
    mine = (await client.get(f"{API}/candidate/applications/{application_id}/submission")).json()
    assert mine["recording"]["on_hold"] is True

    for row in await recordings(sessions):
        await age(sessions, ApplicationMedia, row.id, expires_at=utcnow() - timedelta(minutes=1))
    done = await sweep(sessions, guided)
    assert (done["recordings_deleted"], done["recordings_held"]) == (0, 2) and len(await guided.keys()) == 2
    # Kept, and closed: to the team that had an approval, and to a new request.
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "revoked"
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert asked.status_code == 409 and code(asked) == "no_recording"
    # The candidate's own request to delete is refused with the reason, and recorded.
    refused = await client.delete(f"{API}/candidate/applications/{application_id}/recording")
    assert refused.status_code == 409 and code(refused) == "retention_hold"
    assert len(await guided.keys()) == 2
    assert (await sweep(sessions, guided))["recordings_held"] == 2

    async with sessions() as session:
        assert await retention.hold(session, uuid.UUID(application_id), None) == 3
    done = await sweep(sessions, guided)
    assert (done["recordings_deleted"], done["recordings_held"]) == (2, 0) and await guided.keys() == []

    actions = await audit_of(sessions, application_id)
    assert [action for action in actions if action.startswith("media.")] == [
        "media.access_requested",
        "media.access_granted",
        "media.hold_set",
        "media.viewed",
        "media.access_revoked",
        "media.deletion_refused",
        "media.hold_released",
        "media.deleted",
    ]  # fmt: skip  (one deletion recorded: when it happened, not at each sweep that a hold stopped)
    async with sessions() as session:
        holds = list(await session.scalars(select(AuditEvent).where(AuditEvent.action == "media.hold_set")))
    assert all("Claim" not in str(event.details) for event in holds)  # the reason stays with the record, not the trail


# --- what was submitted ----------------------------------------------------------------------------------------


async def test_a_submission_is_emptied_when_its_period_ends_and_the_application_stays(
    client: AsyncClient, guided: LocalMediaStorage, sessions: Sessions
) -> None:
    job_id = await open_job(client)
    application_id = await typed_application(client, job_id, SAID)
    key = uuid.UUID(application_id)
    path = f"{API}/applications/{application_id}"
    before = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert before["redacted"] is False and before["source"]["text"] == SAID

    assert (await sweep(sessions, guided))["submissions_emptied"] == 0
    async with sessions() as session:
        submission = (await session.scalars(select(ApplicationSubmission))).one()
        assert submission.snapshot["source"]["text"] == SAID
    past = utcnow() - timedelta(days=settings.submission_retention_days + 1)
    await age(sessions, ApplicationSubmission, submission.id, submitted_at=past)

    # Held: kept whole.
    async with sessions() as session:
        assert await retention.hold(session, key, "Claim 2027-014") == 1
    done = await sweep(sessions, guided)
    assert (done["submissions_emptied"], done["submissions_held"]) == (0, 1)
    assert (await client.get(f"{path}/evidence", headers=ALEX)).json()["source"]["text"] == SAID
    async with sessions() as session:
        await retention.hold(session, key, None)

    done = await sweep(sessions, guided)
    assert (done["submissions_emptied"], done["submissions_held"]) == (1, 0)
    async with sessions() as session:
        submission = (await session.scalars(select(ApplicationSubmission))).one()
        assert submission.redacted_at is not None
        assert set(submission.snapshot) == {"schema", "redacted", "method", "job"} and submission.snapshot["redacted"]
        draft = (await session.scalars(select(ApplicationDraft))).one()
        assert (draft.answer_text, draft.transcript, draft.details, draft.clarifications, draft.contact) == (
            None, None, {}, [], {},
        )  # fmt: skip
        assert draft.status == "submitted" and draft.method == "text"  # that it was made, and how, stays
        rows = list(await session.scalars(select(ApplicationEvidence).where(ApplicationEvidence.application_id == key)))
        assert rows and all(row.excerpt is None and row.statement is None for row in rows)
        run = (await session.scalars(select(ScreeningRun).where(ScreeningRun.application_id == key))).one()
        quoted = [entry for item in run.results for entry in item.get("evidence", [])]
        assert all(entry.get("section") != support.GUIDED_SECTION for entry in quoted)
        everything = f"{submission.snapshot} {run.results} {[row.__dict__ for row in rows]}"
        assert "write-through" not in everything and "Northwind" not in everything and "Terraform." not in everything

    # The application is still there for both sides, saying plainly what is no longer kept.
    after = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert after["redacted"] is True and after["source"]["text"] in (None, "")
    assert "write-through" not in str(after) and "Northwind" not in str(after)
    mine = await client.get(f"{API}/candidate/applications/{application_id}/submission")
    assert mine.status_code == 200 and mine.json()["redacted"] is True and "write-through" not in mine.text
    queue = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX)).json()
    assert [item["application_id"] for item in queue["items"]] == [application_id]
    assert "write-through" not in str(queue)
    assert (await sweep(sessions, guided))["submissions_emptied"] == 0  # once
    actions = await audit_of(sessions, application_id)
    assert actions[-1] == "application.submission_redacted"
    async with sessions() as session:
        event = (
            await session.scalars(select(AuditEvent).where(AuditEvent.action == "application.submission_redacted"))
        ).one()
    assert event.actor_role == "system" and event.details == {"why": "retention", "version": 1}


# --- the operator's command ------------------------------------------------------------------------------------


async def test_the_command_reports_counts_and_never_a_name_a_word_or_a_key(
    client: AsyncClient,
    guided: LocalMediaStorage,
    sessions: Sessions,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(cli, "get_sessionmaker", lambda: sessions)
    monkeypatch.setattr(cli, "get_media_storage", lambda: guided)
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    await share_recording(client, application_id)
    keys = await guided.keys()
    capsys.readouterr()

    await cli._status()
    printed = capsys.readouterr().out
    assert "guided applications: on" in printed and "recording store: local" in printed
    assert "recordings: ready 2" in printed and "access requests: approved 1" in printed
    assert f"recordings {settings.media_retention_days} days" in printed

    await cli._hold(uuid.UUID(application_id), "Claim 2027-014")
    assert capsys.readouterr().out.strip() == "Held: 3 records."
    await cli._status()
    assert "recordings on hold: 2" in capsys.readouterr().out
    await cli._hold(uuid.UUID(application_id), None)
    assert capsys.readouterr().out.strip() == "Released: 3 records."

    for row in await recordings(sessions):
        await age(sessions, ApplicationMedia, row.id, expires_at=utcnow() - timedelta(minutes=1))
    await cli._sweep()
    swept = capsys.readouterr().out
    assert "recordings deleted: 2" in swept and "stray objects: 0" in swept and await guided.keys() == []

    for _ in range(retention.STRAYS_AT_ONCE + 1):
        await guided.write_part(loose_key(), 0, b"x")
    await cli._sweep()
    warned = capsys.readouterr().out
    assert f"stray objects left: {retention.STRAYS_AT_ONCE + 1}" in warned and "--all-strays" in warned
    await cli._sweep(all_strays=True)
    assert f"stray objects: {retention.STRAYS_AT_ONCE + 1}" in capsys.readouterr().out and await guided.keys() == []

    everything = printed + swept + warned
    assert "Sophia" not in everything and "Northwind" not in everything and application_id not in everything
    assert not any(key in everything or key.split("/")[0] in everything for key in keys)
