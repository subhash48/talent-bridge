"""Career Copilot, module A: what the candidate's résumé shows against one job, passage by passage.

Deterministic on purpose: every finding is a quoted line of the résumé, so the candidate can check it and the
analysis works with no AI at all. It never decides whether someone is suitable, and the counts it gives ("4 of 6
requirements shown") are facts about the text, not a score.
"""

from app.schemas.copilot import (
    Analysis,
    Clarification,
    CriterionResult,
    EvidenceItem,
    ExperienceItem,
    ResumeImprovement,
    ResumeInfo,
)
from app.services.copilot.context import CopilotContext
from app.services.evidence.matcher import CONTEXT_LABELS, Assessment

SHOWN = ("evidenced", "partially_evidenced")
# The matcher's own words for this are for a reviewer ("worth asking about"); these are for the candidate.
NOT_MENTIONED = "Your résumé doesn't mention it. If you have this experience, it may just be worded differently."


def criterion_result(assessment: Assessment) -> CriterionResult:
    criterion = assessment.criterion
    return CriterionResult(
        id=criterion.id,
        label=criterion.label,
        importance=criterion.importance,
        category=criterion.category,
        status=assessment.status,
        explanation=NOT_MENTIONED if assessment.status == "not_evidenced" else assessment.explanation,
        years_shown=assessment.years_shown,
        strongest_context=assessment.strongest,
        evidence=[
            EvidenceItem(
                quote=item.quote,
                section=item.section,
                context=item.context,
                context_label=CONTEXT_LABELS[item.context],
                term=item.term,
                match=item.match,
                entry=item.entry,
                dates=item.dates,
                related_to=item.related_to,
            )
            for item in assessment.evidence[:6]
        ],
    )


def _improvement(assessment: Assessment) -> ResumeImprovement | None:
    """A suggestion grounded in what the résumé does or doesn't show. Never "add X" for something not shown:
    only "if you have done this, say where"."""
    label = assessment.criterion.label
    term = assessment.criterion.terms[0] if assessment.criterion.terms else label
    if assessment.status == "partially_evidenced" and assessment.strongest == "listed":
        return ResumeImprovement(
            criterion=label,
            suggestion=f"{term} is in your skills list but no role or project shows how you used it. If you have, add a line saying where and what you built with it.",
        )
    if assessment.status == "partially_evidenced" and assessment.criterion.min_years:
        return ResumeImprovement(
            criterion=label,
            suggestion=f"The job asks for {assessment.criterion.min_years}+ years. If you used {term} in roles or projects without dates, add the dates so the time is clear.",
        )
    if assessment.status == "related":
        shown = ", ".join(dict.fromkeys(item.term for item in assessment.evidence))
        return ResumeImprovement(
            criterion=label,
            suggestion=f"You show {shown}, which is related. If you've also worked with {term}, say so; if not, a short line on how your {shown} experience transfers can help.",
        )
    if assessment.status == "not_evidenced" and assessment.criterion.importance == "required":
        return ResumeImprovement(
            criterion=label,
            suggestion=f"Nothing in your résumé mentions {term}. If you have this experience, describe it in a role or project; if you don't, see the skills gap for ways to build it.",
        )
    return None


def analyse(context: CopilotContext) -> Analysis:
    results = [criterion_result(item) for item in context.assessments]
    required = [item for item in context.assessments if item.criterion.importance == "required"]
    preferred = [item for item in context.assessments if item.criterion.importance == "preferred"]

    shows: dict[str, list[str]] = {}
    for assessment in context.assessments:
        for item in assessment.evidence:
            if item.entry and item.match == "exact":
                shows.setdefault(item.entry, [])
                if assessment.criterion.label not in shows[item.entry]:
                    shows[item.entry].append(assessment.criterion.label)
    experience, projects = [], []
    for entry in context.resume.entries:
        if entry.heading not in shows:
            continue
        item = ExperienceItem(
            heading=entry.heading,
            kind=entry.kind,
            dates=entry.dates.label() if entry.dates else None,
            shows=shows[entry.heading],
        )
        (projects if entry.kind in ("project", "open_source") else experience).append(item)

    notes = []
    if context.injection_noticed:
        notes.append(
            "Some text in the résumé or the posting reads like instructions to an AI. It was treated as plain text."
        )
    if context.timeline.overlaps:
        notes.append("Some roles overlap in time; overlapping months are counted once.")
    for text, problem in context.refused_criteria:
        notes.append(f'Not analysed: "{text}". {problem}')
    notes.append("This shows what your résumé says, not whether you're right for the job. Employers decide that.")

    return Analysis(
        job_title=context.job.title,
        company=context.job.company,
        resume=ResumeInfo(
            id=context.resume_row.id, file_name=context.resume_row.file_name, label=context.resume_row.label
        ),
        required_shown=sum(1 for item in required if item.status in SHOWN),
        required_total=len(required),
        preferred_shown=sum(1 for item in preferred if item.status in SHOWN),
        preferred_total=len(preferred),
        criteria=results,
        relevant_experience=experience,
        transferable=[criterion_result(item) for item in context.assessments if item.status == "related"],
        projects=projects,
        improvements=[found for item in context.assessments if (found := _improvement(item)) is not None],
        clarifications=[Clarification(message=item.message, question=item.question) for item in context.conflicts],
        experience_label=(
            f"{context.timeline.years_label} of dated work, overlaps counted once"
            if context.timeline.months
            else "No dated work experience found"
        ),
        notes=notes,
    )
