"""The model router from the command line, for Hirvello's operators (docs/ai-router.md).

    python -m app.db.ai_router status        every provider: configured, missing or disabled; budgets; what each
                                             AI task would do now
    python -m app.db.ai_router registry      the model registry as a Markdown table: models, prices, sources, dates
    python -m app.db.ai_router simulate --feature FEATURE [--task TASK] [--input-characters N]
                                             [--max-output-tokens N] [--audio-seconds S] [--characters N]
                                             [--as-plan PLAN] [--synthetic]
                                             a dry run: the model a request of that size would go to, its projected
                                             cost, and why every other model was left out
    python -m app.db.ai_router live-test --provider NAME --max-usd CAP [--model MODEL] [--audio FILE]
                                             one provider: its connection, then one synthetic request for each
                                             thing it does. Records nothing.
    python -m app.db.ai_router evaluate --provider NAME --max-usd CAP [--model MODEL] [--task TASK]
                                             [--audio FILE --reference TEXT] [--no-record]
                                             measure a provider's models on the synthetic evaluation cases and
                                             record the scores the router routes by
    python -m app.db.ai_router sweep         close reservations a dead process left open (their hold counts as spent)

status, registry, simulate and sweep send nothing to any provider. live-test and evaluate do, and cost money when
the provider's real address answers, so both refuse to run there without --max-usd: before every request its
worst-case cost is compared with what is left of the cap, and the run stops rather than pass it. Both send only
made-up payloads (services/ai/router/evaluation.py), never anything about a person, and neither prints a model's
answer. What they spend isn't counted in AI_PLATFORM_BUDGET_USD or AI_SPEND_CAP_USD: --max-usd is their limit.

No command prints a key or any part of one. Every result says what answered: LIVE (the provider's own address) or
STAND-IN (its *_BASE_URL is overridden, which production ignores). A stand-in's result is never a live success.
"""

import argparse
import asyncio
import io
import math
import struct
import sys
import wave
from collections.abc import Callable
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.database import dispose_engine, get_sessionmaker
from app.core.errors import AppError
from app.models.base import utcnow
from app.schemas.ai_router import AIStatus, SimulationRead, SimulationRequest
from app.services.ai.router import console, costs, evaluation, ledger, registry, tasks
from app.services.ai.router.adapters import base
from app.services.ai.router.contract import Task
from app.services.ai.router.service import RoutingService

Out = Callable[[str], None]
AUDIO_TYPES = {
    ".wav": "audio/wav",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".mp3": "audio/mpeg",
    ".mp4": "audio/mp4",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
}
# What the live test asks each kind of model to do: one made-up case, marked by its shape.
PROBES = {
    "text": Task.STRUCTURED_EXTRACTION,
    "speech_to_text": Task.TRANSCRIPTION,
    "text_to_speech": Task.SPEECH_OUTPUT,
}
NO_CAP = (
    "Refused: {name} would answer at its real address, which costs money. Give a spend cap, for example --max-usd 0.05."
)
INDENT = " " * 30


def tone(seconds: float = 1.0, rate: int = 16_000) -> bytes:
    """A quiet 440 Hz tone as a WAV file: a recording with nobody in it, for the speech-to-text live test."""
    frames = b"".join(
        struct.pack("<h", round(3000 * math.sin(2 * math.pi * 440 * n / rate))) for n in range(int(seconds * rate))
    )
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(frames)
    return buffer.getvalue()


def cap_micros(text: str | None) -> int | None:
    """--max-usd as micros. Raises ValueError for anything that isn't a positive amount."""
    if text is None:
        return None
    try:
        value = Decimal(text)
    except InvalidOperation as exc:
        raise ValueError("--max-usd must be an amount in US dollars, for example 0.05.") from exc
    if not value.is_finite() or value <= 0:
        raise ValueError("--max-usd must be more than zero.")
    return costs.usd_to_micros(value)


def answers(service: RoutingService, provider: str) -> str:
    """LIVE, STAND-IN or FIXTURE, with the host that answers. Never the whole address: one could carry
    credentials."""
    address = urlsplit(service.config.ai_base_url(provider))
    host = f"{address.hostname or '?'}{f':{address.port}' if address.port else ''}"
    return f"{console.source_of(service, provider).upper()} ({host})"


