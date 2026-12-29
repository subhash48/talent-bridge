"""Evidence-first review and the way to an applicant's recording (api/evidence.py), through the API.

A recording opens only when a person has shortlisted the applicant, a recruiter has asked, the candidate has agreed
and nothing has closed it since. These tests walk that gate one condition at a time, from both sides and from
another employer's workspace, and check the audit trail it leaves. The recordings are synthetic.
"""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.integrations.media_storage import LocalMediaStorage
from app.models import ApplicationEvidence, ApplicationMedia, AuditEvent, MediaAccessGrant
from app.models.base import utcnow
from app.services.intake import drafts
from tests.conftest import API, SOPHIA_AUTH, bearer, link
from tests.intake_support import (
    ALEX,
    SAID,
    audit_of,
    code,
    criteria_ids,
    open_job,
    read,
    reason,
    recorded_application,
    requests_of,
    save,
    start,
    submit,
    typed_application,
    upload,
)
from tests.media_support import webm

# --- the gate --------------------------------------------------------------------------------------------------


async def test_a_recording_opens_only_after_a_shortlist_a_request_and_the_candidates_consent(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    data = webm(20_000, stated=True, filler=400)
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id, data=data)
    path = f"{API}/applications/{application_id}"

    # Nothing but evidence at first: no recording, and no way to ask for one.
    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["recording"] == {
        "exists": True, "kind": "video", "duration_ms": 20_000, "state": "not_shortlisted",
        "why": "Recordings stay private. Shortlist this applicant to be able to ask for theirs.",
        "can_request": False, "can_play": False, "requested_at": None, "expires_at": None,
    }  # fmt: skip
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "not_shortlisted"
    early = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert early.status_code == 409 and code(early) == "not_shortlisted"

    # A person shortlists. That alone opens nothing.
    listed = (await client.post(f"{path}/shortlist", headers=ALEX)).json()
    assert listed["shortlisted"] is True and listed["shortlisted_by"] == "Alex Chen"
    assert listed["recording"]["state"] == "can_request" and listed["recording"]["can_request"] is True
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "not_approved"
    assert await requests_of(client, application_id) == []  # shortlisting tells the candidate nothing

    # The recruiter asks. The candidate sees who is asking and why, and it still isn't open.
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={"reason": "To hear the caching example"})
    assert asked.json()["recording"]["state"] == "requested" and asked.json()["recording"]["can_play"] is False
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "not_approved"
    again = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert again.status_code == 200  # asking twice asks once
    (request,) = await requests_of(client, application_id)
    assert (request["status"], request["requested_by"], request["reason"]) == (
        "requested", "Alex Chen", "To hear the caching example",
    )  # fmt: skip
    notices = (await client.get(f"{API}/candidate/notices")).json()
    notice = next(item for item in notices if item["id"] == f"recording_request:{request['id']}")
    assert notice["kind"] == "question" and notice["application_id"] == application_id
    assert "asked to see your recording" in notice["title"]

    # Agreeing to be recorded was not agreeing to share: that is asked now, on its own.
    decide = f"{API}/candidate/recording-requests/{request['id']}/decision"
    unconsented = await client.post(decide, json={"approve": True})
    assert unconsented.status_code == 422 and code(unconsented) == "sharing_consent_required"
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "not_approved"
    approved = (await client.post(decide, json={"approve": True, "sharing_consent": True})).json()
    grant = approved["access"][0]
    assert grant["status"] == "approved" and grant["expires_at"] is not None
    assert (await client.post(decide, json={"approve": False})).json()["access"][0]["status"] == "approved"
    assert not any(
        item["id"].startswith("recording_request") for item in (await client.get(f"{API}/candidate/notices")).json()
    )

    # Now, and only now, it plays: whole or by range, never cached, with no address to it anywhere.
    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["recording"]["state"] == "approved" and detail["recording"]["can_play"] is True
    played = await client.get(f"{path}/recording", headers=ALEX)
    assert played.status_code == 200 and played.content == data
    assert played.headers["cache-control"] == "no-store, private" and played.headers["content-type"] == "video/webm"
    middle = await client.get(f"{path}/recording", headers={**ALEX, "Range": "bytes=10-19"})
    assert middle.status_code == 206 and middle.content == data[10:20]
    async with sessions() as session:
        key = (
            await session.scalars(select(ApplicationMedia.storage_key).where(ApplicationMedia.kind == "video"))
        ).one()
    assert key not in str(detail) and "http" not in str(detail["recording"])

    # The candidate takes it back. From the next request on it is closed, and asking again is a new request.
    revoked = await client.post(f"{API}/candidate/recording-requests/{request['id']}/revoke")
    assert revoked.json()["access"][0]["status"] == "revoked"
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "revoked"
    assert reason(await client.get(f"{path}/recording", headers={**ALEX, "Range": "bytes=10-19"})) == "revoked"
    state = (await client.get(f"{path}/evidence", headers=ALEX)).json()["recording"]
    assert (state["state"], state["can_play"], state["can_request"]) == ("revoked", False, True)

    assert await audit_of(sessions, application_id) == [
        "application.submitted",
        "screening.run",
        "application.shortlisted",
        "media.access_requested",
        "media.access_granted",
        "media.viewed",
        "media.access_revoked",
    ]  # fmt: skip  (one view: opened from its beginning once; the range from the middle isn't another)
    async with sessions() as session:
        events = list(
            await session.scalars(select(AuditEvent).where(AuditEvent.application_id == uuid.UUID(application_id)))
        )
    viewed = next(event for event in events if event.action == "media.viewed")
    assert viewed.actor_role in ("recruiter", "admin") and viewed.details == {"kind": "video"}
    granted = next(event for event in events if event.action == "media.access_granted")
    assert granted.actor_role == "candidate" and granted.details == {
        "consent_version": drafts.SHARING_CONSENT_VERSION, "days": settings.media_grant_days,
    }  # fmt: skip
    assert all("Northwind" not in str(event.details) and "cache" not in str(event.details) for event in events)


