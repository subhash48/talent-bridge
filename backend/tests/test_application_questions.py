"""The questions an employer sets for a job's video applications (api/application_questions.py, migration 033):
the library, the safeguards that refuse a question an employer may not ask, versions, Bobby's suggestions, posting a
job with questions from the assistant, and that another company never sees any of it.

The model router is the scripted stand-in from tests/intake_support.py: nothing here calls a real model.
"""

from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.integrations.media_storage import LocalMediaStorage
from app.main import app
from app.models import AuditEvent, JobQuestionSet
from app.services.ai.router import Task, get_model_router
from app.services.questions import guard, library
from tests.conftest import API, link
from tests.intake_support import ALEX, PROVIDER_FAILED, FakeRouter, code

QUESTIONS = [
    {"prompt": "Tell us about your most relevant experience for this role.", "source": "library",
     "library_key": "relevant_experience"},
    {"prompt": "Which days and times are you available to work?", "source": "library", "library_key": "availability"},
    {"prompt": "Tell us about a time you handled a busy shift.", "source": "custom", "required": False},
]  # fmt: skip


async def job(client: AsyncClient, **extra: Any) -> str:
    created = await client.post(
        f"{API}/jobs",
        headers=ALEX,
        json={"title": "Line Cook", "status": "open", "location": "Austin, TX", "description": "Grill work.", **extra},
    )
    assert created.status_code == 201, created.text
    return str(created.json()["id"])


async def put(client: AsyncClient, job_id: str, questions: list[dict[str, Any]], **body: Any) -> Any:
    return await client.put(
        f"{API}/jobs/{job_id}/application-questions", headers=ALEX, json={"questions": questions, **body}
    )


# --- the safeguards -------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "prompt",
    [
        "How old are you?",
        "What year were you born?",
        "Where were you born?",
        "Are you married?",
        "Do you have children?",
        "Are you planning to get pregnant?",
        "What religion do you practise?",
        "Do you have any disabilities?",
        "Have you ever been arrested?",
        "What is your current salary?",
        "Send us a photo of yourself.",
        "What is your native language?",
        "Which political party do you support?",
        "What is your Social Security number?",
    ],
)
def test_a_question_an_employer_may_not_ask_is_blocked(prompt: str) -> None:
    assert guard.blocked(prompt), prompt


@pytest.mark.parametrize(
    "prompt",
    [
        "Are you legally authorized to work in the United States?",
        "Are you at least 18 years old?",
        "Can you perform the essential functions of this job, with or without reasonable accommodation?",
        "Do you hold a valid driver's licence?",
        "Tell us about your experience caring for children in a nursery.",
        "How do you make sure you weigh ingredients accurately?",
        "Tell us about working at height safely.",
        "Describe your experience with debt collection calls.",
        "How do you keep food safe and follow hygiene rules?",
        "What would you do if a customer was unhappy with their order?",
    ],
)
def test_ordinary_job_questions_pass(prompt: str) -> None:
    assert not guard.blocked(prompt), guard.check(prompt)


def test_every_library_question_passes_the_safeguards_without_a_warning() -> None:
    for item in library.LIBRARY:
        assert guard.check(item.prompt) == [], item.key
    assert len({item.key for item in library.LIBRARY}) == len(library.LIBRARY)


def test_warnings_explain_but_do_not_block() -> None:
    assert [issue.code for issue in guard.check("Do you like cooking?")] == ["yes_no"]
    assert "several" in [issue.code for issue in guard.check("What do you cook? And where did you learn it?")]
    found = guard.set_issues(["Tell us about your experience."] * 2)
    assert [(issue.code, issue.severity) for issue in found][:1] == [("duplicate", "blocked")]
    assert [issue.code for issue in guard.set_issues(["Tell us about a shift you ran."])] == ["count"]
    assert "too_many" in [issue.code for issue in guard.set_issues([f"Tell us about task {n}." for n in range(11)])]


