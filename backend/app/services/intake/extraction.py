"""Typed details read out of a candidate's answer, each one checked against the words it claims to rest on.

A model proposes work examples; this module decides what is kept. An example is kept only if its quote is in the
answer word for word, and each of its fields only if the answer carries it: a number that isn't in the answer, a
tool or an employer the answer never names, or a sentence the answer doesn't support is dropped and counted, never
shown. What the candidate said is data inside a fence, never an instruction to the model (services/ai/untrusted.py).

When no model is available nothing is invented in its place: the candidate's own words stand as the source, and
they can add examples by hand.
"""

from typing import Any

from pydantic import BaseModel, Field

from app.services.ai import structured
from app.services.ai.untrusted import fence
from app.services.intake import statements, text

ANSWER_LIMIT = 12_000

SYSTEM = structured.system_prompt(
    "You read a job applicant's own answer about their experience and list the work examples it describes.",
    "- Use only what the answer says. Never add, infer, round, combine, improve or complete a fact.",
    '- "quote" is the exact passage the example rests on, copied character for character from the answer.',
    '- "action" is only what the person says they did themselves ("I ..."). If the answer credits a group ("we", '
    '"our team") or no one, leave it null.',
    '- "metric" is how a result was measured, with the numbers exactly as stated. If the answer gives no '
    "measurement, leave it null. Never calculate or estimate one.",
    "- Leave a field null when the answer doesn't state it. An empty list is a correct result.",
    "- Never judge, score, rank or describe the person, and never comment on how they speak or write.",
)

SHAPE = (
    'Return one JSON object: {"statements": [{"quote": exact passage, "title": short name of the work or null, '
    '"role": their job title or null, "employer": the organisation or null, "period": when, as stated, or null, '
    '"context": the situation or project or null, "action": what they did themselves or null, "tools": [named '
    'tools or technologies], "outcome": what resulted, as stated, or null, "metric": how it was measured or null}], '
    '"skills": [skills the answer names]}.'
)


class ExtractedStatement(BaseModel):
    quote: str = Field(max_length=1500)
    title: str | None = Field(default=None, max_length=300)
    role: str | None = Field(default=None, max_length=300)
    employer: str | None = Field(default=None, max_length=300)
    period: str | None = Field(default=None, max_length=200)
    context: str | None = Field(default=None, max_length=2000)
    action: str | None = Field(default=None, max_length=2000)
    tools: list[str] = Field(default_factory=list, max_length=30)
    outcome: str | None = Field(default=None, max_length=2000)
    metric: str | None = Field(default=None, max_length=1000)


class Extracted(BaseModel):
    statements: list[ExtractedStatement] = Field(default_factory=list, max_length=40)
    skills: list[str] = Field(default_factory=list, max_length=80)


def prompt(answer: str, job_title: str) -> str:
    return f"The job applied for: {fence('job title', job_title, 200)}\n\n{fence('applicant answer', answer, ANSWER_LIMIT)}\n\n{SHAPE}"


class Checked:
    """What survived the check, and how many of the model's claims didn't."""

    def __init__(self) -> None:
        self.statements: list[dict[str, Any]] = []
        self.skills: list[str] = []
        self.unsupported = 0


def check(answer: str, proposed: Extracted) -> Checked:
    """Keep only what the answer itself carries. Deterministic: the same proposal and answer always give the same
    result."""
    kept = Checked()
    seen: set[tuple[int, int]] = set()
    for item in proposed.statements:
        span = text.locate(item.quote, answer)
        if span is None:
            kept.unsupported += 1
            continue
        if (span.start, span.end) in seen:
            continue
        seen.add((span.start, span.end))
        if len(kept.statements) >= statements.MAX_STATEMENTS:
            break
        statement = statements.empty(f"s{len(kept.statements) + 1}", "extracted")
        statement["quote"] = {"text": span.of(answer), "start": span.start, "end": span.end}
        # Names, dates and tools must be named in the answer. A sentence must be carried by one place in it (one or
        # two neighbouring sentences, with every number): words picked from all over the answer aren't something
        # the person said. A name for the example is made only of words from its own passage. The candidate's own
        # part must also be something they did, said in their own voice: a group's work is never theirs by default,
        # and "I am an expert in X" is a claim, not an action.
        for name, proposed_value, test in (
            ("title", item.title, lambda value: _carried(value, answer, threshold=1.0, within=span, reach=1)),  # noqa: B023
            ("role", item.role, lambda value: text.mentions(value, answer)),
            ("employer", item.employer, lambda value: text.mentions(value, answer)),
            ("period", item.period, lambda value: text.mentions(value, answer)),
            ("context", item.context, lambda value: _carried(value, answer)),
            ("action", item.action, lambda value: _own_action(value, answer)),
            ("outcome", item.outcome, lambda value: _carried(value, answer)),
            # How it was measured, not the size of the result again: "by 40%" alone is the outcome.
            ("metric", item.metric, lambda value: _carried(value, answer) and text.states_measurement(value)),
        ):
            if proposed_value is None or not proposed_value.strip():
                continue
            if test(proposed_value):
                statement["fields"][name] = statements.field(proposed_value[: statements.LIMITS[name]], "answer")
            else:
                kept.unsupported += 1
        named = [tool for tool in item.tools if tool.strip() and text.mentions(tool, answer)]
        kept.unsupported += len([tool for tool in item.tools if tool.strip()]) - len(named)
        statements.set_tools(statement, named, by_candidate=False)
        statement["tools"]["source"] = "answer"
        kept.statements.append(statement)
    for skill in proposed.skills:
        if skill.strip() and text.mentions(skill, answer):
            kept.skills.append(" ".join(skill.split())[:60])
        elif skill.strip():
            kept.unsupported += 1
    kept.skills = list(dict.fromkeys(kept.skills))[: statements.MAX_SKILLS]
    return kept


def _carried(value: str, answer: str, **where: Any) -> bool:
    return text.carried(value, answer, **where) is not None


def _own_action(action: str, answer: str) -> bool:
    """An action counts as the person's own only where the answer says it, in the first person, as something they
    did: "we shipped it" never becomes "shipped it" in their name, and "I am an expert in X" isn't an action."""
    place = text.carried(action, answer)
    words = set(text.content_words(action))
    if place is None or not words:
        return False
    passage = place.of(answer)
    own: set[str] = set()
    for sentence in text.sentences(passage):
        said = sentence.of(passage)
        if not text.self_description(said):  # what they say they are or have isn't something they did
            own |= text.own_words(said)
    return len(words & own) / len(words) >= 0.6