async def test_an_approval_ends_on_its_date_when_declined_and_with_the_shortlist(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"{API}/applications/{application_id}"
    await client.post(f"{path}/shortlist", headers=ALEX)

    async def ask_and_answer(approve: bool) -> dict[str, Any]:
        asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
        assert asked.status_code == 200, asked.text
        request = (await requests_of(client, application_id))[0]
        answered = await client.post(
            f"{API}/candidate/recording-requests/{request['id']}/decision",
            json={"approve": approve, "sharing_consent": approve},
        )
        return answered.json()["access"][0]

    declined = await ask_and_answer(False)
    assert declined["status"] == "declined"
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "declined"

    granted = await ask_and_answer(True)
    assert (await client.get(f"{path}/recording", headers=ALEX)).status_code == 200
    async with sessions() as session:  # the approval's date passes
        grant = await session.get(MediaAccessGrant, uuid.UUID(granted["id"]))
        assert grant is not None and grant.expires_at is not None
        assert grant.expires_at - utcnow() > timedelta(days=settings.media_grant_days - 1)
        grant.expires_at = utcnow() - timedelta(minutes=1)
        await session.commit()
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "expired"
    assert (await requests_of(client, application_id))[0]["status"] == "expired"

    # Off the shortlist closes whatever was open; and nobody is asked more than three times.
    assert (await ask_and_answer(True))["status"] == "approved"
    off = (await client.delete(f"{path}/shortlist", headers=ALEX)).json()
    assert off["shortlisted"] is False and off["recording"]["state"] == "not_shortlisted"
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "not_shortlisted"
    assert (await requests_of(client, application_id))[0]["status"] == "revoked"
    await client.post(f"{path}/shortlist", headers=ALEX)
    assert (
        reason(await client.get(f"{path}/recording", headers=ALEX)) == "revoked"
    )  # shortlisting again reopens nothing
    fourth = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert fourth.status_code == 409 and code(fourth) == "too_many_requests"
    assert "media.access_expired" in await audit_of(sessions, application_id)


async def test_the_candidate_deletes_their_recording_and_the_evidence_stays(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"{API}/applications/{application_id}"
    await client.post(f"{path}/shortlist", headers=ALEX)
    await client.post(f"{path}/recording/request", headers=ALEX, json={})
    request = (await requests_of(client, application_id))[0]
    await client.post(
        f"{API}/candidate/recording-requests/{request['id']}/decision", json={"approve": True, "sharing_consent": True}
    )
    assert (await client.get(f"{path}/recording", headers=ALEX)).status_code == 200

    deleted = await client.delete(f"{API}/candidate/applications/{application_id}/recording")
    assert deleted.status_code == 200 and deleted.json()["recording"]["exists"] is False
    assert deleted.json()["access"][0]["status"] == "revoked" and await guided.keys() == []
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "revoked"
    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["recording"]["state"] == "deleted" and detail["recording"]["exists"] is False
    assert detail["source"]["text"] == SAID and detail["criteria"]  # what they said is still there to review
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert asked.status_code == 409 and code(asked) == "no_recording"
    assert (await client.delete(f"{API}/candidate/applications/{application_id}/recording")).status_code == 200


async def test_blind_review_withholds_identity_from_evidence_and_keeps_recordings_closed(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await open_job(client)
    draft = await start(client, job_id, "video")
    await upload(client, draft["id"], "video")
    await upload(client, draft["id"], "audio")
    said = f"My name is Sophia Martinez and my email is sophia.martinez@example.com. {SAID}"
    await save(client, await read(client, draft["id"]), answer_text=said)
    application_id = (await submit(client, draft["id"]))["application_id"]
    path = f"{API}/applications/{application_id}"
    await client.post(f"{path}/shortlist", headers=ALEX)
    blind = await client.patch(f"{API}/jobs/{job_id}/screening/blind", headers=ALEX, json={"blind_review": True})
    assert blind.status_code == 200

    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["blind_review"] is True and detail["name"].startswith("Applicant ")
    text = str(detail)
    assert "Sophia" not in text and "Martinez" not in text and "sophia.martinez" not in text
    assert "write-through cache" in detail["source"]["text"]  # the work is all still there
    assert detail["source"]["segments"] == []
    # Seeing or hearing the applicant is exactly what blind review withholds.
    assert detail["recording"]["state"] == "blind" and detail["recording"]["can_request"] is False
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert asked.status_code == 409 and code(asked) == "blind_review_on"
    assert reason(await client.get(f"{path}/recording", headers=ALEX)) == "blind_review"
    compared = (
        await client.get(f"{API}/jobs/{job_id}/evidence/compare", headers=ALEX, params={"application": application_id})
    ).json()
    assert compared["applicants"][0]["name"].startswith("Applicant ") and "Sophia" not in str(compared)


# --- another employer ------------------------------------------------------------------------------------------


async def test_another_workspace_can_neither_see_the_evidence_nor_reach_the_recording(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"/applications/{application_id}"
    await client.post(f"{API}{path}/shortlist", headers=ALEX)
    await client.post(f"{API}{path}/recording/request", headers=ALEX, json={})
    request = (await requests_of(client, application_id))[0]
    await client.post(
        f"{API}/candidate/recording-requests/{request['id']}/decision", json={"approve": True, "sharing_consent": True}
    )
    criterion = next(iter((await criteria_ids(client, job_id)).values()))

    sam = await link(sessions, "sam@samscafe.example")  # a recruiter at another company
    for method, route, body in (
        ("GET", f"{path}/evidence", None),
        ("GET", f"{path}/recording", None),
        ("POST", f"{path}/shortlist", None),
        ("DELETE", f"{path}/shortlist", None),
        ("POST", f"{path}/recording/request", {}),
        ("DELETE", f"{path}/recording/request", None),
        ("POST", f"{path}/evidence/{criterion}/verifications", {"method": "reference", "note": "Spoke to a referee."}),
        ("GET", f"/jobs/{job_id}/evidence/compare?application={application_id}", None),
        ("GET", f"/jobs/{job_id}/guided-applications", None),
        ("PUT", f"/jobs/{job_id}/guided-applications", {"enabled": False}),
    ):
        response = await anonymous.request(method, f"{API}{route}", headers=sam, json=body)
        assert response.status_code == 404, (method, route, response.status_code)
        assert (await anonymous.request(method, f"{API}{route}", json=body)).status_code == 401, (method, route)
    # The candidate's own sign-in doesn't open the recruiter's route to their recording either.
    sophia = bearer(SOPHIA_AUTH)
    assert (await anonymous.get(f"{API}{path}/recording", headers=sophia)).status_code == 403
    # Nothing changed for the workspace it belongs to.
    assert (await client.get(f"{API}{path}/recording", headers=ALEX)).status_code == 200
    # Another employer's recruiter can't answer or revoke the candidate's request either: those are the candidate's.
    for action in ("decision", "revoke"):
        intruder = await anonymous.post(
            f"{API}/candidate/recording-requests/{request['id']}/{action}", headers=sam, json={"approve": True}
        )
        assert intruder.status_code == 403
    james = await link(sessions, "james.park@example.com")  # another candidate
    other = await anonymous.post(f"{API}/candidate/recording-requests/{request['id']}/revoke", headers=james)
    assert other.status_code == 404 and code(other) == "request_not_found"
    assert (await client.get(f"{API}{path}/recording", headers=ALEX)).status_code == 200


async def test_with_the_feature_off_no_recording_can_be_asked_for_or_opened(
    client: AsyncClient, guided: LocalMediaStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    job_id = await open_job(client)
    application_id = await recorded_application(client, job_id)
    path = f"{API}/applications/{application_id}"
    await client.post(f"{path}/shortlist", headers=ALEX)
    monkeypatch.setattr(settings, "video_applications_enabled", False)  # the rollback switch
    asked = await client.post(f"{path}/recording/request", headers=ALEX, json={})
    assert asked.status_code == 404 and code(asked) == "recording_not_available"
    opened = await client.get(f"{path}/recording", headers=ALEX)
    assert opened.status_code == 404
    detail = (await client.get(f"{path}/evidence", headers=ALEX)).json()
    assert detail["recording"]["exists"] is False and detail["guided_offered"] is False
    assert detail["source"]["text"] == SAID  # applications already made stay reviewable
    # The candidate can still see, withdraw and delete what is theirs.
    mine = await client.get(f"{API}/candidate/applications/{application_id}/submission")
    assert mine.status_code == 200 and mine.json()["recording"]["exists"] is True
    assert (await client.delete(f"{API}/candidate/applications/{application_id}/recording")).status_code == 200


# --- support levels --------------------------------------------------------------------------------------------


async def test_a_caching_example_supports_caching_and_never_stands_in_for_redis(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    application_id = await typed_application(client, job_id, SAID)
    detail = (await client.get(f"{API}/applications/{application_id}/evidence", headers=ALEX)).json()
    criteria = {item["label"]: item for item in detail["criteria"]}

    caching = criteria["Caching"]
    assert caching["support_level"] == "described_with_example"
    row = caching["rows"][0]
    assert row["excerpt"].startswith("I added a write-through cache") and row["source_type"] == "typed_answer"
    assert SAID[row["span_start"] : row["span_end"]] == row["excerpt"]  # the citation is the passage itself
    # Nobody read the details out of this answer, so the passage is taken as it stands: "I added" is their own work.
    assert row["ownership"] == "individual" and row["individual_action"] is None
    # The example never names Redis, so it says nothing about Redis: unknown, not "no".
    assert criteria["Redis"]["support_level"] == "no_information" and criteria["Redis"]["rows"] == []
    # Saying you know a thing names it; it isn't an example of using it.
    assert criteria["Terraform"]["support_level"] == "mentioned_only"
    assert criteria["Terraform"]["rows"][0]["excerpt"] == "I also know Terraform."
    assert criteria["Python"]["support_level"] == "no_information"

    # Every stored row is cited, and a row for "nothing found" carries nothing at all.
    async with sessions() as session:
        rows = list(
            await session.scalars(
                select(ApplicationEvidence).where(ApplicationEvidence.application_id == uuid.UUID(application_id))
            )
        )
    assert {row.support_level for row in rows} == {"no_information", "mentioned_only", "described_with_example"}
    for row in rows:
        if row.support_level == "no_information":
            assert (row.statement, row.excerpt, row.source_type, row.match) == (None, None, None, "none")
        else:
            assert row.excerpt and row.source_type and row.excerpt in SAID
    assert "independently_verified" not in {row.support_level for row in rows}

    # One reading, whoever looks at it: the screening record's status for each criterion follows that support...
    screening = (await client.get(f"{API}/applications/{application_id}/screening", headers=ALEX)).json()
    results = {item["label"]: item for item in screening["results"]}
    assert {label: item["status"] for label, item in results.items()} == {
        "Python": "not_evidenced",
        "Redis": "not_evidenced",
        "Caching": "evidenced",
        "3+ years of PostgreSQL": "not_evidenced",
        "Terraform": "partially_evidenced",
    }
    # No résumé came with this application, so the record doesn't say it looked in one.
    assert results["Python"]["explanation"].startswith("Not found in their application. ")
    cited = results["Caching"]["evidence"][0]
    assert cited["quote"].startswith("I added a write-through cache")
    assert (cited["context_label"], cited["entry"]) == ("From their application", "Their written answer")
    # ...and so does what the candidate is shown about their own application.
    mine = (await client.get(f"{API}/candidate/applications/{application_id}/screening")).json()
    shown = {item["label"]: item["shown"] for item in mine["criteria"]}
    assert shown == {
        "Python": False,
        "Redis": False,
        "Caching": True,
        "3+ years of PostgreSQL": False,
        "Terraform": True,
    }
    found = next(item for item in mine["criteria"] if item["label"] == "Caching")["found"]
    assert found and found[0].startswith("I added a write-through cache")


async def test_only_a_reviewers_record_makes_a_criterion_verified_and_revoking_it_takes_that_back(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    application_id = await typed_application(client, job_id, SAID)
    ids = await criteria_ids(client, job_id)
    path = f"{API}/applications/{application_id}/evidence"

    unknown = await client.post(
        f"{path}/nope/verifications", headers=ALEX, json={"method": "reference", "note": "x" * 12}
    )
    assert unknown.status_code == 400 and code(unknown) == "unknown_criterion"
    for body in ({"method": "reference", "note": "ok"}, {"method": "gut_feeling", "note": "It seemed right to me."}):
        assert (await client.post(f"{path}/{ids['Caching']}/verifications", headers=ALEX, json=body)).status_code == 422
    # A candidate can't verify themselves.
    own = await client.post(
        f"{path}/{ids['Caching']}/verifications", json={"method": "reference", "note": "I promise it is true."}
    )
    assert own.status_code == 201  # (the test client signs recruiter routes in as Alex: see below for a candidate)
    sophia = bearer(SOPHIA_AUTH)
    candidate = await client.post(
        f"{path}/{ids['Redis']}/verifications",
        headers=sophia,
        json={"method": "reference", "note": "I promise it is true."},
    )
    assert candidate.status_code == 403

    detail = (await client.get(path, headers=ALEX)).json()
    caching = next(item for item in detail["criteria"] if item["label"] == "Caching")
    assert (
        caching["support_level"] == "independently_verified" and caching["material_level"] == "described_with_example"
    )
    record = caching["verifications"][0]
    assert (record["method"], record["verified_by"], record["revoked_at"]) == ("reference", "Alex Chen", None)
    redis = next(item for item in detail["criteria"] if item["label"] == "Redis")
    assert redis["support_level"] == "no_information" and redis["verifications"] == []

    revoked = await client.delete(f"{path}/verifications/{record['id']}", headers=ALEX)
    caching = next(item for item in revoked.json()["criteria"] if item["label"] == "Caching")
    assert caching["support_level"] == "described_with_example"
    assert caching["verifications"][0]["revoked_at"] is not None  # the record stays, as revoked
    missing = await client.delete(f"{path}/verifications/{uuid.uuid4()}", headers=ALEX)
    assert missing.status_code == 404
    actions = await audit_of(sessions, application_id)
    assert actions[-2:] == ["evidence.verified", "evidence.verification_revoked"]


async def test_applicants_are_compared_criterion_by_criterion_and_the_queue_filters_on_support(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await open_job(client)
    sophia = await typed_application(client, job_id, SAID)
    james_headers = await link(sessions, "james.park@example.com")
    james = await typed_application(
        client, job_id, "I am an expert in Redis, Python and Terraform. I have 9 years of experience.", james_headers
    )
    ids = await criteria_ids(client, job_id)

    compared = await client.get(
        f"{API}/jobs/{job_id}/evidence/compare", headers=ALEX, params={"application": [james, sophia]}
    )
    assert compared.status_code == 200
    body = compared.json()
    assert [item["application_id"] for item in body["applicants"]] == [james, sophia]  # the order asked for
    assert [item["label"] for item in body["criteria"]] == list(ids)
    cells = {item["application_id"]: item["cells"] for item in body["applicants"]}
    assert cells[sophia][ids["Caching"]]["support_level"] == "described_with_example"
    assert cells[james][ids["Caching"]]["support_level"] == "no_information"
    # Claiming expertise names the skill. It is a mention, however confident.
    assert cells[james][ids["Redis"]]["support_level"] == "mentioned_only"
    # A bare mention describes no work, so nothing is said about whose work it was.
    assert cells[james][ids["Redis"]]["ownership"] is None
    assert cells[sophia][ids["Caching"]]["ownership"] == "individual"
    assert "score" not in str(body) and "rank" not in str(body)

    none = await client.get(f"{API}/jobs/{job_id}/evidence/compare", headers=ALEX)
    assert none.status_code == 400 and code(none) == "no_applicants"
    other_job = await open_job(client, title="Data Engineer")
    elsewhere = await typed_application(client, other_job, SAID)
    mixed = await client.get(
        f"{API}/jobs/{job_id}/evidence/compare", headers=ALEX, params={"application": [sophia, elsewhere]}
    )
    assert mixed.status_code == 400 and code(mixed) == "different_job"
    many = await client.get(
        f"{API}/jobs/{job_id}/evidence/compare", headers=ALEX, params={"application": [str(uuid.uuid4())] * 5}
    )
    assert many.status_code == 422

    # The queue carries the same reading, and its filters only narrow the list.
    queue = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX)).json()
    by_id = {item["application_id"]: item for item in queue["items"]}
    assert by_id[sophia]["method"] == "text" and by_id[sophia]["shortlisted"] is False
    assert by_id[sophia]["support"][ids["Caching"]] == "described_with_example"
    assert by_id[james]["support"][ids["Redis"]] == "mentioned_only" and queue["guided_offered"] is True
    described = (
        await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX, params={"described": ids["Caching"]})
    ).json()
    assert [item["application_id"] for item in described["items"]] == [sophia]
    assert "Described an example of Caching (or more)." in described["explanation"]
    await client.post(f"{API}/applications/{james}/shortlist", headers=ALEX)
    shortlist = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX, params={"shortlisted": True})).json()
    assert [item["application_id"] for item in shortlist["items"]] == [james]
    assert shortlist["items"][0]["shortlisted"] is True and "On the shortlist." in shortlist["explanation"]
    # Shortlisting moved nobody and decided nothing.
    assert shortlist["items"][0]["stage"] == by_id[james]["stage"] and shortlist["items"][0]["decision"] is None
    # An application made with a résumé sits in the same list, read the same way.
    assert set(by_id[sophia]["support"]) == set(ids.values())
