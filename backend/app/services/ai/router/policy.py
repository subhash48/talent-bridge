"""The routing decision. Pure: the same request, registry and state always give the same answer, and nothing here
reads a database, a clock or a network.

    decision = decide(request, state, registry.entries(settings))

1. Every registry entry is either a candidate or excluded with a code and a plain reason. A route is dropped when
   it can't do the task, is switched off, has no key, may not be sent this data, isn't in the plan's model class,
   has no measured quality at or above the task's floor, is slower than the task allows, is too small for the
   request, has a provider that keeps failing, or costs more in the worst case than what's left of a budget.
2. The rest are ranked by expected cost, then measured quality (higher first), then latency, then the registry's
   provider order, then the model's name: lowest expected cost that meets quality and latency, with every tie
   broken the same way every time.

Applicant evidence (tasks.EVIDENCE_FEATURES) is decided without the plan: request.model_classes is None for it, so
the same model is chosen whatever anyone pays.
"""

from dataclasses import dataclass, field
from datetime import date

from app.services.ai.router import costs
from app.services.ai.router.contract import NO_ROUTE, NOT_CONFIGURED, OVER_BUDGET, Payer, Task
from app.services.ai.router.registry import PROVIDER_ORDER, PROVIDERS, ModelEntry
from app.services.ai.router.tasks import PROFILES

UNSUPPORTED = "unsupported_task"
DISABLED = "disabled"
PIN_ONLY = "pin_only"
NOT_PINNED = "not_pinned"
UNCONFIGURED = "not_configured"
NOT_APPROVED = "not_approved_for_candidate_data"
MODEL_DATA_POLICY = "model_data_policy"
PLAN = "plan_not_permitted"
UNMEASURED = "no_measured_quality"
LOW_QUALITY = "below_quality_floor"
SLOW = "too_slow"
TOO_LARGE = "too_large"
BLOCKED = "provider_blocked"
BUDGET = "over_budget"


@dataclass(frozen=True)
class Measured:
    score: float
    latency_ms: int | None = None
    source: str = "live"


@dataclass(frozen=True)
class Request:
    """What is being asked, without its content."""

    feature: str
    task: Task
    payer: Payer
    demand: costs.Demand
    candidate_data: bool = True
    # The model classes the payer's plan permits. None: the plan plays no part (applicant evidence, and what
    # Hirvello pays for).
    model_classes: frozenset[str] | None = None
    # AI_PROVIDER names one provider and model: only that route, and no quality, class or latency rule (it is the
    # operator's own choice, as it was before the router).
    pin: tuple[str, str] | None = None


@dataclass(frozen=True)
class State:
    """The deployment and the moment, as the service read them."""

    today: date
    configured: frozenset[str] = frozenset()
    missing: dict[str, list[str]] = field(default_factory=dict)  # provider -> the settings it still needs
    approved: frozenset[str] = frozenset()  # providers that may be sent candidate data
    quality: dict[tuple[str, str], Measured] = field(default_factory=dict)  # (entry.key, task) -> measurement
    assumed_quality: float | None = None  # the test setting; None in production
    blocked: dict[str, str] = field(default_factory=dict)  # provider -> why it's paused
    # What's left of each budget this request spends from, in micros. A scope that isn't here has no limit.
    remaining: dict[str, int] = field(default_factory=dict)
    attempts: int = 2


@dataclass(frozen=True)
class Candidate:
    entry: ModelEntry
    estimate: costs.Estimate
    quality: float | None
    latency_ms: int
    hold_micros: int  # the worst case for every attempt this route may make


@dataclass(frozen=True)
class Excluded:
    provider: str
    model: str
    code: str
    reason: str


@dataclass(frozen=True)
class Decision:
    ranked: tuple[Candidate, ...]
    excluded: tuple[Excluded, ...]
    code: str | None = None  # the contract's code when nothing qualifies
    reason: str = ""

    @property
    def chosen(self) -> Candidate | None:
        return self.ranked[0] if self.ranked else None


def _size_problem(entry: ModelEntry, demand: costs.Demand) -> str | None:
    if demand.kind == "text":
        # About three bytes to a token: a request that only might not fit is left to the provider to refuse.
        needed = demand.input_bytes // 3 + demand.max_output_tokens
        if entry.context_tokens is not None and needed > entry.context_tokens:
            return f"The request could need {needed:,} tokens and the model takes {entry.context_tokens:,}."
        if entry.max_output_tokens is not None and demand.max_output_tokens > entry.max_output_tokens:
            return f"The answer's cap is above the model's {entry.max_output_tokens:,} output tokens."
    elif demand.kind == "speech_to_text":
        if entry.max_audio_bytes is not None and demand.audio_bytes > entry.max_audio_bytes:
            return f"The recording is larger than the {entry.max_audio_bytes // (1024 * 1024)} MB it accepts."
    else:
        limit = entry.params.get("max_characters")
        if limit is not None and demand.characters > limit:
            return f"The text is longer than the {limit:,} characters it accepts."
    return None


