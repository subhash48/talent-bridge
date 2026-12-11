"""Hirvello Gigs: people hiring people from the same candidate account, kept safe and private."""

import json
from typing import Any

import pytest
from httpx import AsyncClient

from app.main import app
from app.services.ai.client import get_ai_provider
from tests.ai_support import ScriptedProvider
from tests.conftest import ALEX_AUTH, API, bearer, link

TUTOR = "I need a Python tutor twice a week, online, and my budget is $20 per hour."


def request(**changes: Any) -> dict[str, Any]:
    body = {
        "title": "Python tutor, twice a week",
        "category": "tutoring",
        "description": "Looking for a patient tutor to help me get comfortable with Python and testing.",
        "mode": "remote",
        "budget_max": 20,
        "payment_unit": "hour",
        "recurrence": "recurring",
        "sessions_per_week": 2,
        "skills": ["Python"],
    }
    body.update(changes)
    return body


async def posted(client: AsyncClient, **changes: Any) -> dict[str, Any]:
    created = await client.post(f"{API}/candidate/gigs", json=request(**changes))
    assert created.status_code == 201, created.text
    published = await client.post(f"{API}/candidate/gigs/{created.json()['id']}/publish")
    assert published.status_code == 200, published.text
    return published.json()


async def test_a_request_is_drafted_from_plain_words_and_never_posted_by_itself(
    client: AsyncClient, anonymous: AsyncClient
) -> None:
    draft = (await client.post(f"{API}/candidate/gigs/draft", json={"text": TUTOR})).json()
    fields = draft["fields"]
    assert draft["generator"] == "rules" and draft["problems"] == []
    assert fields["category"] == "tutoring" and fields["skills"] == ["Python"] and fields["mode"] == "remote"
    assert (fields["budget_max"], fields["payment_unit"], fields["recurrence"], fields["sessions_per_week"]) == (
        20,
        "hour",
        "recurring",
        2,
    )
    assert (await anonymous.get(f"{API}/gigs")).json()["total"] == 0  # drafting posts nothing

    invented = json.dumps({**fields, "budget_max": 50})
    app.dependency_overrides[get_ai_provider] = lambda: ScriptedProvider(invented)
    checked = (await client.post(f"{API}/candidate/gigs/draft", json={"text": TUTOR})).json()
    assert checked["generator"] == "rules" and checked["fields"]["budget_max"] == 20  # the model's $50 wasn't said


async def waiting(client: AsyncClient, headers: dict[str, str] | None = None) -> list[str]:
    return [item["title"] for item in (await client.get(f"{API}/candidate/notices", headers=headers)).json()]


async def test_journey_c_post_respond_talk_choose_and_close(
    client: AsyncClient, anonymous: AsyncClient, sessions
) -> None:
    gig = await posted(client)
    listed = (await anonymous.get(f"{API}/gigs", params={"q": "python", "mode": "remote"})).json()
    assert listed["total"] == 1 and listed["items"][0]["owner"]["display_name"] == "Sophia M."
    assert "sophia.martinez@example.com" not in json.dumps(listed)

    rosa = await link(sessions, "rosa.navarro@example.com")
    responded = await anonymous.post(
        f"{API}/candidate/gigs/{gig['id']}/responses",
        headers=rosa,
        json={"message": "I teach Python to adults on weekday evenings.", "proposed_rate": "$20/hour"},
    )
    assert responded.status_code == 201, responded.text
    response_id = responded.json()["id"]
    assert responded.json()["requester"]["display_name"] == "Sophia M."
    again = await anonymous.post(
        f"{API}/candidate/gigs/{gig['id']}/responses", headers=rosa, json={"message": "Me again, still keen."}
    )
    assert again.status_code == 409

    assert await waiting(client) == ["New response to “Python tutor, twice a week”"]
    [seen] = (await client.get(f"{API}/candidate/gigs/{gig['id']}/responses")).json()
    assert seen["responder"]["display_name"] == "Rosa N." and "@" not in json.dumps(seen["responder"])
    await client.post(
        f"{API}/candidate/gig-responses/{response_id}/messages", json={"body": "Could you start next Tuesday?"}
    )
    assert await waiting(anonymous, rosa) == ["New message about “Python tutor, twice a week”"]
    thread = (await anonymous.get(f"{API}/candidate/gig-responses/{response_id}/messages", headers=rosa)).json()
    assert await waiting(anonymous, rosa) == []  # reading it clears it
    assert [message["body"] for message in thread["messages"]] == ["Could you start next Tuesday?"] and not thread[
        "messages"
    ][0]["mine"]
    assert "doesn't handle payments" in thread["note"]

    assert (await client.patch(f"{API}/candidate/gig-responses/{response_id}", json={"status": "selected"})).json()[
        "status"
    ] == "selected"
    assert await waiting(anonymous, rosa) == ["You were chosen for “Python tutor, twice a week”"]
    assert await waiting(client) == []
    refused = await anonymous.patch(
        f"{API}/candidate/gig-responses/{response_id}", headers=rosa, json={"status": "selected"}
    )
    assert refused.status_code == 403  # only the requester chooses
    closed = (await client.post(f"{API}/candidate/gigs/{gig['id']}/close", json={"reason": "filled"})).json()
    assert closed["status"] == "closed"
    assert (await anonymous.get(f"{API}/gigs")).json()["total"] == 0
    assert (await anonymous.get(f"{API}/gigs/{gig['id']}")).status_code == 404
    # The chosen person can still talk to the requester about the agreed work.
    reply = await anonymous.post(
        f"{API}/candidate/gig-responses/{response_id}/messages", headers=rosa, json={"body": "Tuesday works."}
    )
    assert reply.status_code == 201