def models(config: Settings, provider: str, kind: str, named: str | None) -> list[registry.ModelEntry]:
    """The provider's models of one kind: the one named, or the ones the router may choose."""
    found = [entry for entry in registry.entries(config) if entry.provider == provider and entry.kind == kind]
    if named is not None:
        return [entry for entry in found if entry.model == named]
    return [entry for entry in found if entry.enabled and not entry.pin_only]


def read_audio(path: str | None) -> tuple[bytes | None, str]:
    if path is None:
        return None, "audio/wav"
    file = Path(path)
    return file.read_bytes(), AUDIO_TYPES.get(file.suffix.lower(), "application/octet-stream")


def print_status(found: AIStatus, out: Out = print) -> None:
    out(f"AI_PROVIDER={found.ai_provider}: {found.ai_provider_meaning}")
    out(f"Registry {found.registry_version}, evaluation cases {found.evaluation_version}.")
    out("")
    for provider in found.providers:
        out(f"{provider.label:<18} {provider.state:<10} {provider.detail}")
        out(f"{INDENT}{provider.key_setting}: {', '.join(provider.capabilities).lower()}")
        if provider.paused:
            out(f"{INDENT}paused: {provider.paused}")
        if provider.last_error_at is not None:
            out(f"{INDENT}last error: {provider.last_error} ({provider.last_error_at:%Y-%m-%d %H:%M} UTC)")
        if provider.requests_this_month:
            spent = provider.cost_this_month.display
            out(f"{INDENT}this month: {provider.requests_this_month} requests, {spent}")
    out("")
    for budget in found.budgets:
        if budget.limit is not None and budget.spent is not None and budget.held is not None and budget.remaining:
            out(
                f"{budget.setting}: {budget.limit.display} a month; {budget.spent.display} spent, "
                f"{budget.held.display} held, {budget.remaining.display} left"
            )
        else:
            out(f"{budget.setting}: not set")
    out("")
    for route in found.tasks:
        where = route.chosen or f"nothing is sent: {route.reason}"
        out(f"{route.feature:<28} {route.task:<22} {route.payer:<9} {where}")
    for warning in found.warnings:
        out("")
        out(f"! {warning}")


def print_simulation(found: SimulationRead, out: Out = print) -> None:
    out(f"{found.feature} ({found.task}), by the {'contract' if found.path == 'contract' else 'existing features'}")
    out(found.payer_note)
    if found.chosen is not None:
        chosen = found.chosen
        out(
            f"Chosen:   {chosen.provider}:{chosen.model} ({chosen.model_class}); expected {chosen.expected.display}, "
            f"worst case {chosen.worst_case.display} an attempt, {chosen.hold.display} held"
        )
    else:
        out(f"Nothing would be sent ({found.code}): {found.reason}")
    for route in found.fallbacks:
        out(f"Fallback: {route.provider}:{route.model} ({route.model_class}); expected {route.expected.display}")
    for item in found.excluded:
        out(f"Excluded: {item.provider}:{item.model}: {item.code}. {item.reason}")
    for budget in found.budgets:
        out(f"Budget:   {budget.setting}: {f'{budget.remaining.display} left' if budget.remaining else 'not set'}")
    for note in found.notes:
        out(f"Note:     {note}")


