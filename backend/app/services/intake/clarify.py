"""Follow-up questions on an application: at most three, one at a time, only about a fact a described example
leaves out.

Rules decide what may be asked, never a model. Two things can be missing from a work example: the candidate's own
part in work credited to a group or to no one, and how a quantified result was measured. Each has a plain, neutral
question. A model may reword a question to fit the example, but its wording is used only if it passes the checks
here (short, one question, no numbers, nothing about the person, nothing that tests knowledge or comments on how
they speak); otherwise the plain question stands.

A candidate can answer, skip, or say they don't know or can't share it. A skipped or unknown fact stays unknown: it
is never filled in, estimated or asked again, and the hiring team only ever sees that it isn't stated. "Not asked
again" holds across applications too: the example remembers which questions were declined (statements.declined),
their career profile keeps that, and an example that only comes from the profile is never asked about at all, since
the candidate confirmed it as it stands when they sent it before.
"""

import re
import uuid
from typing import Any

from pydantic import BaseModel, Field

from app.models.base import utcnow
from app.services.ai import structured
from app.services.ai.untrusted import fence
from app.services.evidence import support
from app.services.evidence.criteria import Criterion, policy_problem
from app.services.intake import statements, text

MAX_QUESTIONS = 3
ANSWER_LIMIT = 2000
QUESTIONS = {
    statements.PERSONAL_CONTRIBUTION: "Which part of this did you personally do?",
    statements.MEASUREMENT: "How did you measure that result?",
}
OPEN, ANSWERED, SKIPPED, UNKNOWN, RESOLVED = "open", "answered", "skipped", "unknown", "resolved"

_QUIZ = re.compile(
    r"\b(?:what is|what are|what's|define|explain|describe how|how does|how do|how would|difference between|"
    r"why is|why does|write|solve|implement|code|algorithm|complexity|walk me through)\b",
    re.IGNORECASE,
)
_ABOUT_DELIVERY = re.compile(
    r"\b(?:accent|voice|speak\w*|spoke|pronounc\w*|nervous|confiden\w*|appearance|camera|look\w*|sound\w*|"
    r"fluent|fluency|english|grammar|honest\w*|truth\w*|lying|really|actually|prove)\b",
    re.IGNORECASE,
)

SYSTEM = structured.system_prompt(
    "You word short follow-up questions for a job applicant about one of their own work examples.",
    '- Each question asks only for the missing fact its "gap" names: personal_contribution (what they did '
    "themselves) or measurement (how the stated result was measured).",
    "- One short, neutral question each, under 25 words. No numbers, no suggested answers, no assumptions, no "
    "praise and no doubt.",
    "- Never ask about anything else: not technical knowledge, not opinions, not anything about the person, their "
    "circumstances or how they communicate.",
)


class WordedQuestion(BaseModel):
    statement_id: str = Field(max_length=20)
    gap: str = Field(max_length=40)
    question: str = Field(max_length=400)


class Worded(BaseModel):
    questions: list[WordedQuestion] = Field(default_factory=list, max_length=10)


def acceptable(question: str) -> bool:
    """Whether a model's wording may be shown: one short neutral question about the work and nothing else."""
    cleaned = " ".join(question.split())
    if not 12 <= len(cleaned) <= 180 or not cleaned.endswith("?") or cleaned.count("?") != 1:
        return False
    if re.search(r"\d", cleaned) or _QUIZ.search(cleaned) or _ABOUT_DELIVERY.search(cleaned):
        return False
    return policy_problem(cleaned) is None


def _relevant(statement: dict[str, Any], criteria: list[Criterion]) -> bool:
    """Whether an example is about something the job's criteria name, by the test evidence mapping uses: a
    recognised skill must be named, and other words count in another form ("cache" for "Caching")."""
    words = " ".join(
        part
        for part in (
            statements.basis(statement),
            statements.value(statement, "action"),
            statements.value(statement, "title"),
            " ".join(statements.tools(statement)),
        )
        if part
    )
    return any(support.shows(term, words) for criterion in criteria for term in criterion.terms)


