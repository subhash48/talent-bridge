"""A candidate's recording, through the API: uploading it in parts over a connection that drops, what is refused
(the wrong type, size or length; someone else's), playing it back, and that nothing about where it is kept ever
leaves the server. The recordings are synthetic (tests/media_support.py): containers with no picture or sound of
anyone."""

from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.integrations.media_storage import LocalMediaStorage, MediaStorageError, check_key, get_media_storage
from app.main import app
from app.models import ApplicationMedia
from tests.conftest import API, link
from tests.intake_support import open_job, read, start, upload
from tests.media_support import mp4, parts, webm

PART = 2 * 1024 * 1024


def code(response: Any) -> str:
    return response.json()["error"]["code"]


def sized(milliseconds: int, size: int) -> bytes:
    """A synthetic recording of about `size` bytes."""
    return webm(milliseconds, stated=True, filler=size // (milliseconds // 500 + 1))


async def announce(client: AsyncClient, draft_id: str, data: bytes, **body: Any) -> Any:
    return await client.post(
        f"{API}/candidate/intake/{draft_id}/media",
        json={"kind": "audio", "content_type": "audio/webm", "bytes": len(data), "duration_ms": 20_000, **body},
    )


@pytest.fixture
async def draft(client: AsyncClient, guided: LocalMediaStorage) -> dict[str, Any]:
    return await start(client, await open_job(client), "video")


async def test_a_recording_arrives_in_parts_and_survives_a_dropped_connection(
    client: AsyncClient, guided: LocalMediaStorage, draft: dict[str, Any], sessions: async_sessionmaker[AsyncSession]
) -> None:
    data = sized(42_000, 2 * PART + 200_000)  # three parts, the last one short
    chunks = parts(data, PART)
    assert len(chunks) == 3
    media = (await announce(client, draft["id"], data, duration_ms=42_000)).json()
    assert (media["status"], media["parts"], media["parts_expected"], media["part_bytes"]) == ("uploading", 0, 3, PART)
    base = f"{API}/candidate/intake/{draft['id']}/media/{media['id']}"

    # Parts come in order; one sent early is refused and told which is next.
    early = await client.put(f"{base}/parts/1", content=chunks[1])
    assert early.status_code == 409 and code(early) == "part_out_of_order"
    assert early.json()["error"]["details"] == {"next": 0}
    assert (await client.put(f"{base}/parts/0", content=chunks[0])).json()["parts"] == 1
    # The connection drops and the page sends the same part again: it replaces it and counts nothing twice.
    again = (await client.put(f"{base}/parts/0", content=chunks[0])).json()
    assert (again["parts"], again["received_bytes"]) == (1, PART)
    # A refresh in the middle finds out where it had got to and carries on from there.
    resumed = (await read(client, draft["id"]))["media"][0]
    assert (resumed["id"], resumed["parts"], resumed["status"]) == (media["id"], 1, "uploading")
    assert "Wait for your recording to finish uploading." in (await read(client, draft["id"]))["missing"]
    unfinished = await client.post(f"{base}/complete")
    assert unfinished.status_code == 409 and code(unfinished) == "upload_incomplete"
    assert unfinished.json()["error"]["details"] == {"next": 1}

    wrong_size = await client.put(f"{base}/parts/1", content=chunks[1][:-1])
    assert wrong_size.status_code == 422 and code(wrong_size) == "part_size_mismatch"
    too_big = await client.put(f"{base}/parts/1", content=chunks[1] + b"x" * PART)
    assert too_big.status_code == 413 and code(too_big) == "part_too_large"
    beyond = await client.put(f"{base}/parts/3", content=b"x")
    assert beyond.status_code == 409 and code(beyond) == "part_out_of_order"
    for index in (1, 2):
        assert (await client.put(f"{base}/parts/{index}", content=chunks[index])).status_code == 200

    done = (await client.post(f"{base}/complete")).json()
    assert (done["status"], done["received_bytes"], done["duration_ms"]) == ("ready", len(data), 42_000)
    assert (await client.post(f"{base}/complete")).json()["status"] == "ready"  # asking twice changes nothing
    late = await client.put(f"{base}/parts/2", content=chunks[2])
    assert late.status_code == 409 and code(late) == "upload_closed"

    # What is kept is exactly what was sent, under a key that is two ids and nothing else.
    async with sessions() as session:
        row = (await session.scalars(select(ApplicationMedia))).one()
    assert await guided.read(row.storage_key) == data and check_key(row.storage_key) == row.storage_key
    assert row.duration_source == "container" and row.sha256 and row.size_bytes == len(data)
    # And the key never leaves the server: nothing the candidate is sent names where the recording is.
    for text in (str(done), str(await read(client, draft["id"]))):
        assert row.storage_key not in text and "storage" not in text and "http" not in text


async def test_a_recording_is_what_its_bytes_are_and_within_the_limits(
    client: AsyncClient, guided: LocalMediaStorage, draft: dict[str, Any]
) -> None:
    data = webm(20_000, stated=True)
    for body, status, expected in (
        ({"content_type": "video/quicktime"}, 422, "unsupported_media"),
        ({"content_type": "image/png"}, 422, "unsupported_media"),
        ({"bytes": settings.media_max_audio_mb * 1024 * 1024 + 1}, 422, "media_too_large"),
        ({"duration_ms": settings.media_max_seconds * 1000 + 2000}, 422, "media_too_long"),
        ({"duration_ms": 400}, 422, "media_too_short"),
        ({"kind": "screen"}, 422, "validation_error"),
    ):
        refused = await announce(client, draft["id"], data, **body)
        assert (refused.status_code, code(refused)) == (status, expected), body
    assert await guided.keys() == []  # nothing was accepted, so nothing was kept

    # A file that says it is a recording and isn't: refused on its first bytes, and nothing of it stays.
    fake = b"\x89PNG\r\n\x1a\n" + b"\x00" * 4000
    media = (await announce(client, draft["id"], fake)).json()
    base = f"{API}/candidate/intake/{draft['id']}/media/{media['id']}"
    sniffed = await client.put(f"{base}/parts/0", content=fake)
    assert sniffed.status_code == 422 and code(sniffed) == "invalid_media"
    shown = (await read(client, draft["id"]))["media"][0]
    assert shown["status"] == "rejected" and shown["rejected_reason"]
    assert await guided.keys() == []
    assert code(await client.post(f"{base}/complete")) == "upload_closed"

    # A sound file sent as the picture, and a recording longer than it claimed to be.
    mismatch = await upload(client, draft["id"], "audio", data=mp4(20_000), content_type="audio/mp4")
    assert mismatch["status"] == "ready"  # MP4 sound is fine as sound
    long = webm(settings.media_max_seconds * 1000 + 60_000, stated=True)
    media = (await announce(client, draft["id"], long, duration_ms=30_000)).json()
    base = f"{API}/candidate/intake/{draft['id']}/media/{media['id']}"
    assert (await client.put(f"{base}/parts/0", content=long)).status_code == 200
    lied = await client.post(f"{base}/complete")
    assert lied.status_code == 422 and code(lied) == "media_too_long"
    # A recording whose container doesn't state its length keeps the length the recorder reported, and says so.
    unstated = await upload(client, draft["id"], "video", data=webm(20_000, stated=False), milliseconds=20_000)
    assert unstated["status"] == "ready" and unstated["duration_ms"] == 20_000


async def test_recording_again_replaces_the_first_and_cancelling_deletes_it(
    client: AsyncClient, guided: LocalMediaStorage, draft: dict[str, Any], sessions: async_sessionmaker[AsyncSession]
) -> None:
    first = await upload(client, draft["id"], "audio", milliseconds=10_000)
    second = await upload(client, draft["id"], "audio", milliseconds=12_000)
    shown = (await read(client, draft["id"]))["media"]
    assert [item["id"] for item in shown] == [second["id"]] and len(await guided.keys()) == 1
    gone = await client.get(f"{API}/candidate/media/{first['id']}")
    assert gone.status_code == 404 and code(gone) == "media_not_found"
    async with sessions() as session:
        rows = {str(row.id): row for row in await session.scalars(select(ApplicationMedia))}
    assert (rows[first["id"]].status, rows[first["id"]].deleted_reason) == ("deleted", "retake")

    # Cancelling an upload half-way removes the parts that had arrived.
    data = sized(30_000, PART + 100_000)
    media = (
        await client.post(
            f"{API}/candidate/intake/{draft['id']}/media",
            json={"kind": "video", "content_type": "video/webm", "bytes": len(data), "duration_ms": 30_000},
        )
    ).json()
    base = f"{API}/candidate/intake/{draft['id']}/media/{media['id']}"
    await client.put(f"{base}/parts/0", content=parts(data, PART)[0])
    assert len(await guided.keys()) == 2
    assert (await client.delete(base)).status_code == 204
    assert len(await guided.keys()) == 1 and (await client.delete(base)).status_code == 404
    assert (await client.delete(f"{API}/candidate/intake/{draft['id']}/media/{second['id']}")).status_code == 204
    assert await guided.keys() == [] and (await read(client, draft["id"]))["media"] == []


async def test_a_candidate_plays_back_their_own_recording_and_nobody_elses(
    client: AsyncClient, anonymous: AsyncClient, guided: LocalMediaStorage, draft: dict[str, Any],
    sessions: async_sessionmaker[AsyncSession],
) -> None:  # fmt: skip
    data = webm(20_000, stated=True, filler=5000)
    media = await upload(client, draft["id"], "video", data=data)
    path = f"{API}/candidate/media/{media['id']}"

    whole = await client.get(path)
    assert whole.status_code == 200 and whole.content == data
    assert whole.headers["content-type"] == "video/webm" and whole.headers["accept-ranges"] == "bytes"
    assert whole.headers["cache-control"] == "no-store, private"  # never kept by a browser or a proxy
    assert whole.headers["x-content-type-options"] == "nosniff" and whole.headers["content-disposition"] == "inline"

    part = await client.get(path, headers={"Range": "bytes=100-199"})
    assert part.status_code == 206 and part.content == data[100:200]
    assert part.headers["content-range"] == f"bytes 100-199/{len(data)}"
    tail = await client.get(path, headers={"Range": "bytes=-50"})
    assert tail.status_code == 206 and tail.content == data[-50:]
    rest = await client.get(path, headers={"Range": f"bytes={len(data) - 10}-"})
    assert rest.status_code == 206 and rest.content == data[-10:]
    for bad in (f"bytes={len(data)}-", "bytes=9-3", "bytes=-", "items=0-5", "bytes=0-1,5-9"):
        refused = await client.get(path, headers={"Range": bad})
        assert refused.status_code == 416 and code(refused) == "range_not_satisfiable", bad

    # The website is another origin: its page may ask by Range, and may see where each range sits, or it could
    # never tell when it has read the whole recording. Nothing else about the response is exposed to it.
    website = settings.allowed_origins[0]
    asked = await client.options(
        path,
        headers={
            "Origin": website,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,range",
        },
    )
    assert asked.status_code == 200 and "range" in asked.headers["access-control-allow-headers"].lower()
    across = await client.get(path, headers={"Range": "bytes=0-9", "Origin": website})
    assert across.headers["access-control-allow-origin"] == website
    assert across.headers["access-control-expose-headers"] == "Content-Range"
    elsewhere = await client.get(path, headers={"Range": "bytes=0-9", "Origin": "https://elsewhere.example"})
    assert "access-control-allow-origin" not in elsewhere.headers

    james = await link(sessions, "james.park@example.com")
    assert (await anonymous.get(path, headers=james)).status_code == 404
    assert (await anonymous.get(path)).status_code == 401
    # No link opens it: the address alone, or with anything in the query string, is nothing without the sign-in.
    assert (await anonymous.get(f"{path}?token=anything&download=1")).status_code == 401


async def test_an_upload_that_cannot_be_kept_says_so_and_is_limited(
    client: AsyncClient, guided: LocalMediaStorage, draft: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    data = webm(20_000, stated=True)
    media = (await announce(client, draft["id"], data)).json()

    async def broken(key: str, index: int, body: bytes) -> None:
        raise MediaStorageError("The recording store didn't answer (ConnectTimeout).")

    with monkeypatch.context() as patch:
        patch.setattr(guided, "write_part", broken)
        failed = await client.put(f"{API}/candidate/intake/{draft['id']}/media/{media['id']}/parts/0", content=data)
        assert failed.status_code == 503 and code(failed) == "upload_retry"  # the page sends the part again
    assert (await read(client, draft["id"]))["media"][0]["parts"] == 0
    sent = await client.put(f"{API}/candidate/intake/{draft['id']}/media/{media['id']}/parts/0", content=data)
    assert sent.status_code == 200 and sent.json()["parts"] == 1

    # With nowhere to keep a recording, none is accepted; typing still works.
    app.dependency_overrides[get_media_storage] = lambda: None
    nowhere = await announce(client, draft["id"], data)
    assert nowhere.status_code == 503 and code(nowhere) == "media_storage_unavailable"
    app.dependency_overrides[get_media_storage] = lambda: guided

    # Thirty new uploads in an hour is a script, not a person re-recording.
    for _ in range(28):
        assert (await announce(client, draft["id"], data)).status_code == 201
    limited = await announce(client, draft["id"], data)
    assert limited.status_code == 429 and code(limited) == "too_many_uploads"


def test_a_recording_is_never_kept_on_the_apis_own_disk_in_production(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    from app.core.config import Settings
    from app.integrations import media_storage

    local = {"video_applications_enabled": True, "media_storage": "local", "media_storage_dir": str(tmp_path)}
    development = {**local, "environment": "development", "railway_environment_name": None}
    assert Settings(_env_file=None, **development).guided_applications_on  # type: ignore[arg-type]
    # ENVIRONMENT=production, or a Railway environment named production with ENVIRONMENT left unset: either way the
    # folder is refused, the feature isn't offered and no store is handed out.
    railway = {"railway_environment_name": "production"}
    for production in ({"environment": "production"}, railway):
        assert not Settings(_env_file=None, **{**development, **production}).guided_applications_on  # type: ignore[arg-type]
        for name, value in {**development, **production}.items():
            monkeypatch.setattr(media_storage.settings, name, value)
        assert media_storage._configured.__wrapped__() is None
    assert list(tmp_path.iterdir()) == []


async def test_a_key_can_only_ever_name_a_recording(tmp_path: Any) -> None:
    store = LocalMediaStorage(tmp_path)
    for key in ("../../etc/passwd", "a/b", "/abs", "..\\..\\secrets", "0" * 36 + "/" + "0" * 36 + "/../x", ""):
        with pytest.raises(MediaStorageError):
            await store.write_part(key, 0, b"x")
        with pytest.raises(MediaStorageError):
            await store.read(key)
    assert list(tmp_path.iterdir()) == []