async def test_the_check_route_reports_every_problem(client: AsyncClient) -> None:
    checked = await client.post(
        f"{API}/application-questions/check",
        headers=ALEX,
        json={"questions": ["How old are you?", "Tell us about your most relevant experience for this role."]},
    )
    assert checked.status_code == 200, checked.text
    body = checked.json()
    assert body["ok"] is False
    assert body["questions"][0]["issues"][0]["code"] == "age"
    assert body["questions"][0]["issues"][0]["severity"] == "blocked"
    assert body["questions"][1]["issues"] == []


# --- saving, versions, the feature switch ----------------------------------------------------------------------


async def test_questions_are_saved_in_versions_and_each_change_is_audited(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    library_view = (await client.get(f"{API}/application-questions/library", headers=ALEX)).json()
    assert library_view["enabled"] is True and library_view["answer_seconds"] == 60
    assert (library_view["recommended_min"], library_view["recommended_max"]) == (3, 5)
    job_id = await job(client)
    empty = (await client.get(f"{API}/jobs/{job_id}/application-questions", headers=ALEX)).json()
    assert (empty["enabled"], empty["version"], empty["questions"]) == (True, 0, [])

    first = await put(client, job_id, QUESTIONS, requirements=["Grill experience", "Cash handling", "grill experience"])
    assert first.status_code == 200, first.text
    saved = first.json()
    assert saved["version"] == 1
    assert [item["id"] for item in saved["questions"]] == ["q1", "q2", "q3"]
    assert [item["required"] for item in saved["questions"]] == [True, True, False]
    assert saved["requirements"] == ["Grill experience", "Cash handling"]

    # The same questions again change nothing; reordering makes a new version and keeps each question's id.
    assert (await put(client, job_id, saved["questions"], requirements=saved["requirements"])).json()["version"] == 1
    reordered = [saved["questions"][1], saved["questions"][0], saved["questions"][2]]
    second = (await put(client, job_id, reordered, requirements=saved["requirements"])).json()
    assert second["version"] == 2 and [item["id"] for item in second["questions"]] == ["q2", "q1", "q3"]
    assert (await client.get(f"{API}/jobs/{job_id}/application-questions", headers=ALEX)).json()["version"] == 2

    async with sessions() as session:
        versions = list(await session.scalars(select(JobQuestionSet.version).order_by(JobQuestionSet.version)))
        assert versions == [1, 2]  # the first version is kept for applications that started on it
        actions = list(
            await session.scalars(
                select(AuditEvent.action).where(AuditEvent.action == "job.application_questions_changed")
            )
        )
        assert len(actions) == 2


async def test_a_blocked_question_is_refused_with_every_problem_and_nothing_is_saved(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await job(client)
    refused = await put(
        client,
        job_id,
        [*QUESTIONS[:2], {"prompt": "Are you married?", "source": "custom"}, {"prompt": "Hi", "source": "custom"}],
    )
    assert refused.status_code == 422 and code(refused) == "questions_refused", refused.text
    problems = refused.json()["error"]["details"]
    assert {item["code"] for item in problems} >= {"family", "too_short"}
    assert (await client.get(f"{API}/jobs/{job_id}/application-questions", headers=ALEX)).json()["version"] == 0
    too_many = await put(client, job_id, [{"prompt": f"Tell us about task number {n}."} for n in range(11)])
    assert too_many.status_code == 422 and code(too_many) == "questions_refused"


async def test_with_the_feature_off_nothing_is_offered_and_nothing_can_be_saved(client: AsyncClient) -> None:
    job_id = await job(client)
    assert (await client.get(f"{API}/application-questions/library", headers=ALEX)).json()["enabled"] is False
    view = (await client.get(f"{API}/jobs/{job_id}/application-questions", headers=ALEX)).json()
    assert (view["enabled"], view["questions"]) == (False, [])
    saved = await put(client, job_id, QUESTIONS)
    assert saved.status_code == 503 and code(saved) == "video_applications_off"
    suggested = await client.post(f"{API}/application-questions/suggest", headers=ALEX, json={"title": "Line Cook"})
    assert suggested.status_code == 503 and code(suggested) == "video_applications_off"
    state = (await client.get(f"{API}/careers/jobs/{job_id}/video-application")).json()
    assert state["offered"] is False and state["questions"] == []


async def test_another_company_never_sees_or_changes_a_jobs_questions(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    job_id = await job(client)
    assert (await put(client, job_id, QUESTIONS)).status_code == 200
    sam = await link(sessions, "sam@samscafe.example")
    for method, route, body in (
        ("GET", f"/jobs/{job_id}/application-questions", None),
        ("PUT", f"/jobs/{job_id}/application-questions", {"questions": []}),
    ):
        response = await anonymous.request(method, f"{API}{route}", headers=sam, json=body)
        assert response.status_code == 404, (method, route, response.text)
        assert (await anonymous.request(method, f"{API}{route}", json=body)).status_code == 401
    assert (await client.get(f"{API}/jobs/{job_id}/application-questions", headers=ALEX)).json()["version"] == 1


async def test_an_empty_list_puts_the_job_back_on_the_resume_form(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    job_id = await job(client)
    await put(client, job_id, QUESTIONS)
    assert (await client.get(f"{API}/careers/jobs/{job_id}/video-application")).json()["offered"] is True
    cleared = (await put(client, job_id, [])).json()
    assert cleared["questions"] == [] and cleared["version"] == 2
    assert (await client.get(f"{API}/careers/jobs/{job_id}/video-application")).json()["offered"] is False


# --- Bobby's suggestions --------------------------------------------------------------------------------------


def use(router: FakeRouter) -> FakeRouter:
    app.dependency_overrides[get_model_router] = lambda: router
    return router


async def test_suggestions_come_from_the_library_when_no_model_is_available(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    use(FakeRouter(job_writing=PROVIDER_FAILED))
    suggested = await client.post(
        f"{API}/application-questions/suggest",
        headers=ALEX,
        json={"title": "Line Cook", "requirements": ["Food safety", "Grill"], "shift": "Weekends"},
    )
    assert suggested.status_code == 200, suggested.text
    body = suggested.json()
    assert body["by"] == "rules"
    assert 3 <= len(body["suggestions"]) <= 5
    assert body["suggestions"][0]["library_key"] == "relevant_experience"
    assert all(not guard.blocked(item["prompt"]) for item in body["suggestions"])


async def test_a_models_suggestions_pass_the_safeguards_or_are_dropped(
    client: AsyncClient, guided: LocalMediaStorage
) -> None:
    router = use(
        FakeRouter(
            job_writing={
                "questions": [
                    {"prompt": "Tell us about a time you kept the grill running during a rush.", "why": "Grill"},
                    {"prompt": "How old are you?", "why": "Age"},
                    {"prompt": "Do you like grills?", "why": "Yes/no"},
                    {"prompt": "How do you keep food safe when the kitchen is busy?", "why": "Food safety"},
                    {"prompt": "Tell us about your most relevant experience for this role.", "why": "Duplicate"},
                ]
            }
        )
    )
    suggested = (
        await client.post(
            f"{API}/application-questions/suggest",
            headers=ALEX,
            json={
                "title": "Line Cook",
                "requirements": ["Grill"],
                "existing": ["Tell us about your most relevant experience for this role."],
            },
        )
    ).json()
    prompts = [item["prompt"] for item in suggested["suggestions"]]
    assert suggested["by"] == "ai"
    assert prompts == [
        "Tell us about a time you kept the grill running during a rush.",
        "How do you keep food safe when the kitchen is busy?",
    ]
    assert all(item["source"] == "bobby" for item in suggested["suggestions"])
    (call,) = router.calls
    assert call.task == Task.JOB_WRITING and call.candidate_data is False
