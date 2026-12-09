"""Career Copilot, module D: each requirement the résumé doesn't fully show, what it means, why the job asks for
it, what related experience the candidate already shows, and how to build or show it.

It tells apart a missing piece of documentation ("you list it but never say where you used it") from experience
that is related but not the same, and from something simply not mentioned (which may be experience they have
but didn't write down). Learning links come from a curated list of official resources, never from the AI.
"""

import uuid

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.copilot import GapItem, Gaps
from app.services.ai import structured
from app.services.ai.client import AIProvider
from app.services.ai.untrusted import fence
from app.services.copilot import resources
from app.services.copilot.context import CopilotContext
from app.services.copilot.grounding import strip_urls
from app.services.evidence import skills
from app.services.evidence.matcher import Assessment

GAP_STATUSES = ("partially_evidenced", "related", "not_evidenced", "needs_verification")
MAX_GAPS = 8


def _gap(assessment: Assessment) -> tuple[str, str]:
    term = assessment.criterion.terms[0] if assessment.criterion.terms else assessment.criterion.label
    if assessment.status == "related":
        shown = ", ".join(dict.fromkeys(item.term for item in assessment.evidence))
        return "transferable", f"You show related experience ({shown}), not {term} itself."
    if assessment.status in ("partially_evidenced", "needs_verification"):
        if assessment.strongest == "listed":
            return "documentation", f"You list {term}, but your résumé doesn't say where you used it."
        if assessment.criterion.min_years:
            return (
                "documentation",
                f"Your résumé shows {term}, with fewer dated years than the {assessment.criterion.min_years}+ the job asks for.",
            )
        return "documentation", f"Your résumé mentions {term}, but it's unclear: worth stating plainly."
    return (
        "not_shown",
        f"Your résumé doesn't mention {term}. If you have this experience, it's a documentation gap; if not, it's one to build.",
    )


def _rules_item(assessment: Assessment) -> GapItem:
    criterion = assessment.criterion
    term = criterion.terms[0] if criterion.terms else criterion.label
    skill = skills.lookup(term)
    gap, explanation = _gap(assessment)
    what = (
        f"{skill.name} is a {skill.family}."
        if skill and skill.family
        else f"{criterion.label}, as the job describes it."
    )
    importance = "required" if criterion.importance == "required" else "preferred (a plus, not essential)"
    exercises = [
        f"Follow the official getting-started guide for {term} and rebuild its example without copying.",
        f"Build one small feature with {term} end to end, with tests, and write a short README about your choices.",
    ]
    if assessment.status == "related" and assessment.evidence:
        exercises.append(
            f"Rebuild something you made with {assessment.evidence[0].term} using {term}, and note what differs."
        )
    return GapItem(
        criterion=criterion.label,
        importance=criterion.importance,
        status=assessment.status,
        gap=gap,  # type: ignore[arg-type]
        gap_explanation=explanation,
        what_it_means=what,
        why_it_matters=f'The posting lists it as {importance}: "{criterion.label}".',
        related_shown=list(dict.fromkeys(item.term for item in assessment.evidence if item.match == "related")),
        resources=resources.for_term(term),
        exercises=exercises,
        how_to_show=(
            f"Say where you used {term}: the role or project, what you built, and the result. "
            "A link to a repository or a short write-up lets an employer check it."
        ),
    )


class _GapText(BaseModel):
    criterion: str
    what_it_means: str
    why_it_matters: str
    exercises: list[str]


class _GapsJSON(BaseModel):
    items: list[_GapText]


SYSTEM = structured.system_prompt(
    "You help a job seeker understand the requirements of one job that their résumé doesn't fully show.",
    "- Explain each requirement plainly: what it means in practice and why this job needs it, from the job text only.",
    "- Suggest 2 or 3 practical exercises to build or demonstrate it. Never include links or course names.",
    "- Never judge the person or predict whether they'll get the job.",
)


async def gaps(session: AsyncSession, provider: AIProvider, context: CopilotContext, user_id: uuid.UUID | None) -> Gaps:
    chosen = sorted(
        context.by_status(*GAP_STATUSES), key=lambda item: (item.criterion.importance != "required", item.status)
    )[:MAX_GAPS]
    items = [_rules_item(assessment) for assessment in chosen]
    if not items:
        return Gaps(items=[], generator="rules")
    labels = [item.criterion for item in items]

    def check(answer: _GapsJSON) -> _GapsJSON:
        if {item.criterion for item in answer.items} - set(labels):
            raise structured.Rejected("explained a requirement the job doesn't list")
        return answer

    result = await structured.generate(
        provider,
        feature="copilot.gaps",
        system=SYSTEM,
        prompt=(
            fence("job", f"{context.job.title} at {context.job.company}\n\n{context.job.description}", 6000)
            + "\n\nRequirements to explain, exactly as written:\n"
            + "\n".join(f"- {label}" for label in labels)
            + '\n\nReturn a JSON object: {"items": [{"criterion": the requirement exactly as written, "what_it_means": '
            'one or two sentences, "why_it_matters": one sentence about this job, "exercises": 2 or 3 short strings}]}.'
        ),
        schema=_GapsJSON,
        fallback=lambda: _GapsJSON(items=[]),
        check=check,
        user_id=user_id,
        session=session,
    )
    if result.source == "ai":
        by_label = {item.criterion: item for item in result.value.items}
        for item in items:
            text = by_label.get(item.criterion)
            if text is None:
                continue
            item.what_it_means = strip_urls(text.what_it_means)[:600] or item.what_it_means
            item.why_it_matters = strip_urls(text.why_it_matters)[:400] or item.why_it_matters
            item.exercises = [
                strip_urls(exercise)[:300] for exercise in text.exercises[:3] if strip_urls(exercise)
            ] or item.exercises
    return Gaps(items=items, generator=result.source)
