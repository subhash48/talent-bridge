"""The private recording stores (integrations/media_storage.py): the folder used locally and the Supabase Storage
bucket, held to one contract. The Supabase one runs against a stand-in (tests/storage_support.py), never a real
project: these tests show the adapter does what it should with the API as documented, not that Supabase accepts
it. That check is still to be made with a real project.
"""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.integrations.media_storage import (
    LocalMediaStorage,
    MediaStorage,
    MediaStorageError,
    SupabaseMediaStorage,
    get_media_storage,
)
from app.main import app
from app.models import ApplicationMedia
from tests.conftest import API
from tests.intake_support import ALEX, open_job, read, save, share_recording, start, submit, upload
from tests.media_support import parts, webm
from tests.storage_support import BASE, FakeSupabaseStorage

PIECES = (b"first-part", b"second-prt", b"end")  # two full parts and a short last one
WHOLE = b"".join(PIECES)


def key() -> str:
    return f"{uuid.uuid4()}/{uuid.uuid4()}"


def supabase(fake: FakeSupabaseStorage) -> SupabaseMediaStorage:
    return SupabaseMediaStorage(BASE, fake.key, fake.bucket, transport=fake.transport())


@pytest.fixture
def fake() -> FakeSupabaseStorage:
    return FakeSupabaseStorage()


@pytest.fixture(params=["local", "supabase"])
def store(request: pytest.FixtureRequest, tmp_path: Path, fake: FakeSupabaseStorage) -> MediaStorage:
    return LocalMediaStorage(tmp_path) if request.param == "local" else supabase(fake)


async def put(store: MediaStorage, name: str, pieces: tuple[bytes, ...] = PIECES) -> None:
    for index, piece in enumerate(pieces):
        await store.write_part(name, index, piece)


# --- one contract, both stores ---------------------------------------------------------------------------------


async def test_a_recording_goes_in_as_parts_and_comes_back_whole_or_in_any_range(store: MediaStorage) -> None:
    name = key()
    await put(store, name)
    assert await store.assemble(name, len(PIECES)) == WHOLE
    assert await store.read(name) == WHOLE
    for start_at, end_at in ((0, 1), (0, 10), (3, 9), (9, 11), (8, 23), (10, 20), (19, 23), (22, 23), (0, 23)):
        assert await store.read(name, start_at, end_at) == WHOLE[start_at:end_at], (start_at, end_at)
    assert await store.read(name, 4) == WHOLE[4:] and await store.read(name, 21) == WHOLE[21:]
    assert await store.read(name, 15, 999) == WHOLE[15:]  # a range past the end stops at the end
    assert await store.read(name, len(WHOLE)) == b""
    # Asked again (the first answer was lost on the way), the same recording comes back.
    assert await store.assemble(name, len(PIECES)) == WHOLE


async def test_a_part_sent_again_replaces_the_first_and_a_missing_part_is_an_error(store: MediaStorage) -> None:
    name = key()
    await store.write_part(name, 0, b"interrupt")
    await store.write_part(name, 0, PIECES[0])
    await store.write_part(name, 1, PIECES[1])
    with pytest.raises(MediaStorageError, match="store|missing"):
        await store.assemble(name, 3)  # the third never arrived
    with pytest.raises(MediaStorageError):
        await store.read(name)  # and nothing half-made can be read
    with pytest.raises(MediaStorageError):
        await store.assemble(name, 0)
    await store.write_part(name, 2, PIECES[2])
    assert await store.assemble(name, 3) == WHOLE


async def test_deleting_removes_every_trace_and_the_store_lists_only_what_it_holds(store: MediaStorage) -> None:
    ready, uploading = sorted((key(), key()))
    await put(store, ready)
    await store.assemble(ready, len(PIECES))
    await store.write_part(uploading, 0, b"only the first part so far")
    assert await store.keys() == [ready, uploading]  # a recording, and one still arriving

    await store.delete(ready, len(PIECES))
    assert await store.keys() == [uploading]
    with pytest.raises(MediaStorageError):
        await store.read(ready)
    await store.delete(ready, len(PIECES))  # already gone: fine
    await store.delete(uploading, 4)  # more parts named than ever arrived: fine
    assert await store.keys() == []
    await store.delete(key(), 3)  # never there at all


@pytest.mark.parametrize(
    "bad", ["../../etc/passwd", "a/b", "/abs", "..\\..\\secrets", "", f"{uuid.uuid4()}/{uuid.uuid4()}/x"]
)
async def test_a_key_is_two_ids_or_nothing_is_touched(store: MediaStorage, fake: FakeSupabaseStorage, bad: str) -> None:
    for attempt in (
        lambda: store.write_part(bad, 0, b"x"),
        lambda: store.assemble(bad, 1),
        lambda: store.read(bad),
        lambda: store.delete(bad, 1),
    ):
        with pytest.raises(MediaStorageError):
            await attempt()
    assert fake.requests == [] and await store.keys() == []
    with pytest.raises(MediaStorageError):
        await store.write_part(key(), 2000, b"x")  # more parts than a recording can have


