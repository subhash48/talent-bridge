"""Career Copilot, module F: interview preparation for one job, from the posting and the candidate's résumé.

Hirvello doesn't know any company's private interview process and never claims to: the questions come from what
the role asks for and what the candidate's résumé shows. Practice answers get coaching (two to four points),
never a score, a grade or a prediction, and are not stored.
"""

import re
import uuid

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.copilot import InterviewPrep, PracticeFeedback
from app.services.ai import structured
from app.services.ai.client import AIProvider
from app.services.ai.untrusted import fence
from app.services.copilot.context import CopilotContext
from app.services.copilot.grounding import strip_urls

STAGES = {
    "screening": "an initial screening conversation",
    "technical": "a technical interview",
    "behavioral": "a behavioural interview",
    "final": "a final-round conversation",
}
QUESTIONS_TO_ASK = [
    "What would success in this role look like after the first three months?",
    "How does the team plan, review and ship its work?",
    "What are the biggest challenges the team is working on right now?",
    "How do people on the team learn and grow?",
    "What are the next steps in the process, and when should I expect to hear back?",
]


def note(context: CopilotContext) -> str:
    return (
        f"Hirvello doesn't know {context.job.company}'s interview process. These questions come from the posting "
        "and your résumé, as practice."
    )


def rules_prep(context: CopilotContext) -> InterviewPrep:
    technical, project_discussion = [], []
    for assessment in context.assessments:
        term = assessment.criterion.terms[0] if assessment.criterion.terms else assessment.criterion.label
        if assessment.status in ("evidenced", "partially_evidenced") and assessment.evidence:
            # "as Backend Engineer, Acme", but "on Ledger, a budgeting app".
            found = assessment.evidence[0]
            at_work = found.context not in ("project", "open_source", "academic")
            technical.append(
                f"Walk me through how you used {term}"
                + (f" {'as' if at_work else 'on'} {found.entry}" if found.entry else "")
                + ": the problem, your approach and the trade-offs."
            )
        elif assessment.status == "related" and assessment.evidence:
            technical.append(
                f"You've worked with {assessment.evidence[0].term}. How would you get productive with {term}, and what would carry over?"
            )
        else:
            technical.append(
                f"This role uses {term}. What do you know about it, and how would you learn what you need?"
            )
    for entry in context.resume.entries:
        if entry.kind in ("project", "open_source", "job", "freelance", "internship") and len(project_discussion) < 3:
            project_discussion.append(
                f'Explain "{entry.heading}": what you built, the decisions you made, and what you\'d change now.'
            )
    behavioral = [
        "Tell me about a time you had to learn something quickly to deliver on time. What did you do?",
        "Describe a disagreement about a technical or design decision and how it was resolved.",
        "Tell me about a mistake you made at work, what you did about it and what changed afterwards.",
        "Describe a piece of work you're proud of. What was your part in it?",
    ]
    return InterviewPrep(
        technical=technical[:6],
        behavioral=behavioral,
        project_discussion=project_discussion,
        questions_to_ask=QUESTIONS_TO_ASK,
        generator="rules",
        note=note(context),
    )


class _PrepJSON(BaseModel):
    technical: list[str]
    behavioral: list[str]
    project_discussion: list[str]
    questions_to_ask: list[str]


SYSTEM = structured.system_prompt(
    "You help a job seeker prepare for an interview for one job, using only the job posting and their résumé.",
    "- You don't know the company's interview process. Never claim to, and never describe it.",
    "- Write practice questions an interviewer for this role could reasonably ask. No answers, no links.",
    "- Never predict outcomes or comment on the person's chances.",
)


