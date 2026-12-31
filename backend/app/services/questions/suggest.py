"""Bobby's question suggestions for a job: up to five, every one through the safeguards (guard.py) before anyone sees
it.

A model writes them when one is available for job writing (the router's "jobs.posting_draft" action, the same one
that drafts a posting, paid as that is). What the employer typed reaches it fenced as data, never as instructions.
When no model answers, or fewer than two of its questions pass, the library is used instead, picked by the words of
the job: suggestions never depend on a model, and a suggestion that fails a safeguard is never shown.
"""

import hashlib
import logging
import re
import uuid

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.schemas.questions import SuggestIn, SuggestionOut, SuggestOut
from app.services.ai import structured
from app.services.ai.router import ModelRouter, RouteContext, Task
from app.services.ai.untrusted import fence
from app.services.questions import guard, library

logger = logging.getLogger(__name__)

WANTED = 5
FEATURE = "jobs.posting_draft"

SYSTEM = structured.system_prompt(
    "You suggest application questions a small business owner asks job applicants to answer in a short video, "
    "about one minute each.",
    "- Suggest 3 to 5 questions. Each is about the job's own tasks, skills, experience or availability, and is open: "
    "it asks the applicant to describe or explain, not to say yes or no.",
    "- Never ask about age, race, ethnicity, national origin, citizenship, religion, sex, gender, sexual orientation, "
    "marital or family status, pregnancy, disability, health, appearance, arrests, past pay, finances, politics or "
    "union membership, and never ask for identity numbers, passwords or an address.",
    "- Never ask anyone to show their face, body or surroundings, and never ask about how they speak.",
    "- Keep each question under 160 characters, in plain words a teenager understands.",
    '- "why" says in one short sentence what the answer tells the employer about the job.',
)
SHAPE = 'Return one JSON object: {"questions": [{"prompt": the question, "why": one short sentence}]}.'


class Suggested(BaseModel):
    prompt: str = Field(max_length=400)
    why: str = Field(default="", max_length=300)


class Suggestions(BaseModel):
    questions: list[Suggested] = Field(default_factory=list, max_length=10)


def _key(prompt: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", prompt.lower()).strip()


def _words(body: SuggestIn) -> str:
    parts = [body.title, *body.requirements, body.summary or "", body.shift or ""]
    if body.work_days:
        parts.append("shift days schedule")
    return " ".join(parts).lower()


def by_rules(body: SuggestIn) -> list[SuggestionOut]:
    """From the library, by the words of the job: the general experience question first, then the ones whose topics
    the job mentions most, then availability and teamwork. Never one already in the list."""
    words = _words(body)
    taken = {_key(prompt) for prompt in body.existing}
    scored: list[tuple[int, int, library.LibraryQuestion]] = []
    for index, question in enumerate(library.LIBRARY):
        if _key(question.prompt) in taken:
            continue
        hits = sum(1 for topic in question.topics if re.search(rf"\b{re.escape(topic)}", words))
        if question.key == "relevant_experience":
            hits = 100
        elif question.key == "availability" and (body.shift or body.work_days):
            hits = max(hits, 2)
        if question.topics and hits == 0:
            continue
        scored.append((-hits, index, question))
    scored.sort()
    chosen = [question for _, _, question in scored[:WANTED]]
    for fallback in ("team_example", "why_this_job", "start_date"):
        if len(chosen) >= 3:
            break
        extra = library.BY_KEY[fallback]
        if extra not in chosen and _key(extra.prompt) not in taken:
            chosen.append(extra)
    return [
        SuggestionOut(
            prompt=question.prompt,
            why=_why(question),
            source="library",
            library_key=question.key,
        )
        for question in chosen
    ]


def _why(question: library.LibraryQuestion) -> str:
    return {
        "experience": "Shows what they've done that's like this job.",
        "customers": "Shows how they treat the people you serve.",
        "teamwork": "Shows how they work with others.",
        "availability": "Tells you whether their hours fit yours.",
        "skills": "Shows the skills this job needs, in their own words.",
        "motivation": "Tells you why they want this job.",
    }.get(question.category, "Tells you something the job needs.")


def keep(proposed: Suggestions, existing: list[str]) -> list[SuggestionOut]:
    """A model's questions that pass every safeguard, without repeats. Its reasons pass them too, or go."""
    taken = {_key(prompt) for prompt in existing}
    kept: list[SuggestionOut] = []
    for item in proposed.questions:
        prompt = guard.normalise(item.prompt)
        if not prompt or guard.blocked(prompt) or len(prompt) > 200 or _key(prompt) in taken:
            continue
        if any(issue.code == "yes_no" for issue in guard.check(prompt)):
            continue
        why = guard.normalise(item.why)[:160]
        if not why or guard.blocked(why):
            why = "Suggested by Bobby for this job."
        taken.add(_key(prompt))
        kept.append(SuggestionOut(prompt=prompt, why=why, source="bobby"))
    return kept[:WANTED]


async def suggest(
    session: AsyncSession, router: ModelRouter | None, user: User, company_id: uuid.UUID | None, body: SuggestIn
) -> SuggestOut:
    if router is not None:
        job = "\n".join(
            part
            for part in (
                fence("job title", body.title, 200),
                fence("requirements", ", ".join(body.requirements), 1500) if body.requirements else "",
                fence("summary", body.summary, 1000) if body.summary else "",
                fence("shift", body.shift, 100) if body.shift else "",
                fence("work days", ", ".join(day.value for day in body.work_days), 100) if body.work_days else "",
            )
            if part
        )
        digest = hashlib.sha256(job.encode()).hexdigest()[:16]
        try:
            routed = await router.structured(
                session,
                RouteContext(
                    task=Task.JOB_WRITING,
                    feature=FEATURE,
                    idempotency_key=f"questions:{company_id}:{digest}:{uuid.uuid4().hex[:8]}",
                    user_id=user.id,
                    company_id=company_id,
                    subject=f"job_questions:{company_id}",
                    candidate_data=False,
                ),
                system=SYSTEM,
                prompt=f"{job}\n\n{SHAPE}",
                schema=Suggestions,
                max_output_tokens=600,
            )
        except Exception as error:  # noqa: BLE001  (suggestions never depend on a model)
            logger.warning("questions.suggest_failed error=%s", type(error).__name__)
            routed = None
        if routed is not None and routed.ok and routed.value is not None:
            kept = keep(routed.value, body.existing)
            if len(kept) >= 2:
                return SuggestOut(suggestions=kept, by="ai")
            logger.info("questions.suggest_rejected kept=%s", len(kept))
    return SuggestOut(suggestions=by_rules(body), by="rules")
