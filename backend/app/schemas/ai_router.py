"""What the model router's admin page and its dry-run simulator send and receive (api/admin_ai.py).

Nothing here can carry a key: a provider's key is described only by the name of the setting that holds it and
whether it is set. Amounts are provider costs in millionths of a US dollar with a formatted copy, never a
customer's price.
"""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services.ai.router.contract import Task

ProviderState = Literal["configured", "missing", "disabled"]
# What a request to a provider reaches: the provider itself, or, outside production, a stand-in at an address that
# replaces it (the e2e stack) or a test's fixture. A result from either is never the provider's.
AnsweredBy = Literal["live", "stand-in", "fixture"]


class Amount(BaseModel):
    micros: int
    display: str  # "$0.0043"


class QualityRead(BaseModel):
    task: str
    score: float
    source: str  # live, stand-in or fixture
    latency_ms: int | None = None
    floor: float
    meets_floor: bool


class ModelRead(BaseModel):
    model: str
    kind: str
    tasks: list[str]
    model_class: str
    state: Literal["enabled", "disabled", "pinned_only"]
    reason: str = ""
    structured_output: str
    context_tokens: int | None = None
    max_output_tokens: int | None = None
    latency_target_ms: int
    candidate_data: bool
    data_note: str = ""
    prices: list[str]  # "$0.10 per million input tokens", "from 2027-01-01: ..."
    source: str
    checked: str
    # The plans whose own features may use this model. Applicant evidence ignores the plan altogether.
    allowed_plans: list[str]
    quality: list[QualityRead] = []


class ProviderRead(BaseModel):
    provider: str
    label: str
    state: ProviderState
    detail: str
    key_setting: str  # the name of the environment variable, never its value
    missing_settings: list[str] = []
    capabilities: list[str]
    candidate_data_approved: bool
    data_handling: str
    data_source: str
    console_url: str
    connection_test: str
    answers_from: AnsweredBy = "live"
    paused: str | None = None
    requests_this_month: int = 0
    cost_this_month: Amount
    last_ok_at: datetime | None = None
    last_error_at: datetime | None = None
    last_error_code: str | None = None
    last_error: str | None = None
    consecutive_failures: int = 0
    last_test_at: datetime | None = None
    last_test_ok: bool | None = None
    last_test_detail: str | None = None
    models: list[ModelRead]


class BudgetRead(BaseModel):
    scope: str
    label: str
    setting: str
    configured: bool
    limit: Amount | None = None
    held: Amount | None = None
    spent: Amount | None = None
    remaining: Amount | None = None


class TaskRouteRead(BaseModel):
    """What a typical request for the task would do now (the simulator with its default sizes)."""

    task: str
    feature: str
    payer: str
    available: bool
    chosen: str | None = None
    reason: str = ""


class AIStatus(BaseModel):
    registry_version: str
    evaluation_version: str
    production: bool
    ai_provider: str
    ai_provider_meaning: str
    fixture_provider: bool
    assumed_quality: float | None = None
    ledger_ready: bool
    period_start: date
    candidate_data_providers: list[str]
    budgets: list[BudgetRead]
    providers: list[ProviderRead]
    tasks: list[TaskRouteRead]
    warnings: list[str]


class ConnectionTestRead(BaseModel):
    provider: str
    ok: bool
    detail: str
    source: AnsweredBy = "live"  # what answered the test: only "live" says anything about the provider
    tested_at: datetime


class SimulationRequest(BaseModel):
    """A synthetic request: sizes only, no content. Unknown fields are refused, so nothing here can smuggle in a
    provider, a model or a price."""

    model_config = ConfigDict(extra="forbid")

    feature: str = Field(min_length=1, max_length=80)
    task: Task | None = None
    input_characters: int = Field(default=4000, ge=0, le=2_000_000)
    max_output_tokens: int | None = Field(default=None, ge=1, le=8000)
    audio_seconds: float = Field(default=60, gt=0, le=14_400)
    audio_content_type: str = Field(default="audio/webm", max_length=80)
    characters: int = Field(default=200, ge=1, le=10_000)
    candidate_data: bool = True
    # Simulation only: the plan to assume for a feature an account pays for. A real request's plan is the one the
    # server resolves from the account, never something sent with it.
    as_plan: str | None = Field(default=None, max_length=60)


class RouteEstimate(BaseModel):
    provider: str
    model: str
    model_class: str
    expected: Amount
    worst_case: Amount  # one attempt
    hold: Amount  # the worst case for every attempt the route may make: what is reserved
    quality: float | None = None
    latency_ms: int


class ExcludedRead(BaseModel):
    provider: str
    model: str
    code: str
    reason: str


class SimulationRead(BaseModel):
    feature: str
    task: str
    path: Literal["contract", "existing"]
    payer: str
    payer_note: str
    chosen: RouteEstimate | None = None
    fallbacks: list[RouteEstimate] = []
    excluded: list[ExcludedRead] = []
    code: str | None = None
    reason: str = ""
    budgets: list[BudgetRead] = []
    notes: list[str] = []
