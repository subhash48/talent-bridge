"""Career Copilot, module E: two or three portfolio projects aimed at this job's requirements, with a plan the
candidate can follow and track.

A plan is a plan. Saving one never adds it to the résumé or the profile, and only the candidate marks its steps
or the project done. Stacks are limited to skills the job or the résumé names (or the skill families they
belong to), so a suggestion never sends someone to learn something the job didn't ask for.
"""

import uuid

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.copilot import ProjectPlan, ProjectSuggestions
from app.services.ai import structured
from app.services.ai.client import AIProvider
from app.services.ai.untrusted import fence
from app.services.copilot.context import CopilotContext
from app.services.copilot.grounding import strip_urls
from app.services.evidence import skills
from app.services.evidence.matcher import Assessment

NOTE = "A plan isn't an achievement. Add a project to your résumé only once you've built it, and describe what you actually did."

_THEMES: dict[str, tuple[str, str]] = {
    "Python web framework": (
        "A small, well-tested REST API",
        "a REST API with a database, input validation, authentication and tests",
    ),
    "backend web framework": (
        "A small, well-tested REST API",
        "a REST API with a database, input validation, authentication and tests",
    ),
    "frontend framework": (
        "An accessible dashboard",
        "a responsive, keyboard-accessible dashboard that reads from a public API",
    ),
    "React framework": (
        "An accessible dashboard",
        "a responsive, keyboard-accessible dashboard that reads from a public API",
    ),
    "relational database": (
        "A data model you can defend",
        "a normalised schema with migrations, indexes and a few reporting queries",
    ),
    "container orchestration": (
        "A service deployed the production way",
        "a small service deployed with health checks, scaling and rollbacks",
    ),
    "containers": (
        "A service deployed the production way",
        "a small service containerised with a reproducible build and health checks",
    ),
    "cloud platform": (
        "Infrastructure you can rebuild",
        "a small service and its infrastructure defined as code, deployed and torn down",
    ),
    "infrastructure as code": (
        "Infrastructure you can rebuild",
        "a small service and its infrastructure defined as code, deployed and torn down",
    ),
    "workflow orchestration": (
        "A dependable data pipeline",
        "a scheduled pipeline that ingests, validates and loads public data",
    ),
    "distributed data processing": (
        "A dependable data pipeline",
        "a pipeline that processes a public dataset and reports on it",
    ),
    "event streaming": (
        "An event-driven service",
        "a producer and consumer that process events with retries and idempotency",
    ),
    "deep learning framework": (
        "A model you can evaluate",
        "a model trained on a public dataset, with a clear evaluation and error analysis",
    ),
    "machine learning library": (
        "A model you can evaluate",
        "a model trained on a public dataset, with a clear evaluation and error analysis",
    ),
    "BI tool": (
        "A dashboard that answers questions",
        "a dashboard over a public dataset that answers three concrete questions",
    ),
    "design tool": (
        "A redesign case study",
        "a redesign of a real flow, with research notes, prototypes and a short case study",
    ),
}


def _targets(context: CopilotContext) -> list[Assessment]:
    """Requirements worth a project: not or partly shown first (required before preferred), then shown ones."""
    order = {"not_evidenced": 0, "related": 1, "partially_evidenced": 2, "needs_verification": 3, "evidenced": 4}
    usable = [item for item in context.assessments if item.criterion.terms and item.criterion.category != "education"]
    return sorted(usable, key=lambda item: (order[item.status], item.criterion.importance != "required"))


def _allowed_stack(context: CopilotContext) -> set[str]:
    names = set(context.job.skills)
    names |= {found.skill.name for found in skills.find(context.resume_text)}
    for name in list(names):
        names |= {other.name for other in skills.family_of(name)}
    return {name.lower() for name in names}


