"""Which task each AI action is, who pays for it, and what a task needs from a model.

The classification is a table, not a guess: every key in billing.catalog.AI_ACTIONS has its tasks here
(tests/test_ai_router_policy.py fails when one is missing), and the router refuses a request whose task isn't one its
feature may ask for. Who pays comes from the catalog (AIAction.payer), never from the request.
"""

from dataclasses import dataclass
from typing import Literal

from app.billing.catalog import AI_ACTIONS, action_for
from app.services.ai.router.contract import Payer, Task

Kind = Literal["text", "speech_to_text", "text_to_speech"]


@dataclass(frozen=True)
class TaskProfile:
    task: Task
    kind: Kind
    # The lowest measured quality (0 to 1, from `python -m app.db.ai_router evaluate`) a model may have for it.
    quality_floor: float
    # How long one answer may take. A model whose measured (or, unmeasured, documented target) latency is above
    # it is not chosen.
    latency_budget_ms: int
    # The cap on the answer for text tasks: sent to the provider, and what the worst-case cost assumes.
    max_output_tokens: int = 0


PROFILES: dict[Task, TaskProfile] = {
    profile.task: profile
    for profile in (
        TaskProfile(Task.TRANSCRIPTION, "speech_to_text", 0.85, 60_000),
        TaskProfile(Task.STRUCTURED_EXTRACTION, "text", 0.75, 30_000, 2_000),
        TaskProfile(Task.CLARIFICATION, "text", 0.75, 15_000, 600),
        TaskProfile(Task.EVIDENCE_MAPPING, "text", 0.75, 30_000, 2_000),
        TaskProfile(Task.SUMMARIZATION, "text", 0.60, 30_000, 2_000),
        TaskProfile(Task.JOB_WRITING, "text", 0.60, 30_000, 2_000),
        TaskProfile(Task.ASSISTANT, "text", 0.60, 30_000, 1_500),
        TaskProfile(Task.INTENT, "text", 0.75, 10_000, 600),
        TaskProfile(Task.SPEECH_OUTPUT, "text_to_speech", 0.50, 15_000),
    )
}

# The tasks each AI action may ask for. The first is what an existing call site (which names only its feature) is.
FEATURE_TASKS: dict[str, tuple[Task, ...]] = {
    "candidate.assistant": (Task.ASSISTANT,),
    "candidate.prep": (Task.SUMMARIZATION,),
    "candidate.mock_feedback": (Task.ASSISTANT,),
    "copilot.gaps": (Task.SUMMARIZATION,),
    "copilot.drafts": (Task.ASSISTANT,),
    "copilot.interview": (Task.ASSISTANT,),
    "copilot.practice": (Task.ASSISTANT,),
    "copilot.projects": (Task.SUMMARIZATION,),
    "gigs.draft": (Task.JOB_WRITING,),
    "recruiter.ask": (Task.ASSISTANT,),
    "recruiter.draft": (Task.ASSISTANT,),
    "assistant.understand": (Task.INTENT,),
    "assistant.transcribe": (Task.TRANSCRIPTION,),
    "screening.suggestions": (Task.EVIDENCE_MAPPING,),
    "jobs.posting_draft": (Task.JOB_WRITING,),
    "application.transcription": (Task.TRANSCRIPTION,),
    "application.extraction": (Task.STRUCTURED_EXTRACTION, Task.SUMMARIZATION),
    "application.clarification": (Task.CLARIFICATION,),
    "application.speech": (Task.SPEECH_OUTPUT,),
}

# Applicant evidence: what a recruiter reads about an applicant comes from these. The model for them is chosen the
# same way whatever plan anyone is on, so a higher plan never buys an applicant a better (or a worse) reading.
EVIDENCE_FEATURES = frozenset(
    {
        "application.transcription",
        "application.extraction",
        "application.clarification",
        "application.speech",
        "screening.suggestions",
    }
)


def known(feature: str) -> bool:
    """Whether the catalog prices this feature ("copilot.draft.cover_letter" is copilot.drafts)."""
    return action_for(feature).key in AI_ACTIONS


def tasks_of(feature: str) -> tuple[Task, ...]:
    return FEATURE_TASKS.get(action_for(feature).key, ())


def default_task(feature: str) -> Task | None:
    tasks = tasks_of(feature)
    return tasks[0] if tasks else None


def payer_of(feature: str) -> Payer:
    return Payer(action_for(feature).payer)


def is_evidence(feature: str) -> bool:
    return action_for(feature).key in EVIDENCE_FEATURES