async def prepare(
    session: AsyncSession, provider: AIProvider, context: CopilotContext, stage: str | None, user_id: uuid.UUID | None
) -> InterviewPrep:
    fallback = rules_prep(context)

    def check(answer: _PrepJSON) -> _PrepJSON:
        lists = (answer.technical, answer.behavioral, answer.project_discussion, answer.questions_to_ask)
        if any(not 2 <= len(items) <= 8 for items in lists):
            raise structured.Rejected("each list needs 2 to 8 questions")
        text = " ".join(" ".join(items) for items in lists).lower()
        if re.search(r"\b(their|the company's) (?:interview )?process (?:is|includes|has)\b", text):
            raise structured.Rejected("claims knowledge of the company's process")
        return _PrepJSON(
            **{name: [strip_urls(item)[:300] for item in items] for name, items in answer.model_dump().items()}
        )

    result = await structured.generate(
        provider,
        feature="copilot.interview",
        system=SYSTEM,
        prompt=(
            fence("job", f"{context.job.title} at {context.job.company}\n\n{context.job.description}", 6000)
            + "\n\n"
            + fence("resume", context.resume_text, 8000)
            + f"\n\nPrepare them for {STAGES.get(stage or '', 'an interview')}.\n"
            'Return a JSON object: {"technical": 4 to 6 questions about the role\'s requirements, "behavioral": 3 to 5, '
            '"project_discussion": 2 to 4 about projects or roles in the résumé, "questions_to_ask": 3 to 5 the candidate '
            "could ask the interviewer}."
        ),
        schema=_PrepJSON,
        fallback=lambda: _PrepJSON(
            **fallback.model_dump(include={"technical", "behavioral", "project_discussion", "questions_to_ask"})
        ),
        check=check,
        user_id=user_id,
        session=session,
    )
    return InterviewPrep(**result.value.model_dump(), generator=result.source, note=note(context))


_RESULT = re.compile(
    r"\b(result(?:ed)?|so that|which (?:meant|led)|improv\w*|reduc\w*|increas\w*|sav\w*|launched|shipped|outcome)\b|\d",
    re.IGNORECASE,
)
_SITUATION = re.compile(r"\b(when|at (?:my|our)|while|during|the (?:team|project|problem|situation))\b", re.IGNORECASE)


def rules_feedback(question: str, answer: str, terms: list[str]) -> PracticeFeedback:
    words = answer.split()
    points = []
    if len(words) < 60:
        points.append("Give more detail: set the scene in a sentence, then say what you did and what happened.")
    if not _SITUATION.search(answer):
        points.append("Start with the situation: where you were and what the problem was.")
    mine = len(re.findall(r"\bI\b", answer))
    ours = len(re.findall(r"\bwe\b", answer, re.IGNORECASE))
    if ours > mine:
        points.append('Say what you did yourself: use "I" for your part, and "we" only for the team\'s.')
    if not _RESULT.search(answer):
        points.append("End with the result: what changed because of your work, with a number if you have a real one.")
    if terms and not any(term.lower() in answer.lower() for term in terms):
        points.append(
            f"Link it to the role: it asks for {', '.join(terms[:2])}; mention them if your example involved them."
        )
    if not points:
        points.append(
            "This answer has a clear situation, your own actions and a result. Practise saying it in about two minutes."
        )
    return PracticeFeedback(points=points[:4], generator="rules")


class _FeedbackJSON(BaseModel):
    points: list[str]


async def feedback(
    session: AsyncSession,
    provider: AIProvider,
    context: CopilotContext,
    question: str,
    answer: str,
    user_id: uuid.UUID | None,
) -> PracticeFeedback:
    terms = [item.criterion.terms[0] for item in context.assessments if item.criterion.terms][:4]
    fallback = rules_feedback(question, answer, terms)

    def check(reply: _FeedbackJSON) -> _FeedbackJSON:
        if not 2 <= len(reply.points) <= 4:
            raise structured.Rejected("expected two to four points")
        if re.search(
            r"\b\d+\s*/\s*10\b|\bscore\b|\bgrade\b|\bout of\b|you will (?:get|be hired)",
            " ".join(reply.points),
            re.IGNORECASE,
        ):
            raise structured.Rejected("scored or predicted")
        return _FeedbackJSON(points=[strip_urls(point)[:300] for point in reply.points])

    result = await structured.generate(
        provider,
        feature="copilot.practice",
        system=structured.system_prompt(
            "You coach a job seeker on one practice interview answer.",
            "- Give 2 to 4 short, practical points: what works and what would make it stronger.",
            "- Never give a score, grade or rating, and never predict what interviewers will think.",
        ),
        prompt=(
            f"Role: {context.job.title} at {context.job.company}\n"
            + fence("question", question, 500)
            + "\n"
            + fence("answer", answer, 4000)
            + '\n\nReturn a JSON object: {"points": array of 2 to 4 strings}.'
        ),
        schema=_FeedbackJSON,
        fallback=lambda: _FeedbackJSON(points=fallback.points),
        check=check,
        user_id=user_id,
        session=session,
    )
    return PracticeFeedback(points=result.value.points, generator=result.source)
