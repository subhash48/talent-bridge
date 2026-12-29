"""A stand-in for the part of Supabase Storage's REST API that the recording store uses, for tests.

It answers the way Supabase's documentation says the real service does, as read on 2026-12-28
(supabase.com/docs/reference/self-hosting-storage and /docs/guides/storage/uploads/standard-uploads):

    POST   /storage/v1/object/{bucket}/{path}                 upload; a path that exists is refused with HTTP 400
                                                              (statusCode "409") unless x-upsert is "true"
    GET    /storage/v1/object/authenticated/{bucket}/{path}   read from a private bucket
    DELETE /storage/v1/object/{bucket}                        body {"prefixes": [paths]}
    POST   /storage/v1/object/list/{bucket}                   body {"prefix", "limit", "offset"}
    GET    /storage/v1/bucket/{id}                            has a boolean "public"
    POST   /storage/v1/bucket                                 body {"id", "name", "public"}

Where the documentation is silent this file states its assumption in a comment, and the adapter is written not to
depend on it. Passing here is not a run against Supabase: that is still to be done with a real project
(docs/video-applications.md, "Before going live").

Anything else (a public object, a signed link, a ranged read) is not served at all, and is kept in `unexpected` so
a test can show the adapter never asked for it.
"""

import json
from typing import Any

import httpx

BASE = "https://project-ref.supabase.co"
ROOT = "/storage/v1"


class FakeSupabaseStorage:
    def __init__(
        self,
        key: str = "sb_secret_for_tests_only",
        bucket: str = "application-media",
        *,
        exists: bool = True,
        public: bool = False,
        page: int = 1000,
        missing: int = 404,
    ) -> None:
        self.key = key
        self.bucket = bucket
        self.buckets: dict[str, bool] = {bucket: public} if exists else {}
        self.objects: dict[str, bytes] = {}
        self.page = page  # the most entries one listing returns, whatever limit was asked for
        self.missing = missing  # the reference says only "4XX" for a read that fails
        self.requests: list[httpx.Request] = []
        self.unexpected: list[str] = []
        self.down = False

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self)

    def uploads(self) -> list[httpx.Request]:
        return [
            request for request in self.requests if request.method == "POST" and "/object/list/" not in request.url.path
        ]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError(
                f"All connection attempts failed for {request.url} with {self.key}", request=request
            )
        self.requests.append(request)
        if request.headers.get("apikey") != self.key:
            return httpx.Response(401, json={"statusCode": "401", "error": "Unauthorized", "message": "Invalid key"})
        path = request.url.path
        if not path.startswith(ROOT) or request.url.query or "range" in request.headers:
            return self._unexpected(request)
        path = path[len(ROOT) :]
        own = f"/object/{self.bucket}"
        if request.method == "POST" and path.startswith(f"{own}/"):
            return self._upload(path[len(own) + 1 :], request)
        if request.method == "GET" and path.startswith(f"/object/authenticated/{self.bucket}/"):
            name = path[len(f"/object/authenticated/{self.bucket}/") :]
            if name not in self.objects:
                return httpx.Response(self.missing, json={"statusCode": "404", "error": "not_found"})
            return httpx.Response(200, content=self.objects[name])
        if request.method == "DELETE" and path == own:
            names = json.loads(request.content)["prefixes"]
            gone = [
                {"name": name, "bucket_id": self.bucket} for name in names if self.objects.pop(name, None) is not None
            ]
            return httpx.Response(200, json=gone)
        if request.method == "POST" and path == f"/object/list/{self.bucket}":
            return self._list(json.loads(request.content))
        if request.method == "GET" and path.startswith("/bucket/"):
            name = path[len("/bucket/") :]
            if name not in self.buckets:
                return httpx.Response(404, json={"statusCode": "404", "error": "Bucket not found"})
            return httpx.Response(200, json={"id": name, "name": name, "public": self.buckets[name]})
        if request.method == "POST" and path == "/bucket":
            body = json.loads(request.content)
            self.buckets[body["id"]] = bool(body.get("public"))
            return httpx.Response(200, json={"name": body["name"]})
        return self._unexpected(request)

    def _unexpected(self, request: httpx.Request) -> httpx.Response:
        self.unexpected.append(f"{request.method} {request.url.path}")
        return httpx.Response(404, json={"statusCode": "404", "error": "not_found"})

    def _upload(self, name: str, request: httpx.Request) -> httpx.Response:
        if name in self.objects and request.headers.get("x-upsert") != "true":
            return httpx.Response(
                400, json={"statusCode": "409", "error": "Duplicate", "message": "The resource already exists"}
            )
        self.objects[name] = request.content
        return httpx.Response(200, json={"Id": name, "Key": f"{self.bucket}/{name}"})

    def _list(self, body: dict[str, Any]) -> httpx.Response:
        """What is directly under a prefix. Assumed, as the reference doesn't say: a name is relative to the
        prefix, and a folder is an entry with no id."""
        prefix = body["prefix"]
        if prefix and not prefix.endswith("/"):
            prefix += "/"
        entries: dict[str, dict[str, Any]] = {}
        for name, data in sorted(self.objects.items()):
            if not name.startswith(prefix):
                continue
            head, _, rest = name[len(prefix) :].partition("/")
            entries.setdefault(
                head,
                {"name": head, "id": None, "metadata": None}
                if rest
                else {"name": head, "id": name, "metadata": {"size": len(data)}},
            )
        offset = int(body.get("offset") or 0)
        limit = min(int(body.get("limit") or 100), self.page)
        return httpx.Response(200, json=list(entries.values())[offset : offset + limit])