def _exclusion(entry: ModelEntry, request: Request, state: State) -> tuple[str, str] | None:
    """Why this entry can't serve the request, before its cost is looked at. None: it can."""
    profile = PROFILES[request.task]
    if request.task not in entry.tasks or entry.kind != profile.kind:
        return UNSUPPORTED, "It doesn't do this task."
    if request.pin is not None:
        if (entry.provider, entry.model) != request.pin:
            return NOT_PINNED, f"AI_PROVIDER names {request.pin[0]}, so only its model is used."
    elif entry.pin_only:
        return PIN_ONLY, entry.disabled_reason
    elif not entry.enabled:
        return DISABLED, entry.disabled_reason or "Switched off in the registry."
    if entry.provider not in state.configured:
        needs = " and ".join(state.missing.get(entry.provider) or [PROVIDERS[entry.provider].key_setting])
        return UNCONFIGURED, f"{needs} isn't set."
    if request.candidate_data:
        if entry.provider not in state.approved:
            return NOT_APPROVED, "It isn't approved for candidate data (AI_CANDIDATE_DATA_PROVIDERS)."
        if not entry.candidate_data:
            return MODEL_DATA_POLICY, entry.data_note or "This model may not be sent candidate data."
    if entry.provider in state.blocked:
        return BLOCKED, state.blocked[entry.provider]
    problem = _size_problem(entry, request.demand)
    if problem is not None:
        return TOO_LARGE, problem
    if request.pin is not None:
        return None
    if request.model_classes is not None and entry.tier not in request.model_classes:
        return PLAN, f"The plan doesn't include {entry.tier} models."
    measured = state.quality.get((entry.key, request.task.value))
    score = measured.score if measured else state.assumed_quality
    if score is None:
        return UNMEASURED, "Its quality on this task hasn't been measured (python -m app.db.ai_router evaluate)."
    if score < profile.quality_floor:
        return LOW_QUALITY, f"It measured {score:.2f} and this task needs {profile.quality_floor:.2f}."
    latency = measured.latency_ms if measured and measured.latency_ms is not None else entry.latency_target_ms
    if latency > profile.latency_budget_ms:
        return (
            SLOW,
            f"It takes about {latency / 1000:.0f} s and this task allows {profile.latency_budget_ms / 1000:.0f} s.",
        )
    return None


def decide(request: Request, state: State, entries: list[ModelEntry]) -> Decision:
    profile = PROFILES[request.task]
    candidates: list[Candidate] = []
    excluded: list[Excluded] = []
    for entry in entries:
        problem = _exclusion(entry, request, state)
        if problem is None:
            estimate = costs.estimate(entry, request.demand, state.today)
            hold = estimate.worst_micros * state.attempts
            short = [scope for scope, left in state.remaining.items() if hold > left]
            if short:
                problem = (
                    BUDGET,
                    f"Its worst case, {costs.dollars(hold)}, is more than what's left of the {short[0]} budget.",
                )
        if problem is not None:
            excluded.append(Excluded(entry.provider, entry.model, *problem))
            continue
        measured = state.quality.get((entry.key, request.task.value))
        candidates.append(
            Candidate(
                entry=entry,
                estimate=estimate,
                quality=measured.score if measured else state.assumed_quality,
                latency_ms=measured.latency_ms
                if measured and measured.latency_ms is not None
                else entry.latency_target_ms,
                hold_micros=hold,
            )
        )
    ranked = tuple(
        sorted(
            candidates,
            key=lambda c: (
                c.estimate.expected_micros,
                -(c.quality or 0.0),
                c.latency_ms,
                PROVIDER_ORDER.index(c.entry.provider),
                c.entry.model,
            ),
        )
    )
    code, reason = (None, "") if ranked else _no_route(profile.kind, excluded)
    return Decision(ranked=ranked, excluded=tuple(excluded), code=code, reason=reason)


WHAT = {"text": "this task", "speech_to_text": "speech to text", "text_to_speech": "speech"}


def _no_route(kind: str, excluded: list[Excluded]) -> tuple[str, str]:
    """The contract's code and a sentence a person can act on, when nothing qualifies."""
    relevant = [e for e in excluded if e.code not in (UNSUPPORTED, PIN_ONLY, NOT_PINNED)]
    if not relevant or all(e.code in (UNCONFIGURED, DISABLED) for e in relevant):
        return NOT_CONFIGURED, f"No AI provider is set up for {WHAT[kind]}."
    if any(e.code == BUDGET for e in relevant):
        # A route is dropped for the budget only after it passed everything else, so the budget is the one thing in
        # the way, whatever else ruled other models out (a data policy, a plan, a model that is too slow).
        return OVER_BUDGET, "This month's AI budget doesn't cover this request."
    first = next(e for e in relevant if e.code not in (UNCONFIGURED, DISABLED))
    return NO_ROUTE, f"No model qualifies for {WHAT[kind]}. {PROVIDERS[first.provider].label}: {first.reason}"
