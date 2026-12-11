"""The candidate's own career workspace: résumé library, saved and viewed jobs, alerts, tracker, privacy."""

import base64

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.conftest import ALEX_AUTH, API, bearer, link
from tests.test_careers import PRODUCT_DESIGNER, docx

ROSA = "rosa.navarro@example.com"
RESUME = "Sophia Martinez\nProduct designer\nDesign systems in Figma at Acme, 2019 - 2024"


def upload(text: str = RESUME, name: str = "sophia.docx") -> dict[str, str]:
    return {"file_name": name, "content_type": "", "data": base64.b64encode(docx(text)).decode()}


async def test_a_library_resume_is_private_to_the_candidate(client: AsyncClient) -> None:
    added = await client.post(f"{API}/candidate/resumes", json={"label": "Design", "resume": upload()})
    assert added.status_code == 201, added.text
    resume = added.json()
    assert resume["purpose"] == "library" and resume["readable"] and resume["label"] == "Design"

    mine = (await client.get(f"{API}/candidate/resumes")).json()
    assert mine[0]["id"] == resume["id"]
    file = await client.get(f"{API}/candidate/resumes/{resume['id']}/file")
    assert file.status_code == 200 and file.headers["cache-control"] == "private, no-store"

    # Sophia applied to Encord, but Encord's recruiter can't open (or even find) her library résumé.
    assert (await client.get(f"{API}/resumes/{resume['id']}", headers=bearer(ALEX_AUTH))).status_code == 404
    pipeline = (await client.get(f"{API}/candidates", params={"limit": 200}, headers=bearer(ALEX_AUTH))).json()
    assert resume["id"] not in str(pipeline)

    renamed = await client.patch(f"{API}/candidate/resumes/{resume['id']}", json={"label": "Design 2026"})
    assert renamed.json()["label"] == "Design 2026"
    assert (await client.delete(f"{API}/candidate/resumes/{resume['id']}")).status_code == 204
    assert all(item["id"] != resume["id"] for item in (await client.get(f"{API}/candidate/resumes")).json())


async def test_library_uploads_are_checked_and_limited(client: AsyncClient, monkeypatch) -> None:
    bad = {"file_name": "cv.exe", "content_type": "", "data": base64.b64encode(b"MZ\x90\x00").decode()}
    assert (await client.post(f"{API}/candidate/resumes", json={"resume": bad})).status_code == 422
    from app.services import career

    monkeypatch.setattr(career, "MAX_LIBRARY", 1)
    assert (await client.post(f"{API}/candidate/resumes", json={"resume": upload()})).status_code == 201
    full = await client.post(f"{API}/candidate/resumes", json={"resume": upload()})
    assert full.status_code == 409 and full.json()["error"]["code"] == "library_full"


async def test_another_candidate_never_reaches_my_resumes_or_records(
    client: AsyncClient, anonymous: AsyncClient, sessions: async_sessionmaker[AsyncSession]
) -> None:
    rosa = await link(sessions, ROSA)
    resume = (await client.post(f"{API}/candidate/resumes", json={"resume": upload()})).json()
    tracked = (await client.post(f"{API}/candidate/tracker", json={"company": "Acme", "title": "Designer"})).json()
    for method, path in (
        ("GET", f"/candidate/resumes/{resume['id']}/file"),
        ("DELETE", f"/candidate/resumes/{resume['id']}"),
        ("PATCH", f"/candidate/tracker/{tracked['id']}"),
        ("DELETE", f"/candidate/tracker/{tracked['id']}"),
    ):
        response = await anonymous.request(method, f"{API}{path}", headers=rosa, json={} if method == "PATCH" else None)
        assert response.status_code == 404, (method, path, response.text)
    assert (await anonymous.get(f"{API}/candidate/tracker", headers=rosa)).json()["recorded"] == []
    # Recruiters can't use the candidate routes at all.
    assert (await anonymous.get(f"{API}/candidate/resumes", headers=bearer(ALEX_AUTH))).status_code == 403