@pytest.mark.parametrize(
    ("changes", "problem"),
    [
        ({"description": "Looking for a maths tutor for my 10-year-old son, two evenings a week."}, "children"),
        ({"description": "Babysitting needed on Friday nights for two hours, please message me."}, "children"),
        ({"description": "Need a crypto trading mentor to help me with bitcoin positions."}, "can't be posted"),
        ({"description": "Python help needed this month. Email me at me@mail.example to talk."}, "contact details"),
        ({"description": "Python help needed this month. Call +1 415 555 0100 to talk details."}, "contact details"),
        ({"description": "PYTHON TUTOR NEEDED NOW!!! BEST PAY EVER FOR THE RIGHT PERSON TODAY"}, "plain sentences"),
    ],
)
async def test_restricted_requests_are_refused_with_the_reason(
    client: AsyncClient, changes: dict[str, Any], problem: str
) -> None:
    response = await client.post(f"{API}/candidate/gigs", json=request(**changes))
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "gig_not_allowed" and problem in response.json()["error"]["message"]


async def test_adult_coaching_and_dates_are_fine(client: AsyncClient) -> None:
    ok = await client.post(
        f"{API}/candidate/gigs",
        json=request(
            category="sports_coaching",
            title="Football coaching for adults",
            description="Adult beginner looking for football coaching, starting 2027-01-15, Saturday mornings.",
            mode="in_person",
            location="Austin",
        ),
    )
    assert ok.status_code == 201, ok.text


async def test_unusual_budgets_wait_for_review_and_duplicates_are_refused(
    client: AsyncClient, anonymous: AsyncClient
) -> None:
    held = await posted(client, budget_max=900)
    assert held["status"] == "under_review" and "review" in held["moderation_note"]
    assert (await anonymous.get(f"{API}/gigs")).json()["total"] == 0
    await posted(
        client, title="Second tutor", description="Looking for help learning pandas and data cleaning in Python."
    )
    duplicate = await client.post(
        f"{API}/candidate/gigs",
        json=request(
            title="Second tutor again", description="Looking for help learning pandas and data cleaning in Python."
        ),
    )
    assert (await client.post(f"{API}/candidate/gigs/{duplicate.json()['id']}/publish")).status_code == 409


async def test_three_reports_take_a_request_off_the_list(client: AsyncClient, anonymous: AsyncClient, sessions) -> None:
    gig = await posted(client)
    for email in ("rosa.navarro@example.com", "james.park@example.com", "priya.desai@example.com"):
        reporter = await link(sessions, email)
        first = await anonymous.post(
            f"{API}/candidate/gig-reports", headers=reporter, json={"gig_id": gig["id"], "reason": "spam"}
        )
        again = await anonymous.post(
            f"{API}/candidate/gig-reports", headers=reporter, json={"gig_id": gig["id"], "reason": "spam"}
        )
        assert (first.json()["status"], again.json()["status"]) == ("reported", "already_reported")
    mine = (await client.get(f"{API}/candidate/gigs/{gig['id']}")).json()
    assert mine["status"] == "under_review" and (await anonymous.get(f"{API}/gigs")).json()["total"] == 0