# --- the Supabase store ----------------------------------------------------------------------------------------


async def test_supabase_is_only_ever_asked_for_private_documented_things(fake: FakeSupabaseStorage) -> None:
    store = supabase(fake)
    name = key()
    await put(store, name)
    await store.assemble(name, len(PIECES))
    await store.read(name, 3, 15)
    await store.keys()
    await store.delete(name, len(PIECES))

    assert fake.unexpected == []  # nothing public, nothing signed, no query string, no ranged read
    seen = {f"{request.method} {request.url.path.replace(name, '<key>')}" for request in fake.requests}
    assert seen == {
        "POST /storage/v1/object/application-media/<key>.part-00000",
        "POST /storage/v1/object/application-media/<key>.part-00001",
        "POST /storage/v1/object/application-media/<key>.part-00002",
        "POST /storage/v1/object/application-media/<key>",  # the index of the parts
        "GET /storage/v1/object/authenticated/application-media/<key>.part-00000",
        "GET /storage/v1/object/authenticated/application-media/<key>.part-00001",
        "GET /storage/v1/object/authenticated/application-media/<key>.part-00002",
        "GET /storage/v1/object/authenticated/application-media/<key>",
        "POST /storage/v1/object/list/application-media",
        "DELETE /storage/v1/object/application-media",
    }
    # A recording is never sent as one large upload: what goes up is a part, or the small index.
    sent = [request.content for request in fake.uploads()]
    assert sorted(sent) == sorted([*PIECES, b'{"v": 1, "sizes": [10, 10, 3]}']) and WHOLE not in sent
    assert all(request.headers["x-upsert"] == "true" for request in fake.uploads())
    assert fake.objects == {}


async def test_the_key_goes_in_the_header_supabase_documents_for_its_kind() -> None:
    newer = FakeSupabaseStorage(key="sb_secret_for_tests_only")
    await supabase(newer).write_part(key(), 0, b"x")
    assert "authorization" not in newer.requests[0].headers  # an sb_secret_ key is sent as apikey only
    legacy = FakeSupabaseStorage(key="eyJhbGciOiJIUzI1NiJ9.for-tests.only")
    await supabase(legacy).write_part(key(), 0, b"x")
    assert legacy.requests[0].headers["authorization"] == f"Bearer {legacy.key}"
    assert legacy.requests[0].headers["apikey"] == legacy.key
    assert all(legacy.key not in str(request.url) and newer.key not in str(request.url) for request in legacy.requests)


async def test_a_failure_says_what_kind_and_never_where_or_with_what_key(fake: FakeSupabaseStorage) -> None:
    store = supabase(fake)
    name = key()
    fake.down = True
    for attempt in (lambda: store.write_part(name, 0, b"x"), lambda: store.read(name), lambda: store.keys()):
        with pytest.raises(MediaStorageError) as raised:
            await attempt()
        said = str(raised.value)
        assert said == "The recording store didn't answer (ConnectError)."
        assert fake.key not in said and "supabase.co" not in said and name not in said
        assert raised.value.__cause__ is None and raised.value.__suppress_context__  # nor in a traceback's chain
    fake.down = False

    refused = SupabaseMediaStorage(BASE, "sb_secret_wrong", fake.bucket, transport=fake.transport())
    with pytest.raises(MediaStorageError, match=r"refused the upload \(HTTP 401\)"):
        await refused.write_part(name, 0, b"x")
    with pytest.raises(MediaStorageError, match=r"refused the read \(HTTP 401\)"):
        await refused.read(name)
    with pytest.raises(MediaStorageError, match=r"refused the listing \(HTTP 401\)"):
        await refused.keys()
    with pytest.raises(MediaStorageError, match=r"refused the deletion \(HTTP 401\)"):
        await refused.delete(name, 1)


@pytest.mark.parametrize("missing", [400, 404])
async def test_what_is_not_there_is_not_there_whichever_way_supabase_says_so(missing: int) -> None:
    fake = FakeSupabaseStorage(missing=missing)
    with pytest.raises(MediaStorageError, match="isn't in the store"):
        await supabase(fake).read(key())


