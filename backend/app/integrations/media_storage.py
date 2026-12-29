"""Private storage for application recordings.

Nothing here is ever addressable from a browser. A recording is written in parts as it arrives, joined into one
object when the upload completes, and read back only by the API, which decides on every request whether the caller
may have it (services/intake/access.py). There are no public objects, no signed links and no thumbnails.

Two stores, one interface:

    local     a folder on this machine: development, the tests and the e2e run. Never used in production, where the
              API's disk does not survive a deploy.
    supabase  a private Supabase Storage bucket, reached with the project's secret key from the backend only. The
              key never leaves the backend, and no object is ever made public or signed. A recording is kept there
              as the parts it arrived in, with a small index of them (see SupabaseMediaStorage for why).

A key is "<candidate id>/<media id>": two UUIDs and nothing else, checked before any path or URL is built from it,
so a key can never name a file outside the store.
"""

import asyncio
import json
import logging
import re
import shutil
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Protocol

import httpx
from fastapi import Depends

from app.core.config import settings

logger = logging.getLogger(__name__)

_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
KEY = re.compile(rf"^{_UUID}/{_UUID}$")
MAX_PARTS = 2000
MAX_LISTED = 500_000  # entries in one listing before the sweep gives up rather than run for ever


class MediaStorageError(Exception):
    """The store couldn't do it. str(error) is safe to log: it never carries a key, a URL or a response body."""


def check_key(key: str) -> str:
    if not KEY.fullmatch(key):
        raise MediaStorageError("That isn't a recording this store keeps.")
    return key


def _part(index: int) -> str:
    if not 0 <= index < MAX_PARTS:
        raise MediaStorageError("The upload has too many parts.")
    return f".part-{index:05d}"


class MediaStorage(Protocol):
    name: str

    async def write_part(self, key: str, index: int, data: bytes) -> None:
        """Keep one part of an upload. Writing the same part again replaces it."""
        ...

    async def assemble(self, key: str, parts: int) -> bytes:
        """Every part 0..parts-1 has arrived: make them the recording, and return it whole. Asking again for a
        recording already made returns it again."""
        ...

    async def read(self, key: str, start: int = 0, end: int | None = None) -> bytes:
        """Bytes [start, end) of the recording (to its end when `end` is None)."""
        ...

    async def delete(self, key: str, parts: int = 0) -> None:
        """Remove the recording and any parts still kept for it. Something already gone is fine."""
        ...

    async def keys(self) -> list[str]:
        """Every key the store holds anything for (a recording or leftover parts), for the orphan sweep."""
        ...


class LocalMediaStorage:
    """Recordings in a folder: <root>/<candidate id>/<media id> and, while uploading, its .part-NNNNN files."""

    name = "local"

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root).resolve()

    def _path(self, key: str, suffix: str = "") -> Path:
        candidate, media = check_key(key).split("/")
        return self.root / candidate / f"{media}{suffix}"

    async def write_part(self, key: str, index: int, data: bytes) -> None:
        path = self._path(key, _part(index))

        def write() -> None:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)

        await asyncio.to_thread(write)

    async def assemble(self, key: str, parts: int) -> bytes:
        target = self._path(key)
        sources = [self._path(key, _part(index)) for index in range(parts)]

        def join() -> bytes:
            if target.is_file() and not any(source.is_file() for source in sources):
                return target.read_bytes()  # already joined, by an earlier request that didn't get to say so
            if not sources or any(not source.is_file() for source in sources):
                raise MediaStorageError("Part of the upload is missing.")
            temporary = target.with_suffix(".assembling")
            with temporary.open("wb") as out:
                for source in sources:
                    with source.open("rb") as part:
                        shutil.copyfileobj(part, out)
            temporary.replace(target)
            for source in sources:
                source.unlink(missing_ok=True)
            return target.read_bytes()

        return await asyncio.to_thread(join)

    async def read(self, key: str, start: int = 0, end: int | None = None) -> bytes:
        path = self._path(key)

        def load() -> bytes:
            try:
                with path.open("rb") as handle:
                    handle.seek(max(0, start))
                    return handle.read() if end is None else handle.read(max(0, end - start))
            except FileNotFoundError:
                raise MediaStorageError("The recording isn't in the store.") from None

        return await asyncio.to_thread(load)

    async def delete(self, key: str, parts: int = 0) -> None:
        path = self._path(key)

        def remove() -> None:
            path.unlink(missing_ok=True)
            path.with_suffix(".assembling").unlink(missing_ok=True)
            if path.parent.is_dir():
                for leftover in path.parent.glob(f"{path.name}.part-*"):
                    leftover.unlink(missing_ok=True)
                if not any(path.parent.iterdir()):
                    path.parent.rmdir()

        await asyncio.to_thread(remove)

    async def keys(self) -> list[str]:
        def scan() -> list[str]:
            found: set[str] = set()
            if not self.root.is_dir():
                return []
            for folder in self.root.iterdir():
                if not folder.is_dir():
                    continue
                for item in folder.iterdir():
                    key = f"{folder.name}/{item.name.split('.')[0]}"
                    if KEY.fullmatch(key):
                        found.add(key)
            return sorted(found)

        return await asyncio.to_thread(scan)


