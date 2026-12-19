import pytest
from httpx import AsyncClient

from app.core.config import Settings, settings
from tests.conftest import API


async def test_health(client: AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


async def test_health_names_the_deployed_commit(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "git_commit_sha", "61c4c2e44f3e071ac5d371d11b6c1e3ca553a9de")
    assert (await client.get("/health")).json()["commit"] == "61c4c2e44f3e071ac5d371d11b6c1e3ca553a9de"


def test_railway_sets_the_commit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RAILWAY_GIT_COMMIT_SHA", "abc1234")
    assert Settings(_env_file=None).git_commit_sha == "abc1234"


async def test_unknown_route_uses_the_error_shape(client: AsyncClient) -> None:
    response = await client.get(f"{API}/nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_cors_allows_the_frontend(client: AsyncClient) -> None:
    response = await client.options(
        f"{API}/candidates",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


async def test_me_is_the_demo_recruiter(client: AsyncClient) -> None:
    response = await client.get(f"{API}/me")
    assert response.status_code == 200
    body = response.json()
    assert body["full_name"] == "Alex Chen"
    assert body["role"] == "recruiter"
    assert body["organization"] == "Encord"
