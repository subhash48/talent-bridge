"""Evidence-first screening (api/screening.py, api/candidate_screening.py), rule by rule, through the API."""

import base64
import json
from typing import Any

import pytest
from httpx import AsyncClient

from app.main import app
from app.services.ai.client import get_ai_provider
from tests.ai_support import ScriptedProvider
from tests.conftest import ALEX_AUTH, API, bearer, link
from tests.test_careers import docx

ALEX = bearer(ALEX_AUTH)
RESUME = """Sophia Martinez
sophia.martinez@example.com | +1 415 555 0199 | 12 Elm Street, Springfield

Summary
Backend engineer.

Experience
Backend Engineer, Acme Corp
Jan 2021 - Present
- Built REST APIs in Python with FastAPI
- Maintained PostgreSQL in production

Developer, Beta Inc
Jan 2018 - Jun 2021
- Built services in Flask
- Designed a sharded key-value store used by three teams

Skills
Python, Terraform
"""
DESCRIPTION = """Payments platform.

Requirements: Python, Django, Kubernetes, 3+ years of PostgreSQL, Experience with distributed systems

Nice to have: Terraform
"""


@pytest.fixture
async def applied(client: AsyncClient) -> dict[str, Any]:
    job = await client.post(
        f"{API}/jobs",
        headers=ALEX,
        json={"title": "Platform Engineer", "status": "open", "location": "Remote", "description": DESCRIPTION},
    )
    assert job.status_code == 201, job.text
    job_id = job.json()["id"]
    body = {
        "phone": "+1 415 555 0199",
        "resume": {"file_name": "sophia.docx", "content_type": "", "data": base64.b64encode(docx(RESUME)).decode()},
        "availability": [],
        "experience_note": "I like building reliable payment systems.",
    }
    applied = await client.post(f"{API}/candidate/jobs/{job_id}/apply", json=body)
    assert applied.status_code == 200, applied.text
    return {"job_id": job_id, "application_id": applied.json()["application_id"]}