async def test_a_block_works_both_ways_and_conversations_stay_between_two_people(
    client: AsyncClient, anonymous: AsyncClient, sessions
) -> None:
    gig = await posted(client)
    rosa = await link(sessions, "rosa.navarro@example.com")
    james = await link(sessions, "james.park@example.com")
    response_id = (
        await anonymous.post(
            f"{API}/candidate/gigs/{gig['id']}/responses", headers=rosa, json={"message": "Happy to help with Python."}
        )
    ).json()["id"]
    for method, path in (
        ("GET", f"/candidate/gig-responses/{response_id}/messages"),
        ("POST", f"/candidate/gig-responses/{response_id}/withdraw"),
    ):
        assert (await anonymous.request(method, f"{API}{path}", headers=james)).status_code == 404
    assert (await anonymous.get(f"{API}/candidate/gigs/{gig['id']}/responses", headers=james)).status_code == 404

    blocks = (await client.post(f"{API}/candidate/gig-blocks", json={"response_id": response_id})).json()
    assert blocks[0]["display_name"] == "Rosa N."
    off = await anonymous.post(
        f"{API}/candidate/gig-responses/{response_id}/messages", headers=rosa, json={"body": "Hello?"}
    )
    assert off.status_code == 409 and off.json()["error"]["code"] == "messages_off"
    assert (await anonymous.get(f"{API}/candidate/gigs/browse", headers=rosa)).json()["total"] == 0
    other = await posted(
        client, title="Another tutor", description="Need help with SQL queries and database design basics."
    )
    assert (
        await anonymous.post(
            f"{API}/candidate/gigs/{other['id']}/responses", headers=rosa, json={"message": "I know SQL well."}
        )
    ).status_code == 404
    unblocked = await client.delete(f"{API}/candidate/gig-blocks/{blocks[0]['id']}")
    assert unblocked.json() == []


async def test_only_the_owner_changes_a_request_and_employers_have_no_gig_access(
    client: AsyncClient, anonymous: AsyncClient, sessions
) -> None:
    gig = await posted(client)
    rosa = await link(sessions, "rosa.navarro@example.com")
    for method, path, body in (
        ("PATCH", f"/candidate/gigs/{gig['id']}", {"title": "Hijacked"}),
        ("POST", f"/candidate/gigs/{gig['id']}/close", {"reason": "other"}),
        ("GET", f"/candidate/gigs/{gig['id']}/responses", None),
    ):
        assert (await anonymous.request(method, f"{API}{path}", headers=rosa, json=body)).status_code == 404
    contact = await anonymous.post(
        f"{API}/candidate/gigs/{gig['id']}/responses",
        headers=rosa,
        json={"message": "Text me on 415 555 0100 any time."},
    )
    assert contact.status_code == 422 and contact.json()["error"]["code"] == "contact_details"
    assert (await anonymous.get(f"{API}/candidate/gigs", headers=bearer(ALEX_AUTH))).status_code == 403
    saved = await anonymous.put(f"{API}/candidate/saved-gigs/{gig['id']}", headers=rosa)
    assert saved.status_code == 204
    assert [item["id"] for item in (await anonymous.get(f"{API}/candidate/saved-gigs", headers=rosa)).json()] == [
        gig["id"]
    ]


async def test_operators_approve_or_remove_held_requests(client: AsyncClient, anonymous: AsyncClient, sessions) -> None:
    import uuid

    from app.db import gig_moderation

    held = await posted(client, budget_max=900)
    removed = await posted(
        client,
        budget_max=950,
        title="Another held",
        description="Help me set up a home lab for learning Kubernetes properly.",
    )
    async with sessions() as session:
        assert {gig.id for gig, _ in await gig_moderation.held(session)} == {
            uuid.UUID(held["id"]),
            uuid.UUID(removed["id"]),
        }
        await gig_moderation.decide(session, uuid.UUID(held["id"]), approve=True)
        await gig_moderation.decide(session, uuid.UUID(removed["id"]), approve=False, why="Not a real request.")
    assert [item["id"] for item in (await anonymous.get(f"{API}/gigs")).json()["items"]] == [held["id"]]
    mine = {item["id"]: item for item in (await client.get(f"{API}/candidate/gigs")).json()}
    assert removed["id"] not in mine  # removed requests leave the owner's list; the API still answers with its note
    assert (await client.get(f"{API}/candidate/gigs/{removed['id']}")).json()[
        "moderation_note"
    ] == "Not a real request."