async def test_saving_and_viewing_jobs_on_the_board(client: AsyncClient) -> None:
    ref = {"job_id": PRODUCT_DESIGNER, "origin": "hirvello"}
    first = await client.put(f"{API}/candidate/saved-jobs", json=ref)
    again = await client.put(f"{API}/candidate/saved-jobs", json=ref)
    assert first.status_code == again.status_code == 200 and first.json()["saved_at"] == again.json()["saved_at"]
    [saved] = (await client.get(f"{API}/candidate/saved-jobs")).json()
    assert saved["job"]["title"] == "Product Designer"

    assert (await client.post(f"{API}/candidate/job-views", json=ref)).status_code == 204
    assert [job["id"] for job in (await client.get(f"{API}/candidate/job-views")).json()] == [PRODUCT_DESIGNER]

    # A job not on the board can't be saved, and a closed saved job stays saved as no longer listed.
    unknown = {"job_id": "00000000-0000-0000-0000-000000000001", "origin": "career_site"}
    assert (await client.put(f"{API}/candidate/saved-jobs", json=unknown)).status_code == 404
    closed = await client.patch(f"{API}/jobs/{PRODUCT_DESIGNER}", json={"status": "closed"}, headers=bearer(ALEX_AUTH))
    assert closed.status_code == 200, closed.text
    [still] = (await client.get(f"{API}/candidate/saved-jobs")).json()
    assert still["job"] is None
    assert (await client.delete(f"{API}/candidate/saved-jobs/hirvello/{PRODUCT_DESIGNER}")).status_code == 204
    assert (await client.get(f"{API}/candidate/saved-jobs")).json() == []


async def test_alerts_show_new_matching_jobs_until_seen(client: AsyncClient) -> None:
    empty = await client.post(f"{API}/candidate/alerts", json={"name": "Everything", "query": {}})
    assert empty.status_code == 422
    alert = (
        await client.post(f"{API}/candidate/alerts", json={"name": "Designers", "query": {"q": "zebra designer"}})
    ).json()
    assert alert["new_matches"] == 0

    posted = await client.post(
        f"{API}/jobs",
        headers=bearer(ALEX_AUTH),
        json={"title": "Zebra Designer", "status": "open", "location": "Remote", "description": "Design zebras."},
    )
    assert posted.status_code == 201, posted.text
    [item] = (await client.get(f"{API}/candidate/alerts")).json()
    assert item["new_matches"] == 1 and item["latest"][0]["title"] == "Zebra Designer"
    [notice] = (await client.get(f"{API}/candidate/notices")).json()
    assert notice["title"] == "1 new job for “Designers”" and not notice["attention"]

    seen = (await client.post(f"{API}/candidate/alerts/{alert['id']}/seen")).json()
    assert seen["new_matches"] == 0
    assert (await client.get(f"{API}/candidate/notices")).json() == []
    paused = (await client.patch(f"{API}/candidate/alerts/{alert['id']}", json={"active": False})).json()
    assert paused["active"] is False
    assert (await client.delete(f"{API}/candidate/alerts/{alert['id']}")).status_code == 204


async def test_the_tracker_keeps_my_notes_apart_from_employer_statuses(client: AsyncClient) -> None:
    http = await client.post(
        f"{API}/candidate/tracker", json={"company": "Acme", "title": "Designer", "url": "http://acme.example/job"}
    )
    assert http.status_code == 422
    created = await client.post(
        f"{API}/candidate/tracker",
        json={
            "company": "Acme",
            "title": "Senior Designer",
            "url": "https://acme.example/careers/1",
            "status": "interviewing",
            "follow_up_on": "2020-01-01",
            "next_action": "Send portfolio",
            "next_action_on": "2020-01-02",
        },
    )
    assert created.status_code == 201, created.text
    tracker = (await client.get(f"{API}/candidate/tracker")).json()
    [recorded] = tracker["recorded"]
    assert recorded["status"] == "interviewing" and recorded["status_source"] == "you"
    assert tracker["hirvello"] and all(item["status_source"] == "employer" for item in tracker["hirvello"])
    assert "Follow up with Acme about Senior Designer" in tracker["reminders"]
    assert "Send portfolio (Acme)" in tracker["reminders"]

    updated = await client.patch(f"{API}/candidate/tracker/{recorded['id']}", json={"status": "offer", "company": None})
    assert updated.json()["status"] == "offer" and updated.json()["company"] == "Acme"


async def test_deleting_career_data_keeps_applications(client: AsyncClient) -> None:
    applications = (await client.get(f"{API}/candidate/applications")).json()
    await client.post(f"{API}/candidate/resumes", json={"resume": upload()})
    await client.put(f"{API}/candidate/saved-jobs", json={"job_id": PRODUCT_DESIGNER})
    await client.post(f"{API}/candidate/tracker", json={"company": "Acme", "title": "Designer"})
    deleted = (await client.delete(f"{API}/candidate/career-data")).json()
    assert deleted["library_resumes"] == 1 and deleted["saved_jobs"] == 1 and deleted["tracked_applications"] == 1
    assert (await client.get(f"{API}/candidate/applications")).json() == applications
    assert all(item["purpose"] == "application" for item in (await client.get(f"{API}/candidate/resumes")).json())