async def approve(
    client: AsyncClient, job_id: str, reason: str = "From the posting", **settings: Any
) -> dict[str, Any]:
    state = (await client.get(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX)).json()
    body = {"criteria": state["draft"], "settings": settings, "reason": reason}
    response = await client.post(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def by_label(results: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {item["label"]: item for item in results}


async def test_criteria_must_be_approved_versioned_and_job_related(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id = applied["job_id"]
    state = (await client.get(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX)).json()
    assert state["current"] is None and [item["label"] for item in state["draft"]][:2] == ["Python", "Django"]
    early = await client.post(f"{API}/jobs/{job_id}/screening/run", headers=ALEX)
    assert early.status_code == 409 and early.json()["error"]["code"] == "criteria_not_approved"

    bad = {"criteria": [{"label": "Native English speaker"}], "reason": "x"}
    refused = await client.post(f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX, json=bad)
    assert refused.status_code == 422 and refused.json()["error"]["code"] == "criterion_not_job_related"
    missing_reason = await client.post(
        f"{API}/jobs/{job_id}/screening/criteria", headers=ALEX, json={"criteria": state["draft"]}
    )
    assert missing_reason.status_code == 422

    first = await approve(client, job_id)
    second = await approve(client, job_id, reason="Added a note")
    assert (first["current"]["version"], second["current"]["version"]) == (1, 2)
    assert second["history"][0]["version"] == 1 and second["current"]["reason"] == "Added a note"
    assert second["current"]["created_by"] == "Alex Chen"


async def test_screening_shows_evidence_per_criterion_and_never_moves_anyone(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    await approve(client, job_id)
    assert (await client.post(f"{API}/jobs/{job_id}/screening/run", headers=ALEX)).json()["screened"] >= 1
    detail = (await client.get(f"{API}/applications/{application_id}/screening", headers=ALEX)).json()
    results = by_label(detail["results"])
    assert results["Python"]["status"] == "evidenced"
    assert results["Django"]["status"] == "related"  # FastAPI and Flask: same family, for a person to weigh
    assert (
        results["Kubernetes"]["status"] == "not_evidenced"
        and "reject" not in results["Kubernetes"]["explanation"].lower()
    )
    assert results["3+ years of PostgreSQL"]["status"] == "evidenced"
    assert results["Terraform"]["status"] == "partially_evidenced"  # listed only
    for item in detail["results"]:
        for evidence in item["evidence"]:
            assert evidence["quote"] in RESUME or evidence["source"] == "candidate_submission"
    assert detail["timeline"]["gaps_considered"] is False and detail["timeline"]["overlaps"]
    [run] = detail["runs"]
    assert (
        run["criteria_version"] == 1
        and run["parser_version"].startswith("hirvello-evidence")
        and run["model"] == "rules"
    )
    assert {source["kind"] for source in run["sources"]} == {"resume", "application_answer"}
    assert detail["stage"] == "sourced" or detail["stage"] == "screening"
    stage_before = detail["stage"]

    decided = await client.post(
        f"{API}/applications/{application_id}/screening/reviews",
        headers=ALEX,
        json={"kind": "decision", "decision": "decline", "note": "Kubernetes is essential for this team."},
    )
    assert decided.status_code == 200, decided.text
    assert decided.json()["stage"] == stage_before  # a decision is recorded, never acted on
    override = await client.post(
        f"{API}/applications/{application_id}/screening/reviews",
        headers=ALEX,
        json={
            "kind": "override",
            "criterion_id": results["Django"]["criterion_id"],
            "status": "evidenced",
            "note": "Flask and FastAPI are enough here.",
        },
    )
    after = by_label(override.json()["results"])["Django"]
    assert (after["status"], after["override"]) == ("related", "evidenced")  # the original finding is kept
    assert [review["reviewer"] for review in override.json()["reviews"]] == ["Alex Chen", "Alex Chen"]


async def test_filters_combine_are_explained_and_page_in_fives_tens_or_twenties(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id = applied["job_id"]
    state = await approve(client, job_id)
    ids = {item["label"]: item["id"] for item in state["current"]["criteria"]}
    await client.post(f"{API}/jobs/{job_id}/screening/run", headers=ALEX)

    async def page(**params: Any) -> dict[str, Any]:
        response = await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX, params=params)
        assert response.status_code == 200, response.text
        return response.json()

    everyone = await page()
    assert everyone["total"] == 1 and everyone["order"] == "Earliest application first."
    assert (await page(evidenced=ids["Python"]))["total"] == 1
    assert (await page(evidenced=[ids["Python"], ids["Kubernetes"]]))["total"] == 0
    shown = await page(missing=ids["Kubernetes"], unreviewed="true")
    assert shown["total"] == 1 and "Doesn't show Kubernetes in their material." in shown["explanation"]
    assert (await page(assigned="me"))["total"] == 0
    assert (
        await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX, params={"page_size": 7})
    ).status_code == 422
    for size in (5, 10, 20):
        assert (await page(page_size=size))["page_size"] == size
    ranked = await page(order="criteria_shown")
    assert "not a judgement" in ranked["order"]

    team = (await client.get(f"{API}/screening/team", headers=ALEX)).json()
    alex = next(member for member in team if member["name"] == "Alex Chen")
    assigned = await client.patch(
        f"{API}/applications/{applied['application_id']}/assignment", headers=ALEX, json={"assigned_to": alex["id"]}
    )
    assert assigned.status_code == 200
    assert (await page(assigned="me"))["total"] == 1
    stranger = await client.patch(
        f"{API}/applications/{applied['application_id']}/assignment",
        headers=ALEX,
        json={"assigned_to": "00000000-0000-0000-0000-000000000001"},
    )
    assert stranger.status_code == 400 and stranger.json()["error"]["code"] == "not_a_teammate"


async def test_questions_and_candidate_corrections_are_kept_beside_the_resume(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    await approve(client, job_id)
    await client.post(f"{API}/applications/{application_id}/screening/run", headers=ALEX)
    bad = await client.post(
        f"{API}/applications/{application_id}/screening/questions", headers=ALEX, json={"question": "Are you married?"}
    )
    assert bad.status_code == 422
    asked = await client.post(
        f"{API}/applications/{application_id}/screening/questions",
        headers=ALEX,
        json={"question": "Have you run Kubernetes in production?"},
    )
    question_id = asked.json()["clarifications"][0]["id"]
    [notice] = (await client.get(f"{API}/candidate/notices")).json()
    assert notice["kind"] == "question" and notice["attention"] and application_id in notice["href"]
    assert notice["description"] == "Have you run Kubernetes in production?"

    mine = (await client.get(f"{API}/candidate/applications/{application_id}/screening")).json()
    assert mine["visible"] and mine["clarifications"][0]["question"] == "Have you run Kubernetes in production?"
    assert "status" not in json.dumps(mine["criteria"]) and "reviews" not in mine
    kube = next(item for item in mine["criteria"] if item["label"] == "Kubernetes")
    assert kube["shown"] is False and kube["found"] == []
    answered = await client.post(
        f"{API}/candidate/questions/{question_id}/answer", json={"answer": "Yes, two clusters at Acme."}
    )
    assert answered.json()["clarifications"][0]["status"] == "answered"
    assert (await client.get(f"{API}/candidate/notices")).json() == []
    again = await client.post(f"{API}/candidate/questions/{question_id}/answer", json={"answer": "Again"})
    assert again.status_code == 409

    submitted = await client.post(
        f"{API}/candidate/applications/{application_id}/evidence",
        json={
            "kind": "additional",
            "criterion_id": kube["criterion_id"],
            "content": "I maintained two Kubernetes clusters at Acme Corp for two years.",
        },
    )
    assert submitted.status_code == 201, submitted.text
    submission_id = submitted.json()["submissions"][0]["id"]
    detail = (await client.get(f"{API}/applications/{application_id}/screening", headers=ALEX)).json()
    assert detail["clarifications"][0]["answer"] == "Yes, two clusters at Acme."
    assert by_label(detail["results"])["Kubernetes"]["status"] == "not_evidenced"  # nothing changes until reviewed

    await client.post(
        f"{API}/applications/{application_id}/screening/submissions/{submission_id}/review",
        headers=ALEX,
        json={"accept": True},
    )
    rerun = (await client.post(f"{API}/applications/{application_id}/screening/run", headers=ALEX)).json()
    kube_now = by_label(rerun["results"])["Kubernetes"]
    assert kube_now["status"] == "evidenced" and kube_now["evidence"][0]["source"] == "candidate_submission"
    assert len(rerun["runs"]) == 2 and "accepted_submission" in {
        source["kind"] for source in rerun["runs"][0]["sources"]
    }
    assert RESUME.splitlines()[0] in (rerun["resume_text"] or "")  # the résumé itself is unchanged


async def test_blind_review_withholds_identity_on_the_server_and_audits_reveals(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    await approve(client, job_id)
    await client.patch(f"{API}/jobs/{job_id}/screening/blind", headers=ALEX, json={"blind_review": True})
    await client.post(f"{API}/jobs/{job_id}/screening/run", headers=ALEX)
    queue = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX, params={"q": "Sophia"})).json()
    assert queue["blind_review"] and queue["items"][0]["name"].startswith("Applicant ")
    assert "Name and location filters are off during blind review." in queue["explanation"]
    detail = (await client.get(f"{API}/applications/{application_id}/screening", headers=ALEX)).json()
    raw = json.dumps(detail)
    for secret in ("Sophia", "Martinez", "sophia.martinez@example.com", "555 0199", "12 Elm Street", "Springfield"):
        assert secret not in raw, secret
    assert "Backend Engineer, Acme Corp" in raw and "Jan 2021" in raw  # the work itself is still there

    revealed = await client.post(f"{API}/applications/{application_id}/screening/reveal", headers=ALEX)
    assert revealed.json()["name"] == "Sophia Martinez"
    actions = [
        event["action"] for event in (await client.get(f"{API}/jobs/{job_id}/screening/audit", headers=ALEX)).json()
    ]
    assert {
        "screening.criteria_versioned",
        "screening.blind_review_on",
        "screening.run",
        "screening.identity_revealed",
    } <= set(actions)


async def test_a_criteria_change_marks_earlier_runs_and_rewrites_nothing(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    first = await approve(client, job_id)
    await client.post(f"{API}/applications/{application_id}/screening/run", headers=ALEX)
    criteria = [item for item in first["current"]["criteria"] if item["label"] != "Django"]
    await client.post(
        f"{API}/jobs/{job_id}/screening/criteria",
        headers=ALEX,
        json={"criteria": criteria, "reason": "Django isn't needed"},
    )
    queue = (await client.get(f"{API}/jobs/{job_id}/screening", headers=ALEX)).json()
    assert queue["criteria_version"] == 2 and queue["items"][0]["stale"] is True
    assert "Django" in {item["label"] for item in queue["items"][0]["criteria"]}  # the old run is as it was
    detail = (await client.post(f"{API}/applications/{application_id}/screening/run", headers=ALEX)).json()
    assert detail["criteria_version"] == 2 and "Django" not in {item["label"] for item in detail["results"]}


async def test_ai_suggestions_are_kept_only_when_found_word_for_word(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    state = await approve(client, job_id)
    distributed = next(item for item in state["current"]["criteria"] if "distributed" in item["label"])
    claims = {"claims": [
        {"criterion_id": distributed["id"], "quote": "Designed a sharded key-value store used by three teams"},
        {"criterion_id": distributed["id"], "quote": "Led a 40-person distributed systems team at Google"},
    ]}  # fmt: skip
    app.dependency_overrides[get_ai_provider] = lambda: ScriptedProvider(json.dumps(claims))
    detail = (await client.post(f"{API}/applications/{application_id}/screening/run", headers=ALEX)).json()
    result = by_label(detail["results"])[distributed["label"]]
    assert result["status"] == "related" and len(result["evidence"]) == 1
    assert result["evidence"][0]["quote"] == "Designed a sharded key-value store used by three teams"
    assert "A person should judge" in result["evidence"][0]["note"]
    assert detail["runs"][0]["unsupported_claims"] == 1 and detail["runs"][0]["model"] == "scripted-1"


async def test_another_employer_or_candidate_reaches_none_of_it(
    client: AsyncClient, anonymous: AsyncClient, sessions, applied: dict[str, Any]
) -> None:
    job_id, application_id = applied["job_id"], applied["application_id"]
    await approve(client, job_id)
    asked = await client.post(
        f"{API}/applications/{application_id}/screening/questions",
        headers=ALEX,
        json={"question": "Which Python frameworks have you used?"},
    )
    question_id = asked.json()["clarifications"][0]["id"]
    sam = await link(sessions, "sam@samscafe.example")
    for method, path in (
        ("GET", f"/jobs/{job_id}/screening"),
        ("GET", f"/jobs/{job_id}/screening/criteria"),
        ("GET", f"/jobs/{job_id}/screening/audit"),
        ("GET", f"/applications/{application_id}/screening"),
        ("POST", f"/applications/{application_id}/screening/reveal"),
        ("POST", f"/applications/{application_id}/screening/run"),
    ):
        response = await anonymous.request(method, f"{API}{path}", headers=sam)
        assert response.status_code == 404, (path, response.status_code)
    rosa = await link(sessions, "rosa.navarro@example.com")
    assert (
        await anonymous.get(f"{API}/candidate/applications/{application_id}/screening", headers=rosa)
    ).status_code == 404
    assert (
        await anonymous.post(f"{API}/candidate/questions/{question_id}/answer", headers=rosa, json={"answer": "x"})
    ).status_code == 404
    assert (await anonymous.get(f"{API}/jobs/{job_id}/screening", headers=rosa)).status_code == 403


async def test_the_resume_sent_with_an_application_is_listed_for_its_candidate(
    client: AsyncClient, applied: dict[str, Any]
) -> None:
    listed = await client.get(f"{API}/candidate/resumes")
    assert listed.status_code == 200, listed.text
    sent = [item for item in listed.json() if item["purpose"] == "application"]
    assert any(item["sent_to"] and "Platform Engineer" in item["sent_to"] for item in sent), sent