def print_registry(config: Settings, out: Out = print) -> None:
    out("| Provider | Model | Does | Class | List price (USD) | Source | Read | In the router |")
    out("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for entry in registry.entries(config):
        state = "pinned only" if entry.pin_only else "enabled" if entry.enabled else "disabled"
        cells = (
            registry.PROVIDERS[entry.provider].label,
            f"`{entry.model}`",
            console.CAPABILITY[entry.kind].lower(),
            entry.tier,
            "; ".join(console.price_lines(entry)),
            entry.source,
            entry.checked,
            f"{state}: {entry.disabled_reason}" if entry.disabled_reason else state,
        )
        out(f"| {' | '.join(cells)} |")


def print_measurement(found: console.Measurement, out: Out, *, shape_only: bool = False) -> None:
    spent = costs.dollars(found.micros)
    took = f"{found.latency_ms} ms" if found.latency_ms is not None else "no answer"
    if shape_only:
        verdict = "ok" if found.complete and found.passed == found.total else "FAILED"
        out(f"  {found.task:<22} {verdict:<7} {found.model}: {found.passed}/{found.total} usable, {took}, {spent}")
    else:
        score = f"{found.score:.2f}" if found.complete else "-"
        out(f"  {found.model:<28} {found.task:<22} {score:<5} {found.passed}/{found.total} passed, {took}, {spent}")
    for failure in found.failures:
        out(f"      {failure}")
    if found.stopped:
        out(f"      {found.stopped}")


def _refusal(service: RoutingService, provider: str, max_usd: str | None, out: Out) -> tuple[int | None, int | None]:
    """(None, the cap) when the run may start; (an exit code, None) when it may not."""
    if provider not in registry.PROVIDERS:
        out(f"There is no provider called {provider}. One of: {', '.join(registry.PROVIDERS)}.")
        return 2, None
    try:
        cap = cap_micros(max_usd)
    except ValueError as error:
        out(str(error))
        return 2, None
    if cap is None and console.source_of(service, provider) == "live":
        out(NO_CAP.format(name=registry.PROVIDERS[provider].label))
        return 2, None
    return None, cap


async def live_test(
    service: RoutingService,
    provider: str,
    *,
    max_usd: str | None,
    model: str | None = None,
    audio: bytes | None = None,
    content_type: str = "audio/wav",
    out: Out = print,
) -> int:
    """One provider: its connection, then one synthetic request for each thing it does. 0 when all of it answered."""
    config = service.config
    refused, cap = _refusal(service, provider, max_usd, out)
    if refused is not None:
        return refused
    described = registry.PROVIDERS[provider]
    if not config.ai_key(provider):
        out(f"{described.key_setting} isn't set, so there is nothing to test.")
        return 1
    source = console.source_of(service, provider)
    out(f"{described.label}: {answers(service, provider)}")
    try:
        await service.check(provider)
        out(f"  {'connection':<22} {'ok':<7} {described.connection_test}")
    except base.ProviderError as error:
        out(f"  {'connection':<22} {'FAILED':<7} {error}")
        out("Nothing else was sent.")
        return 1
    failed, spent, asked = False, 0, 0
    for kind in described.kinds:
        entries = models(config, provider, kind, model)
        if not entries and model is None:
            # None is switched on: the first of the kind, so it can be checked before it's switched on.
            entries = [e for e in registry.entries(config) if e.provider == provider and e.kind == kind][:1]
        if not entries:
            continue
        entry, task, asked = entries[0], PROBES[kind], asked + 1
        sample = (audio if audio is not None else tone()) if kind == "speech_to_text" else None
        found = await console.measure(
            service,
            entry,
            task,
            budget_micros=None if cap is None else cap - spent,
            audio=sample,
            content_type=content_type if audio is not None else "audio/wav",
            limit=1,
            shape_only=True,
        )
        spent += found.micros
        print_measurement(found, out, shape_only=True)
        if not entry.enabled:
            out(f"      {entry.model} is switched off in the registry: {entry.disabled_reason}")
        failed = failed or not found.complete or found.passed != found.total
    if not asked:
        out(f"  {described.label} has no model called {model} in the registry.")
        return 2
    limit = f" of the {costs.dollars(cap)} cap" if cap is not None else ""
    out(f"  spent: {costs.dollars(spent)}{limit}. Nothing was recorded.")
    if source == "live":
        out("LIVE: the provider itself answered." if not failed else "LIVE: not everything answered.")
    else:
        out(f"{source.upper()}: not the real provider, so this says nothing about it. It is not a live result.")
    return 1 if failed else 0


async def evaluate(
    service: RoutingService,
    provider: str,
    *,
    max_usd: str | None,
    model: str | None = None,
    task: str | None = None,
    audio: bytes | None = None,
    content_type: str = "audio/wav",
    reference: str | None = None,
    keep: bool = True,
    sessions: Callable[[], Any] | None = None,
    out: Out = print,
) -> int:
    """Measure a provider's models on the evaluation cases and record the scores. 0 when every run completed."""
    config = service.config
    refused, cap = _refusal(service, provider, max_usd, out)
    if refused is not None:
        return refused
    if task is not None and task not in {item.value for item in Task}:
        out(f"There is no task called {task}. One of: {', '.join(item.value for item in Task)}.")
        return 2
    described = registry.PROVIDERS[provider]
    missing = registry.missing_settings(config, provider)
    if missing:
        out(f"Not set: {', '.join(missing)}.")
        return 1
    entries = [entry for kind in described.kinds for entry in models(config, provider, kind, model)]
    if not entries:
        out(f"{described.label} has no {'model called ' + model if model else 'model switched on'} in the registry.")
        return 1
    source = console.source_of(service, provider)
    out(f"{described.label}: {answers(service, provider)}; evaluation cases {evaluation.VERSION}")
    spent, incomplete = 0, 0
    measured: list[console.Measurement] = []
    for entry in entries:
        for item in sorted(entry.tasks, key=lambda each: each.value):
            if task is not None and item.value != task:
                continue
            if tasks.PROFILES[item].kind == "speech_to_text" and (audio is None or not reference):
                out(f"  {entry.model:<28} {item.value:<22} skipped: it needs --audio and --reference")
                continue
            found = await console.measure(
                service,
                entry,
                item,
                budget_micros=None if cap is None else cap - spent,
                audio=audio,
                content_type=content_type,
                reference=reference,
            )
            spent += found.micros
            print_measurement(found, out)
            if found.complete:
                measured.append(found)
            else:
                incomplete += 1
    recorded = 0
    if keep and measured:
        async with (sessions or get_sessionmaker())() as session:
            for found in measured:
                await console.record(session, found)
                recorded += 1
    limit = f" of the {costs.dollars(cap)} cap" if cap is not None else ""
    out(f"  spent: {costs.dollars(spent)}{limit}. {recorded} of {len(measured)} measurements recorded.")
    if source != "live":
        out(f"{source.upper()}: these scores are recorded as a {source}'s. Production routes only by live ones.")
    return 1 if incomplete or not measured else 0


async def _main(args: argparse.Namespace) -> int:
    service = RoutingService(settings)
    try:
        if args.command == "registry":
            print_registry(settings)
            return 0
        if args.command == "live-test":
            audio, kind = read_audio(args.audio)
            return await live_test(
                service, args.provider, max_usd=args.max_usd, model=args.model, audio=audio, content_type=kind
            )
        if args.command == "evaluate":
            audio, kind = read_audio(args.audio)
            return await evaluate(
                service,
                args.provider,
                max_usd=args.max_usd,
                model=args.model,
                task=args.task,
                audio=audio,
                content_type=kind,
                reference=args.reference,
                keep=not args.no_record,
            )
        async with get_sessionmaker()() as session:
            if args.command == "status":
                print_status(await console.status(session, service))
                return 0
            if args.command == "sweep":
                closed = await ledger.sweep(session, utcnow())
                print(f"Closed {closed} reservation{'s' if closed != 1 else ''} left open past their expiry.")
                return 0
            body = SimulationRequest(
                feature=args.feature,
                task=args.task,
                input_characters=args.input_characters,
                max_output_tokens=args.max_output_tokens,
                audio_seconds=args.audio_seconds,
                characters=args.characters,
                candidate_data=not args.synthetic,
                as_plan=args.as_plan,
            )
            print_simulation(await console.simulate(session, service, body))
            return 0
    except AppError as error:
        print(error.message, file=sys.stderr)
        return 2
    except ValidationError as error:
        print("; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in error.errors()), file=sys.stderr)
        return 2
    finally:
        await dispose_engine()


def parser() -> argparse.ArgumentParser:
    made = argparse.ArgumentParser(description="Hirvello's model router: status, dry runs, live tests, evaluation.")
    commands = made.add_subparsers(dest="command", required=True)
    commands.add_parser("status")
    commands.add_parser("registry")
    commands.add_parser("sweep")
    simulate = commands.add_parser("simulate")
    simulate.add_argument("--feature", required=True)
    simulate.add_argument("--task")
    simulate.add_argument("--input-characters", type=int, default=4000)
    simulate.add_argument("--max-output-tokens", type=int)
    simulate.add_argument("--audio-seconds", type=float, default=60)
    simulate.add_argument("--characters", type=int, default=200)
    simulate.add_argument("--as-plan")
    simulate.add_argument("--synthetic", action="store_true", help="the payload carries no candidate data")
    for name in ("live-test", "evaluate"):
        command = commands.add_parser(name)
        command.add_argument("--provider", required=True)
        command.add_argument("--max-usd", help="the most this run may spend, in US dollars")
        command.add_argument("--model")
        command.add_argument("--audio", help="a recording of synthetic speech, for speech to text")
        if name == "evaluate":
            command.add_argument("--task")
            command.add_argument("--reference", help="the exact words spoken in --audio")
            command.add_argument("--no-record", action="store_true")
    return made


def main() -> None:
    sys.exit(asyncio.run(_main(parser().parse_args())))


if __name__ == "__main__":
    main()
