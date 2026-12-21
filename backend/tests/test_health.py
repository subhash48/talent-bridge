from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import AsyncClient

from app.core import config
from app.core.config import Settings, settings
from app.core.database import get_session
from app.main import app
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


def test_a_deploy_from_github_actions_names_its_commit_in_a_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("RAILWAY_GIT_COMMIT_SHA", raising=False)
    monkeypatch.delenv("GIT_COMMIT_SHA", raising=False)
    monkeypatch.setattr(config, "BUILD_COMMIT_FILE", tmp_path / "BUILD_COMMIT")
    assert Settings(_env_file=None).git_commit_sha is None
    (tmp_path / "BUILD_COMMIT").write_text("9551315abc\n", encoding="utf-8")
    assert Settings(_env_file=None).git_commit_sha == "9551315abc"
    monkeypatch.setenv("RAILWAY_GIT_COMMIT_SHA", "fromrailway")
    assert Settings(_env_file=None).git_commit_sha == "fromrailway"


async def test_ready_asks_the_database_and_needs_no_token(anonymous: AsyncClient) -> None:
    response = await anonymous.get("/health/ready")
    assert response.status_code == 200
    assert response.json()["database"] == "ok"


async def test_ready_is_503_without_saying_why_when_the_database_fails(anonymous: AsyncClient) -> None:
    class Broken:
        async def execute(self, *_args: object, **_kwargs: object) -> None:
            raise OSError("connection refused by db.internal:5432 password=hunter2")

    async def broken_session() -> AsyncIterator[Broken]:
        yield Broken()

    previous = app.dependency_overrides.get(get_session)
    app.dependency_overrides[get_session] = broken_session
    try:
        response = await anonymous.get("/health/ready")
    finally:
        if previous is None:
            app.dependency_overrides.pop(get_session, None)
        else:
            app.dependency_overrides[get_session] = previous
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "database": "unreachable"}
    assert "hunter2" not in response.text and "db.internal" not in response.text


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


async def test_cors_refuses_another_origin(client: AsyncClient) -> None:
    response = await client.options(
        f"{API}/candidates",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert response.headers.get("access-control-allow-origin") is None


async def test_me_is_the_demo_recruiter(client: AsyncClient) -> None:
    response = await client.get(f"{API}/me")
    assert response.status_code == 200
    body = response.json()
    assert body["full_name"] == "Alex Chen"
    assert body["role"] == "recruiter"
    assert body["organization"] == "Encord"