def _rules_plan(assessment: Assessment, context: CopilotContext, shown: set[str]) -> ProjectPlan:
    term = assessment.criterion.terms[0]
    skill = skills.lookup(term)
    title, what = _THEMES.get(
        skill.family if skill and skill.family else "",
        (f"A focused {term} project", f"a small project that uses {term} for a real task"),
    )
    companions = [name for name in context.job.skills if name != term][:2]
    stack = list(dict.fromkeys([term, *companions]))
    difficulty = (
        "advanced"
        if assessment.status == "evidenced"
        else "intermediate"
        if term.lower() in shown or assessment.status == "related"
        else "beginner"
    )
    return ProjectPlan(
        title=f"{title} with {term}",
        objective=f"Build {what}, so you can show {term} in practice for the {context.job.title} role.",
        requirements=[assessment.criterion.label],
        stack=stack,
        difficulty=difficulty,  # type: ignore[arg-type]
        effort={"beginner": "about 3 to 4 weekends", "intermediate": "about 2 weekends", "advanced": "about 1 weekend"}[
            difficulty
        ],
        steps=[
            f"Read the official getting-started guide for {term} and note the parts this project needs.",
            "Write a one-page plan: the problem, the scope you'll finish, and what you'll leave out.",
            f"Build the smallest working version with {', '.join(stack)}.",
            "Add tests for the main behaviour and for one failure case.",
            "Add one realistic improvement (error handling, performance or accessibility) and measure it.",
            "Write a README: what it does, how to run it, the decisions you made and what you'd do next.",
        ],
        deliverables=[
            "A public repository with a clear README",
            "Tests that run with one command",
            "A short write-up of the decisions and trade-offs",
        ],
        testing=[
            "Unit tests for the core logic",
            "One end-to-end check of the main flow",
            "Run the tests in CI on every push",
        ],
        github=[
            "Commit in small steps with clear messages",
            "Pin a short demo (screenshots or a recording) in the README",
            "List what's unfinished honestly in the README",
        ],
        interview=[
            f"Explain why you chose {term} and what you'd do differently at a larger scale.",
            "Walk through one bug you hit and how you found it.",
            "Say plainly what you built yourself and what came from tutorials or libraries.",
        ],
    )


class _PlansJSON(BaseModel):
    projects: list[ProjectPlan]


SYSTEM = structured.system_prompt(
    "You suggest portfolio projects that help a job seeker build and show the skills one job asks for.",
    "- Suggest 2 or 3 realistic projects a person can finish alone. Each addresses requirements listed for the job.",
    "- Use only technologies the job or the résumé names. Never include links.",
    "- A plan isn't an achievement: never suggest adding it to a résumé before it's built.",
)


async def suggest(
    session: AsyncSession, provider: AIProvider, context: CopilotContext, user_id: uuid.UUID | None
) -> ProjectSuggestions:
    shown = {found.skill.name.lower() for found in skills.find(context.resume_text)}
    targets = _targets(context)
    plans: list[ProjectPlan] = []
    used: set[str] = set()
    for assessment in targets:
        term = assessment.criterion.terms[0]
        family = skills.lookup(term).family if skills.lookup(term) else term  # type: ignore[union-attr]
        if family in used:
            continue
        used.add(family or term)
        plans.append(_rules_plan(assessment, context, shown))
        if len(plans) == 3:
            break
    if not plans:
        return ProjectSuggestions(
            projects=[], generator="rules", note="This posting doesn't name skills to build a project around."
        )

    labels = {item.criterion.label for item in context.assessments}
    allowed = _allowed_stack(context)

    def check(answer: _PlansJSON) -> _PlansJSON:
        if not 2 <= len(answer.projects) <= 3:
            raise structured.Rejected("expected two or three projects")
        for plan in answer.projects:
            if not plan.requirements or not set(plan.requirements) <= labels:
                raise structured.Rejected("a project addresses requirements the job doesn't list")
            if any(term.lower() not in allowed for term in plan.stack):
                raise structured.Rejected("a stack names something neither the job nor the résumé does")
        return _PlansJSON(projects=[_strip(plan) for plan in answer.projects])

    result = await structured.generate(
        provider,
        feature="copilot.projects",
        system=SYSTEM,
        prompt=(
            fence("job", f"{context.job.title} at {context.job.company}\n\n{context.job.description}", 6000)
            + "\n\n"
            + fence("resume", context.resume_text, 6000)
            + "\n\nThe job's requirements, exactly as written:\n"
            + "\n".join(f"- {item.criterion.label} ({item.status.replace('_', ' ')})" for item in context.assessments)
            + "\n\nTechnologies you may use: "
            + ", ".join(sorted(allowed))
            + '\n\nReturn a JSON object: {"projects": [{"title", "objective", "requirements" (requirements exactly as '
            'written above), "stack", "difficulty" (beginner|intermediate|advanced), "effort", "steps", "deliverables", '
            '"testing", "github", "interview"}]}.'
        ),
        schema=_PlansJSON,
        fallback=lambda: _PlansJSON(projects=plans),
        check=check,
        user_id=user_id,
        session=session,
    )
    return ProjectSuggestions(projects=result.value.projects, generator=result.source, note=NOTE)


def _strip(plan: ProjectPlan) -> ProjectPlan:
    def clean(items: list[str]) -> list[str]:
        return [text for item in items if (text := strip_urls(item)[:300])]

    return plan.model_copy(
        update={
            "title": strip_urls(plan.title)[:120],
            "objective": strip_urls(plan.objective)[:500],
            "steps": clean(plan.steps)[:10],
            "deliverables": clean(plan.deliverables)[:6],
            "testing": clean(plan.testing)[:6],
            "github": clean(plan.github)[:6],
            "interview": clean(plan.interview)[:6],
        }
    )