class SupabaseMediaStorage:
    """Recordings in a private Supabase Storage bucket, through its REST API with the project's secret key.

    A recording is kept as the parts it arrived in (a couple of megabytes each) and a small index of their sizes,
    and is read back part by part. Supabase describes its standard upload as suited to files up to 6 MB, a project
    has a file size limit of its own, and ranged downloads from the REST API aren't documented: kept this way,
    nothing here depends on any of the three.

        <candidate id>/<media id>.part-00000 ...   the parts, as uploaded
        <candidate id>/<media id>                  the index: {"v": 1, "sizes": [bytes of each part]}

    The requests are the ones Supabase documents (docs/video-applications.md lists each with its source and the
    date it was read). They have not been run against a live project yet; the tests run them against a stand-in.
    """

    name = "supabase"

    def __init__(
        self,
        url: str,
        secret_key: str,
        bucket: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout: float = 60.0,
    ) -> None:
        self._base = f"{url.rstrip('/')}/storage/v1"
        self._secret_key = secret_key
        self._bucket = bucket
        self._transport = transport
        self._timeout = timeout

    def _headers(self) -> dict[str, str]:
        headers = {"apikey": self._secret_key}
        # As for Supabase Auth (integrations/supabase_admin.py): a legacy service_role key is a JWT and also goes
        # in Authorization; the newer sb_secret_ keys are sent as apikey only.
        if self._secret_key.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {self._secret_key}"
        return headers

    async def _send(self, method: str, path: str, **kwargs: object) -> httpx.Response:
        headers = {**self._headers(), **kwargs.pop("headers", {})}  # type: ignore[dict-item]
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=self._timeout) as client:
                return await client.request(method, f"{self._base}{path}", headers=headers, **kwargs)  # type: ignore[arg-type]
        except httpx.HTTPError as error:
            # Only the kind of failure: an httpx error's text can carry the URL.
            raise MediaStorageError(f"The recording store didn't answer ({type(error).__name__}).") from None

    async def _put(self, name: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        response = await self._send(
            "POST",
            f"/object/{self._bucket}/{name}",
            content=data,
            headers={"content-type": content_type, "x-upsert": "true"},  # a part sent again replaces the first
        )
        if response.status_code >= 300:
            raise MediaStorageError(f"The recording store refused the upload (HTTP {response.status_code}).")

    async def _get(self, name: str) -> bytes:
        response = await self._send("GET", f"/object/authenticated/{self._bucket}/{name}")
        # The reference only says "4XX" for a read that fails. 400 and 404 are taken to mean the object isn't
        # there; anything else (a refused key, say) is reported as it is.
        if response.status_code in (400, 404):
            raise MediaStorageError("The recording isn't in the store.")
        if response.status_code >= 300:
            raise MediaStorageError(f"The recording store refused the read (HTTP {response.status_code}).")
        return response.content

    async def _remove(self, names: list[str]) -> None:
        if not names:
            return
        response = await self._send("DELETE", f"/object/{self._bucket}", json={"prefixes": names})
        if response.status_code >= 300 and response.status_code != 404:
            raise MediaStorageError(f"The recording store refused the deletion (HTTP {response.status_code}).")

    async def write_part(self, key: str, index: int, data: bytes) -> None:
        await self._put(check_key(key) + _part(index), data)

    async def assemble(self, key: str, parts: int) -> bytes:
        check_key(key)
        if not 1 <= parts <= MAX_PARTS:
            raise MediaStorageError("Part of the upload is missing.")
        pieces = [await self._get(key + _part(index)) for index in range(parts)]
        index = json.dumps({"v": 1, "sizes": [len(piece) for piece in pieces]}).encode()
        await self._put(key, index, "application/json")
        return b"".join(pieces)

    async def _sizes(self, key: str) -> list[int]:
        """The size of each part, from the recording's index."""
        raw = await self._get(key)
        try:
            sizes = json.loads(raw)["sizes"]
        except (ValueError, KeyError, TypeError):
            sizes = None
        if (
            not isinstance(sizes, list)
            or not 1 <= len(sizes) <= MAX_PARTS
            or not all(isinstance(size, int) and not isinstance(size, bool) and size >= 0 for size in sizes)
        ):
            raise MediaStorageError("The recording's index can't be read.")
        return sizes

    async def read(self, key: str, start: int = 0, end: int | None = None) -> bytes:
        sizes = await self._sizes(check_key(key))
        start = max(0, start)
        end = sum(sizes) if end is None else min(end, sum(sizes))
        wanted: list[bytes] = []
        offset = 0
        for index, size in enumerate(sizes):
            if offset < end and start < offset + size:
                piece = await self._get(key + _part(index))
                if len(piece) != size:
                    raise MediaStorageError("Part of the recording isn't what was stored.")
                wanted.append(piece[max(0, start - offset) : end - offset])
            offset += size
        return b"".join(wanted)

    async def delete(self, key: str, parts: int = 0) -> None:
        check_key(key)
        await self._remove([key, *(key + _part(index) for index in range(min(parts, MAX_PARTS)))])

    async def _list(self, prefix: str) -> list[dict[str, object]]:
        entries: list[dict[str, object]] = []
        while True:
            response = await self._send(
                "POST", f"/object/list/{self._bucket}", json={"prefix": prefix, "limit": 1000, "offset": len(entries)}
            )
            if response.status_code >= 300:
                raise MediaStorageError(f"The recording store refused the listing (HTTP {response.status_code}).")
            page = response.json()
            if not isinstance(page, list):
                raise MediaStorageError("The recording store's listing can't be read.")
            if not page:  # an empty page is the end, whatever page size the store really uses
                return entries
            entries += [entry for entry in page if isinstance(entry, dict)]
            if len(entries) > MAX_LISTED:
                raise MediaStorageError("The recording store lists more than can be checked at once.")

    async def keys(self) -> list[str]:
        found: set[str] = set()
        for folder in await self._list(""):
            name = str(folder.get("name", ""))
            if not re.fullmatch(_UUID, name):
                continue  # not a candidate's folder: nothing of ours
            for item in await self._list(f"{name}/"):
                key = f"{name}/{str(item.get('name', '')).split('.')[0]}"
                if KEY.fullmatch(key):
                    found.add(key)
        return sorted(found)

    async def ensure_bucket(self) -> str:
        """Create the bucket, private, if it isn't there, and refuse a public one. Returns what it found."""
        response = await self._send("GET", f"/bucket/{self._bucket}")
        if response.status_code == 200:
            if response.json().get("public") is not False:
                raise MediaStorageError("The bucket is public. Recordings are only ever kept in a private bucket.")
            return "exists"
        if response.status_code not in (400, 404):  # anything but "no such bucket" (taken to be 400 or 404)
            raise MediaStorageError(f"The recording store refused the bucket check (HTTP {response.status_code}).")
        response = await self._send("POST", "/bucket", json={"id": self._bucket, "name": self._bucket, "public": False})
        if response.status_code >= 300:
            raise MediaStorageError(f"The recording store refused to create the bucket (HTTP {response.status_code}).")
        return "created"


@lru_cache
def _configured() -> MediaStorage | None:
    if settings.media_storage == "supabase":
        if not (settings.supabase_url and settings.supabase_secret_key):
            return None
        return SupabaseMediaStorage(
            settings.supabase_url, settings.supabase_secret_key.get_secret_value(), settings.media_bucket
        )
    if settings.hosted_production:
        return None  # the API's own disk is not somewhere to keep a recording (nor is a Railway production's)
    return LocalMediaStorage(settings.media_storage_dir)


def get_media_storage() -> MediaStorage | None:
    """The store recordings go to, or None when none is configured (then guided applications aren't offered)."""
    return _configured()


MediaStorageDep = Annotated[MediaStorage | None, Depends(get_media_storage)]