@pytest.mark.parametrize(
    "index",
    [b"not json", b"{}", b'{"sizes": []}', b'{"sizes": ["10"]}', b'{"sizes": [-1]}', b'{"sizes": [true]}', b"[10, 3]"],
)
async def test_a_damaged_index_is_an_error_and_never_a_guess(fake: FakeSupabaseStorage, index: bytes) -> None:
    store = supabase(fake)
    name = key()
    await put(store, name)
    await store.assemble(name, len(PIECES))
    fake.objects[name] = index
    with pytest.raises(MediaStorageError, match="index can't be read"):
        await store.read(name)


async def test_a_part_that_changed_size_since_it_was_stored_is_an_error(fake: FakeSupabaseStorage) -> None:
    store = supabase(fake)
    name = key()
    await put(store, name)
    await store.assemble(name, len(PIECES))
    assert json.loads(fake.objects[name]) == {"v": 1, "sizes": [10, 10, 3]}
    fake.objects[f"{name}.part-00001"] = b"short"
    assert await store.read(name, 0, 10) == PIECES[0]  # a range that doesn't touch it is still right
    with pytest.raises(MediaStorageError, match="isn't what was stored"):
        await store.read(name)


async def test_listing_reads_every_page_whatever_size_the_pages_really_are() -> None:
    fake = FakeSupabaseStorage(page=2)  # the reference doesn't state a page size, so none is relied on
    store = supabase(fake)
    names = sorted(key() for _ in range(7))
    for name in names:
        await put(store, name)
    fake.objects["stray-file-at-the-root"] = b"x"
    fake.objects[f"{uuid.uuid4()}/not-a-recording.txt"] = b"x"
    assert await store.keys() == names


async def test_the_bucket_is_made_private_and_a_public_one_is_refused() -> None:
    there = FakeSupabaseStorage()
    assert await supabase(there).ensure_bucket() == "exists"
    assert [request.method for request in there.requests] == ["GET"]

    absent = FakeSupabaseStorage(exists=False)
    assert await supabase(absent).ensure_bucket() == "created"
    assert absent.buckets == {"application-media": False}
    created = json.loads(absent.requests[-1].content)
    assert created == {"id": "application-media", "name": "application-media", "public": False}

    public = FakeSupabaseStorage(public=True)
    with pytest.raises(MediaStorageError, match="bucket is public"):
        await supabase(public).ensure_bucket()

    locked = FakeSupabaseStorage(exists=False)
    wrong = SupabaseMediaStorage(BASE, "sb_secret_wrong", locked.bucket, transport=locked.transport())
    with pytest.raises(MediaStorageError, match=r"refused the bucket check \(HTTP 401\)"):
        await wrong.ensure_bucket()
    assert locked.buckets == {} and [request.method for request in locked.requests] == ["GET"]  # and didn't go on


# --- the whole way, with recordings kept in the Supabase store -------------------------------------------------


async def test_an_application_is_recorded_reviewed_and_played_with_recordings_in_the_bucket(
    client: AsyncClient, guided: LocalMediaStorage, sessions: async_sessionmaker[AsyncSession]
) -> None:
    fake = FakeSupabaseStorage()
    bucket = supabase(fake)
    app.dependency_overrides[get_media_storage] = lambda: bucket
    part = 2 * 1024 * 1024
    data = webm(42_000, stated=True, filler=(2 * part + 200_000) // 85)  # three parts, the last one short
    assert len(parts(data, part)) == 3

    job_id = await open_job(client)
    draft = await start(client, job_id, "video")
    video = await upload(client, draft["id"], "video", data=data, milliseconds=42_000)
    assert (video["status"], video["received_bytes"]) == ("ready", len(data))
    await upload(client, draft["id"], "audio")
    own: Any = await client.get(
        f"{API}/candidate/media/{video['id']}", headers={"Range": f"bytes={part - 5}-{part + 4}"}
    )
    assert own.status_code == 206 and own.content == data[part - 5 : part + 5]  # across two parts
    await save(client, await read(client, draft["id"]), answer_text="I added a cache in front of the ledger service.")
    application_id = (await submit(client, draft["id"]))["application_id"]

    path = f"{API}/applications/{application_id}/recording"
    assert (await client.get(path, headers=ALEX)).status_code == 403  # the same gate, whatever the store
    await share_recording(client, application_id)
    played = await client.get(path, headers={**ALEX, "Range": "bytes=0-99"})
    assert played.status_code == 206 and played.content == data[:100]
    assert played.headers["content-range"] == f"bytes 0-99/{len(data)}"

    assert await guided.keys() == [] and fake.unexpected == []  # nothing went to the local folder, nothing odd asked
    async with sessions() as session:
        keys = sorted(await session.scalars(select(ApplicationMedia.storage_key)))
    assert await bucket.keys() == keys
    withdrawn = await client.post(f"{API}/candidate/applications/{application_id}/withdraw")
    assert withdrawn.status_code == 200 and fake.objects == {}  # withdrawing removes every part and the index