def plan(details: dict[str, Any], criteria: list[Criterion]) -> list[dict[str, Any]]:
    """The questions for the examples this answer describes, most job-related first: zero to three. Never about
    an example that only comes from the career profile, and never one the candidate declined before."""
    included = [
        item for item in details.get("statements", []) if item.get("include", True) and item.get("origin") != "profile"
    ]
    ordered = sorted(included, key=lambda item: 0 if _relevant(item, criteria) else 1)
    questions: list[dict[str, Any]] = []
    for statement in ordered:
        for gap in statements.gaps(statement):
            if gap in statements.declined(statement):
                continue
            if len(questions) >= MAX_QUESTIONS:
                return questions
            questions.append(
                {
                    "id": f"c{len(questions) + 1}-{uuid.uuid4().hex[:8]}",
                    "statement_id": statement["id"],
                    "gap": gap,
                    "question": QUESTIONS[gap],
                    "worded_by": "rules",
                    "status": OPEN,
                    "answer": None,
                    "asked_at": None,
                    "answered_at": None,
                }
            )
    return questions


def wording_prompt(details: dict[str, Any], questions: list[dict[str, Any]]) -> str:
    by_id = {item["id"]: item for item in details.get("statements", [])}
    blocks = []
    for question in questions:
        statement = by_id.get(question["statement_id"])
        if statement is None:
            continue
        blocks.append(
            f"statement_id: {question['statement_id']}\ngap: {question['gap']}\n"
            + fence("work example", statements.basis(statement), 1200)
        )
    return (
        "\n\n".join(blocks)
        + '\n\nReturn one JSON object: {"questions": [{"statement_id", "gap", "question"}]}, one per block above.'
    )


def reword(questions: list[dict[str, Any]], proposed: Worded) -> int:
    """Use a model's wording where it passes; keep the plain question where it doesn't. Returns how many passed.
    A model can't add a question, change what one is about or drop one."""
    offered = {(item.statement_id, item.gap): item.question for item in proposed.questions}
    used = 0
    for question in questions:
        wording = offered.get((question["statement_id"], question["gap"]))
        if wording and acceptable(wording):
            question["question"] = " ".join(wording.split())
            question["worded_by"] = "ai"
            used += 1
    return used


def current(questions: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The one question to show now: the first still open."""
    return next((question for question in questions if question["status"] == OPEN), None)


def respond(
    details: dict[str, Any], questions: list[dict[str, Any]], question_id: str, choice: str, answer: str | None
) -> dict[str, Any] | None:
    """Record the candidate's reply to the current question and put what it says into the example it is about.

    The reply goes in word for word: where it says both what they did and how it was measured, each part goes to
    its own field, cut at the point the reply itself joins them. Returns the question, or None if it isn't the
    current one (a repeat of an earlier reply changes nothing)."""
    question = current(questions)
    if question is None or question["id"] != question_id:
        return None
    now = utcnow().isoformat()
    question["asked_at"] = question["asked_at"] or now
    question["answered_at"] = now
    statement = next((item for item in details.get("statements", []) if item["id"] == question["statement_id"]), None)
    if choice != "answer" or not (answer or "").strip():
        question["status"] = SKIPPED if choice == "skip" else UNKNOWN
        if statement is not None:
            statements.decline(statement, question["gap"])
        return question
    reply = " ".join((answer or "").split())[:ANSWER_LIMIT]
    question["status"] = ANSWERED
    question["answer"] = reply
    if statement is None:
        return question

    def put(name: str, span: text.Span | None) -> None:
        if span is None or statements.value(statement, name):
            return
        passage = span.of(reply)
        start = span.start + len(passage) - len(passage.lstrip(" .,;"))
        words = passage.strip(" .,;")[: statements.LIMITS[name]]
        if not words:
            return
        statement["fields"][name] = statements.field(
            words, "clarification", {"clarification_id": question["id"], "start": start, "end": start + len(words)}
        )

    action, measure = text.split_action_and_measure(reply)
    if question["gap"] == statements.PERSONAL_CONTRIBUTION:
        # "We rebuilt it together" is a reply, but it still isn't their own part: only their own words go there.
        if action is not None and (text.first_person(action.of(reply)) or not text.team_language(action.of(reply))):
            put("action", action)
        put("metric", measure)
    else:
        whole = text.Span(0, len(reply))
        if measure is not None and action is not None and text.first_person(action.of(reply)):
            put("metric", measure)
            put("action", action)
        else:
            put("metric", whole)
    # A reply that also answered a later question about the same example: that one isn't asked.
    still = set(statements.gaps(statement))
    for other in questions:
        if other["status"] == OPEN and other["statement_id"] == statement["id"] and other["gap"] not in still:
            other["status"] = RESOLVED
    return question
