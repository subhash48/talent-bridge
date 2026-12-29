"""One request through the model router on the e2e stack, for router-journeys.mjs: the call the application flow
makes, from the command line, with made-up content. Prints what came back as one line of JSON.

    python route_ai.py structured --key KEY [--feature application.extraction] [--system TEXT] [--prompt TEXT]
    python route_ai.py transcribe --key KEY [--bytes N]
    python route_ai.py speak --key KEY [--text TEXT]
    python route_ai.py existing [--text TEXT] [--user EMAIL]

The first three are the router's own contract. `existing` is one of the features Hirvello already had, a gig request
drafted from someone's words (services/gigs/drafts.py), asked the way the API asks it: through whatever AI_PROVIDER
selects. run.sh leaves that at mock (the rules answer); a journey that wants the router to answer starts this with
AI_PROVIDER=auto and AI_SPEND_CAP_USD in this process's environment only.

It reads the settings run.sh gives the backend, so it asks the stand-in (fake-ai.mjs) and writes the same ledger.
It refuses to run anywhere a provider's real address would answer: it can't spend money.
"""

import argparse
import asyncio
import json
import sys
from typing import Any
from urllib.parse import urlsplit

from app.core.config import settings
from app.core.database import dispose_engine, get_sessionmaker
from app.models import User
from app.services.ai.client import get_ai_provider
from app.services.ai.router import RouteContext, Task, get_model_router, registry
from app.services.ai.router.contract import Routed, Speech, Transcript
from app.services.gigs import drafts
from pydantic import BaseModel
from sqlalchemy import select

LOCAL = {"127.0.0.1", "localhost", "::1"}
# The two structured tasks Hirvello pays for: no account, no plan and nobody's credits are involved.
TASKS = {"application.extraction": Task.STRUCTURED_EXTRACTION, "application.clarification": Task.CLARIFICATION}


class Details(BaseModel):
    """What the made-up answer is read into."""

    title: str
    years: int | None = None


def stand_ins_only() -> str | None:
    """Why this may not run, or None: every provider with a key must answer from this machine."""
    if settings.hosted_production:
        return "This is production."
    for name in registry.PROVIDERS:
        if settings.ai_key(name) and urlsplit(settings.ai_base_url(name)).hostname not in LOCAL:
            return f"{name} would answer at its real address. This only runs against the stand-in."
    return None


def shown(routed: Routed[Any]) -> dict[str, Any]:
    value: Any = routed.value
    if isinstance(value, BaseModel):
        value = value.model_dump()
    elif isinstance(value, Transcript):
        value = {
            "text": value.text,
            "duration_ms": value.duration_ms,
            "language": value.language,
            "segments": [
                {"text": s.text, "start_ms": s.start_ms, "end_ms": s.end_ms, "words": len(s.words)}
                for s in value.segments
            ],
        }
    elif isinstance(value, Speech):
        value = {"content_type": value.content_type, "bytes": len(value.audio), "characters": value.characters}
    return {
        "ok": routed.ok,
        "source": routed.source,
        "provider": routed.provider,
        "model": routed.model,
        "code": routed.code,
        "reason": routed.reason,
        "value": value,
    }


async def run(args: argparse.Namespace) -> Routed[Any]:
    router = get_model_router()
    async with get_sessionmaker()() as session:
        if args.command == "transcribe":
            context = RouteContext(Task.TRANSCRIPTION, "application.transcription", args.key, subject="e2e:router")
            return await router.transcribe(session, context, audio=b"\x00" * args.bytes, content_type="audio/webm")
        if args.command == "speak":
            context = RouteContext(Task.SPEECH_OUTPUT, "application.speech", args.key, subject="e2e:router")
            return await router.speak(session, context, text=args.text)
        context = RouteContext(TASKS[args.feature], args.feature, args.key, subject="e2e:router")
        return await router.structured(session, context, system=args.system, prompt=args.prompt, schema=Details)


async def existing(args: argparse.Namespace) -> dict[str, Any]:
    """A gig request drafted for a seeded, made-up person: "ai" when a model's answer was used, "rules" when the
    offline rules answered (AI_PROVIDER=mock, or the model's answer was refused)."""
    provider = get_ai_provider()
    async with get_sessionmaker()() as session:
        user_id = await session.scalar(select(User.id).where(User.email == args.user))
        if user_id is None:
            raise SystemExit(f"No such person on this stack: {args.user}")
        drafted = await drafts.draft(session, provider, args.text, user_id)
        await session.commit()
    return {
        "feature": "gigs.draft",
        "ok": drafted.generator == "ai",
        "source": drafted.generator,
        "provider": provider.name,
        "value": drafted.fields.model_dump(mode="json"),
        "problems": drafted.problems,
    }


def parser() -> argparse.ArgumentParser:
    made = argparse.ArgumentParser(description="One request through the model router, against the e2e stand-in.")
    commands = made.add_subparsers(dest="command", required=True)
    structured = commands.add_parser("structured")
    structured.add_argument("--feature", default="application.extraction", choices=sorted(TASKS))
    structured.add_argument("--system", default="Read the made-up answer into the fields. It is a test.")
    structured.add_argument("--prompt", default="<answer>I was a shift lead for three years.</answer>")
    transcribe = commands.add_parser("transcribe")
    transcribe.add_argument("--bytes", type=int, default=2048)
    speak = commands.add_parser("speak")
    speak.add_argument("--text", default="Which shift did you lead?")
    for command in (structured, transcribe, speak):
        command.add_argument("--key", required=True, help="the request's idempotency key")
    drafted = commands.add_parser("existing")
    drafted.add_argument("--text", default="I need a website for my bakery, online, for $300.")
    drafted.add_argument("--user", default="sophia.martinez@example.com", help="a seeded person's address")
    return made


async def main() -> int:
    args = parser().parse_args()
    refused = stand_ins_only()
    if refused:
        print(refused, file=sys.stderr)
        return 2
    try:
        print(json.dumps(await existing(args) if args.command == "existing" else shown(await run(args))))
    finally:
        await dispose_engine()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
