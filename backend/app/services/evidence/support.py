"""How well each of a job's criteria is supported by what an applicant provided, and exactly where each piece of
support comes from.

Every criterion gets one of four levels from the material itself:

    no_information          nothing found. Missing evidence is unknown: not a finding about the person, and no
                            reason to reject anyone.
    mentioned_only          the thing is named (in a skills list, a summary, a bare mention) but no example of
                            using it is described. Naming it ten times is still naming it.
    described_with_example  the applicant described work that shows it: what the situation was, what was done or
                            what came of it.
    artifact_supplied       they also supplied a link to something for it. A link alone doesn't show who made it,
                            so this is never "verified".

A fifth, independently_verified, can't come from material at all: it exists only when an authorised reviewer
records how they verified it (EvidenceVerification), and it goes when that record is revoked.

What counts as support is deliberately narrow:

- A named technology or tool (a term Hirvello recognises as a skill) is supported only by a passage that names it,
  or one of its other spellings. A caching example that never says "Redis" can support "caching"; it can't
  support "Redis".
- A tool that only an example's list of tools names is a mention: the list says it was used, and nothing in the
  example describes using it. Otherwise every skill a job asks for could be typed into one list.
- A related skill of the same family, or an alternative pathway, is shown to the reviewer but is not support.
- How often a term appears, where someone studied and who employed them are never looked at.
- A passage a model pointed to counts only if it is in the applicant's material word for word (verified before it
  gets here) and is marked as mapped by AI, for a person to judge.

Every row that is evidence carries the exact excerpt and where it is: the span of the transcript or typed answer
(and the time in the recording), the reply to a follow-up question, the résumé line, or the detail the applicant
typed in themselves. A row never states anything the excerpt doesn't.
"""

import re
import uuid
from dataclasses import dataclass, field, replace
from typing import Any

from app.models import ApplicationEvidence
from app.services.evidence import skills
from app.services.evidence.criteria import Criterion
from app.services.evidence.matcher import NOT_FOUND, Assessment, Evidence
from app.services.intake import statements, text

NO_INFORMATION = "no_information"
MENTIONED_ONLY = "mentioned_only"
DESCRIBED = "described_with_example"
ARTIFACT = "artifact_supplied"
VERIFIED = "independently_verified"
RANK = {NO_INFORMATION: 0, MENTIONED_ONLY: 1, DESCRIBED: 2, ARTIFACT: 3, VERIFIED: 4}
LABELS = {
    NO_INFORMATION: "No information",
    MENTIONED_ONLY: "Mentioned only",
    DESCRIBED: "Described with an example",
    ARTIFACT: "Artifact supplied",
    VERIFIED: "Independently verified",
}
MAX_ROWS = 4
# How a screening run's own evidence marks a passage that comes from an application made by describing experience.
GUIDED_SECTION = "application"
GUIDED_NOTE = "From their application, as they confirmed it before sending."
MAX_CITED = 3
ACCEPTED_LABEL = "Accepted material from the candidate"
MENTION_CONTEXTS = frozenset({"listed", "summary", "academic"})
FIELD_LABELS = {
    "title": "what it was",
    "role": "their role",
    "employer": "where",
    "period": "when",
    "context": "the situation",
    "action": "what they did themselves",
    "outcome": "what came of it",
    "metric": "how it was measured",
    "artifact_url": "a link",
    "tools": "tools",
}
_ITEMS = re.compile(r"[,;|•·]|\s+and\s+|\s+/\s+")


@dataclass
class Found:
    """One piece of support for one criterion, before it is stored."""

    level: str
    source_type: str
    excerpt: str
    statement: str | None = None
    context: str | None = None
    individual_action: str | None = None
    tools: list[str] = field(default_factory=list)
    outcome: str | None = None
    metric: str | None = None
    source_id: uuid.UUID | None = None
    span_start: int | None = None
    span_end: int | None = None
    document_location: str | None = None
    t_start_ms: int | None = None
    t_end_ms: int | None = None
    candidate_corrected: bool = False
    unresolved_gaps: list[str] = field(default_factory=list)
    mapped_by: str = "rules"
    match: str = "exact"


def is_listing(line: str) -> bool:
    """A line that lists things rather than describing work: three or more short items, or only a few words."""
    items = [item.strip() for item in _ITEMS.split(line) if item.strip()]
    if len(items) >= 3 and sorted(len(item.split()) for item in items)[len(items) // 2] <= 3:
        return True
    return len(line.split()) < 5


def reads_as_example(passage: str) -> bool:
    """A passage with no structure read from it still describes work if it is a sentence of some length, not a
    list, and says more than what the person is or has ("I am an expert in X"). Anything else is a mention."""
    return len(passage.split()) >= 8 and not is_listing(passage) and not text.self_description(passage)


def _names(term: str, passage: str) -> bool:
    return bool(skills.term_pattern(term).search(passage))


def shows(term: str, passage: str) -> bool:
    """Whether a passage is about a criterion's term. A recognised skill must be named (by name or another
    spelling). Other words also match in another form: "cache" and "cached" for "caching". The intake uses the same
    test to decide which examples relate to a job, so what it offers is what the evidence will count."""
    if _names(term, passage):
        return True
    if skills.lookup(term) is not None:
        return False
    wanted = set(text.content_words(term))
    return bool(wanted) and wanted <= set(text.content_words(passage))


def _sentence_with(term: str, source: str) -> text.Span | None:
    for span in text.sentences(source):
        if shows(term, span.of(source)):
            return span
    return None


def _statement_level(statement: dict[str, Any]) -> str:
    if statements.value(statement, "artifact_url"):
        return ARTIFACT
    # An example says what the situation was, what was done or what came of it. Only saying what one is or has
    # ("I am an expert in X"), however it was entered, names the thing without showing it.
    described = any(
        value and not text.self_description(value)
        for value in (statements.value(statement, name) for name in ("action", "outcome", "context"))
    )
    return DESCRIBED if described else MENTIONED_ONLY


def _from_statement(statement: dict[str, Any], **where: Any) -> Found:
    return Found(
        level=_statement_level(statement),
        statement=statements.quote_text(statement) or statements.summary(statement),
        context=statements.value(statement, "context"),
        individual_action=statements.value(statement, "action"),
        tools=statements.tools(statement),
        outcome=statements.value(statement, "outcome"),
        metric=statements.value(statement, "metric"),
        candidate_corrected=bool(statements.corrected(statement)),
        unresolved_gaps=statements.gaps(statement),
        **where,
    )


def _timed(found: Found, source: dict[str, Any]) -> Found:
    """Where a span of a transcript was said in the recording."""
    if found.source_type == "transcript" and found.span_start is not None and found.span_end is not None:
        found.t_start_ms, found.t_end_ms = text.spoken_at(
            source.get("segments") or [], found.span_start, found.span_end
        )
    return found


def _in_statement(
    criterion: Criterion, statement: dict[str, Any], source: dict[str, Any], questions: dict[str, dict[str, Any]]
) -> Found | None:
    """Where one example supports a criterion, looking first at the applicant's own words: the passage they said,
    their reply to a follow-up question, a detail they typed in, and then a detail read from the answer (which is
    cited at the place in the answer that names it). Last, the example's list of tools: see _named_as_tool."""
    kind = source.get("kind") or "typed_answer"
    answer = source.get("text") or ""
    quote = statement.get("quote")
    for term in criterion.terms:
        if quote and shows(term, quote["text"]):
            return _timed(
                _from_statement(
                    statement, source_type=kind, excerpt=quote["text"], span_start=quote["start"], span_end=quote["end"]
                ),
                source,
            )
    parts: list[tuple[str, str, dict[str, Any]]] = [
        (name, item.get("value") or "", item) for name, item in (statement.get("fields") or {}).items()
    ]
    read: list[str] = []
    for term in criterion.terms:
        for name, value, item in parts:
            if not value or not shows(term, value):
                continue
            origin = item.get("source")
            if item.get("edited") or origin in ("candidate", "profile"):
                return _from_statement(
                    statement,
                    source_type="candidate_entry",
                    excerpt=value,
                    document_location=f"{_entered(item)}: {FIELD_LABELS[name]}",
                )
            if origin == "clarification":
                ref = item.get("ref") or {}
                question = questions.get(str(ref.get("clarification_id")), {})
                return _from_statement(
                    statement,
                    source_type="clarification",
                    excerpt=value,
                    span_start=ref.get("start"),
                    span_end=ref.get("end"),
                    document_location=f'Their reply to "{question.get("question", "a follow-up question")}"',
                )
            read.append(term)
    # A detail read from the answer: cite the answer itself, where it says so.
    for term in read:
        span = _sentence_with(term, answer)
        if span is not None:
            return _timed(
                _from_statement(
                    statement, source_type=kind, excerpt=span.of(answer), span_start=span.start, span_end=span.end
                ),
                source,
            )
        if quote:
            return _timed(
                _from_statement(
                    statement, source_type=kind, excerpt=quote["text"], span_start=quote["start"], span_end=quote["end"]
                ),
                source,
            )
    return _named_as_tool(criterion, statement, source)


def _entered(item: dict[str, Any]) -> str:
    """Where a detail the applicant put in themselves comes from."""
    if item.get("source") == "profile" and not item.get("edited"):
        return "From their career profile, confirmed in an earlier application"
    return "Entered by the candidate while reviewing"


def _named_as_tool(criterion: Criterion, statement: dict[str, Any], source: dict[str, Any]) -> Found | None:
    """A criterion that only an example's list of tools names. The list says the tool was used; nothing in the
    example describes using it. That is a mention, however good the example is, or every skill a job asks for
    could be typed into one list. Where the answer's own sentence about the tool describes work, that sentence is
    the example."""
    tools = statement.get("tools") or {}
    listed = ", ".join(statements.tools(statement))
    term = next((term for term in criterion.terms if listed and shows(term, listed)), None)
    if term is None:
        return None
    if tools.get("edited") or tools.get("source") in ("candidate", "profile"):
        return Found(
            level=MENTIONED_ONLY,
            source_type="candidate_entry",
            statement=listed,
            excerpt=listed,
            document_location=f"{_entered(tools)}: {FIELD_LABELS['tools']}",
            candidate_corrected=bool(tools.get("edited")),
        )
    answer = source.get("text") or ""
    span = _sentence_with(term, answer) if answer else None
    if span is None:
        return None
    passage = span.of(answer)
    where: dict[str, Any] = {
        "source_type": source.get("kind") or "typed_answer",
        "excerpt": passage,
        "span_start": span.start,
        "span_end": span.end,
    }
    if reads_as_example(passage):
        return _timed(_from_statement(statement, **where), source)
    return _timed(Found(level=MENTIONED_ONLY, statement=passage, **where), source)


def _containing(snapshot: dict[str, Any], span: text.Span) -> dict[str, Any] | None:
    """The example whose passage a span of the answer falls in."""
    for statement in snapshot.get("statements", []):
        quote = statement.get("quote")
        if quote and quote["start"] < span.end and span.start < quote["end"]:
            return statement
    return None


def _from_submission(criterion: Criterion, snapshot: dict[str, Any]) -> list[Found]:
    source = snapshot.get("source") or {}
    answer = source.get("text") or ""
    kind = source.get("kind") or "typed_answer"
    questions = {item["id"]: item for item in snapshot.get("clarifications", [])}
    found = [
        hit
        for statement in snapshot.get("statements", [])
        if (hit := _in_statement(criterion, statement, source, questions)) is not None
    ]
    if found:
        return found
    # Nothing structured shows it. The answer itself may still say it: the sentence is cited as it stands.
    for term in criterion.terms:
        span = _sentence_with(term, answer) if answer else None
        if span is not None:
            passage = span.of(answer)
            return [
                _timed(
                    Found(
                        level=DESCRIBED if reads_as_example(passage) else MENTIONED_ONLY,
                        source_type=kind,
                        statement=passage,
                        excerpt=passage,
                        span_start=span.start,
                        span_end=span.end,
                    ),
                    source,
                )
            ]
        if any(shows(term, str(skill)) for skill in snapshot.get("skills", [])):
            named = next(str(skill) for skill in snapshot.get("skills", []) if shows(term, str(skill)))
            return [
                Found(
                    level=MENTIONED_ONLY,
                    source_type="candidate_entry",
                    statement=named,
                    excerpt=named,
                    document_location="Listed by the candidate as a skill",
                )
            ]
    return []


def _place(item: Found) -> str:
    """Where in the application a passage is, as a heading for the screening record."""
    if item.source_type == "transcript":
        if item.t_start_ms is None:
            return "Their recorded answer"
        return f"Their recorded answer, at {item.t_start_ms // 60000}:{item.t_start_ms // 1000 % 60:02d}"
    if item.source_type == "typed_answer":
        return "Their written answer"
    return item.document_location or "Their application"


def from_submission(criterion: Criterion, snapshot: dict[str, Any] | None) -> list[Found]:
    """What the application itself supports for one criterion: nothing from a résumé or other material."""
    return _from_submission(criterion, snapshot) if snapshot else []


def align(assessment: Assessment, guided: list[Found], *, listed_counts: bool = True) -> Assessment:
    """A screening run's reading of one criterion, brought into line with what the application itself supports,
    so a criterion never reads two ways on one screen (or one way to the hiring team and another to the candidate).

    The run reads a résumé's lines. It doesn't read an application made by describing experience: that has its own
    structure (which passage an example rests on, what the applicant typed in, what they replied to a follow-up
    question), read above. Its support becomes the run's status like this:

        described with an example,   shown. Where the criterion asks for a number of years: partly shown, since
        or an artifact supplied      years are counted only from dated work in a résumé
        mentioned only               partly shown, exactly as a skill that a résumé only lists (not shown where
                                     the job doesn't count listing alone)

    A reading the résumé or accepted material already supports is never lowered, and a qualification marked as
    worth verifying stays so. The passages are added to the run's evidence, so its record shows where the status
    comes from."""
    if not guided:
        return assessment
    criterion = assessment.criterion
    described = level_of(guided) in (DESCRIBED, ARTIFACT)
    status, explanation = assessment.status, assessment.explanation
    if status == "needs_verification":
        pass
    elif criterion.min_years is not None:
        if status in ("not_evidenced", "related"):
            status = "partially_evidenced"
            explanation = (
                f"{'Described with an example' if described else 'Named'} in their application. The job asks for "
                f"{criterion.min_years}+ years, and years are counted only from dated work in a résumé."
            )
    elif described:
        if status != "evidenced":
            status, explanation = "evidenced", "Described with an example in their application."
    elif status in ("not_evidenced", "related"):
        if listed_counts:
            status, explanation = "partially_evidenced", "Named in their application, with no example of using it."
        elif status == "not_evidenced":
            explanation = "Only named in their application; naming alone isn't counted for this job."
    cited = [
        Evidence(
            quote=item.excerpt,
            start=item.span_start or 0,
            end=item.span_end or 0,
            source="candidate_submission",
            section=GUIDED_SECTION,
            context="application",
            term=next((term for term in criterion.terms if shows(term, item.excerpt)), criterion.label),
            match="exact",
            entry=_place(item),
            note=GUIDED_NOTE,
        )
        for item in guided[:MAX_CITED]
    ]
    return replace(assessment, status=status, explanation=explanation, evidence=[*assessment.evidence, *cited])


def unfound(assessment: Assessment, *, resume: bool) -> Assessment:
    """A criterion nothing was found for, in an application made by describing experience: the run's record says
    where it looked, which is the application (and a résumé only if one came with it)."""
    if assessment.status != "not_evidenced" or assessment.explanation != NOT_FOUND:
        return assessment
    where = "their application or résumé" if resume else "their application"
    return replace(
        assessment, explanation=f"Not found in {where}. It may be worded differently, or worth asking about."
    )


def _resume_level(context: str, quote: str) -> str:
    """A résumé line is an example when it says what was done. A skills list, a summary, a line that only lists
    things and one that only says what the person is ("Highly experienced with Redis") name the thing."""
    if context in MENTION_CONTEXTS or is_listing(quote) or text.self_description(quote):
        return MENTIONED_ONLY
    return DESCRIBED


def _location(entry: dict[str, Any]) -> str:
    parts = [str(entry.get("section") or "").replace("_", " ").capitalize(), entry.get("entry"), entry.get("dates")]
    return " · ".join(str(part) for part in parts if part)


def _from_material(entry: dict[str, Any], resume_id: uuid.UUID | None) -> Found | None:
    """Support from the résumé or from material the candidate sent and the team accepted, as the screening run's
    own evidence recorded it. Only a direct match is support."""
    if entry.get("match") != "exact" or entry.get("section") == "suggested":
        return None
    quote = str(entry.get("quote") or "")
    if not quote.strip():
        return None
    if entry.get("source") == "resume":
        return Found(
            level=_resume_level(str(entry.get("context")), quote),
            source_type="resume",
            source_id=resume_id,
            statement=quote,
            excerpt=quote,
            span_start=entry.get("start"),
            span_end=entry.get("end"),
            document_location=_location(entry),
        )
    if entry.get("section") == GUIDED_SECTION:
        return None  # the application's own answer is read from its snapshot, with its structure
    return Found(
        level=DESCRIBED if reads_as_example(quote) else MENTIONED_ONLY,
        source_type="accepted_material" if entry.get("entry") == ACCEPTED_LABEL else "application_answer",
        statement=quote,
        excerpt=quote,
        span_start=entry.get("start"),
        span_end=entry.get("end"),
        document_location=str(entry.get("entry") or ""),
    )


def _suggested(
    criterion: Criterion,
    passage: str,
    snapshot: dict[str, Any] | None,
    resume_text: str,
    resume_id: uuid.UUID | None,
) -> Found | None:
    """A passage a model pointed to, already checked to be in the material word for word. It supports a criterion
    about a named technology only if it names that technology."""
    named = [term for term in criterion.terms if skills.lookup(term) is not None]
    if named and not any(_names(term, passage) for term in named):
        return None
    source = (snapshot or {}).get("source") or {}
    answer = source.get("text") or ""
    span = text.locate(passage, answer) if answer else None
    if span is not None and snapshot is not None:
        statement = _containing(snapshot, span)
        where = {
            "source_type": source.get("kind") or "typed_answer",
            "excerpt": span.of(answer),
            "span_start": span.start,
            "span_end": span.end,
            "mapped_by": "ai",
            "match": "suggested",
        }
        if statement is not None:
            return _timed(_from_statement(statement, **where), source)
        level = DESCRIBED if reads_as_example(passage) else MENTIONED_ONLY
        return _timed(Found(level=level, statement=span.of(answer), **where), source)
    span = text.locate(passage, resume_text) if resume_text else None
    if span is None:
        return None
    line = span.of(resume_text)
    return Found(
        level=_resume_level("", line),
        source_type="resume",
        source_id=resume_id,
        statement=line,
        excerpt=line,
        span_start=span.start,
        span_end=span.end,
        document_location="Résumé",
        mapped_by="ai",
        match="suggested",
    )


def find(
    criterion: Criterion,
    evidence: list[dict[str, Any]],
    *,
    snapshot: dict[str, Any] | None,
    resume_text: str = "",
    resume_id: uuid.UUID | None = None,
) -> list[Found]:
    """Everything that supports one criterion, strongest kind first, at most MAX_ROWS. Empty: no information."""
    found: list[Found] = []
    if snapshot:
        found += _from_submission(criterion, snapshot)
    for entry in evidence:
        if entry.get("section") == "suggested":
            hit = _suggested(criterion, str(entry.get("quote") or ""), snapshot, resume_text, resume_id)
        else:
            hit = _from_material(entry, resume_id)
        if hit is not None and not any(
            (hit.source_type, hit.span_start, hit.excerpt) == (other.source_type, other.span_start, other.excerpt)
            for other in found
        ):
            found.append(hit)
    found.sort(key=lambda item: -RANK[item.level])  # stable: equal levels keep the order they were found in
    return found[:MAX_ROWS]


def level_of(found: list[Found] | list[ApplicationEvidence]) -> str:
    """The level the material supports: the strongest kind among its pieces."""
    levels = [item.level if isinstance(item, Found) else item.support_level for item in found]
    return max(levels, key=lambda level: RANK[level], default=NO_INFORMATION)


def rows(
    *,
    application_id: uuid.UUID,
    run_id: uuid.UUID,
    version_id: uuid.UUID,
    assessments: list[Assessment],
    snapshot: dict[str, Any] | None,
    resume_text: str,
    resume_id: uuid.UUID | None,
) -> list[ApplicationEvidence]:
    """The evidence rows for one screening run: for every criterion, its support or one row saying there is none."""
    out: list[ApplicationEvidence] = []
    for assessment in assessments:
        evidence = [item.__dict__ for item in assessment.evidence]
        found = find(assessment.criterion, evidence, snapshot=snapshot, resume_text=resume_text, resume_id=resume_id)
        base = {
            "application_id": application_id,
            "run_id": run_id,
            "criteria_version_id": version_id,
            "criterion_id": assessment.criterion.id,
        }
        if not found:
            out.append(
                ApplicationEvidence(id=uuid.uuid4(), position=0, support_level=NO_INFORMATION, match="none", **base)
            )
            continue
        for position, item in enumerate(found):
            out.append(
                ApplicationEvidence(
                    id=uuid.uuid4(),
                    position=position,
                    support_level=item.level,
                    statement=item.statement,
                    context=item.context,
                    individual_action=item.individual_action,
                    tools=item.tools,
                    outcome=item.outcome,
                    metric=item.metric,
                    source_type=item.source_type,
                    source_id=item.source_id,
                    excerpt=item.excerpt,
                    span_start=item.span_start,
                    span_end=item.span_end,
                    document_location=item.document_location,
                    t_start_ms=item.t_start_ms,
                    t_end_ms=item.t_end_ms,
                    candidate_corrected=item.candidate_corrected,
                    unresolved_gaps=item.unresolved_gaps,
                    mapped_by=item.mapped_by,
                    match=item.match,
                    **base,
                )
            )
    return out


def derive(
    results: list[dict[str, Any]], resume_text: str = "", criteria: dict[str, Criterion] | None = None
) -> dict[str, list[Found]]:
    """The same support for a screening run made before evidence rows were kept, read from the run's own results.
    Given the run's criteria, a passage a model pointed to is held to the same rule as in a new run."""
    return {
        str(item["criterion_id"]): find(
            (criteria or {}).get(str(item["criterion_id"]))
            or Criterion.from_dict({"id": item["criterion_id"], "label": item.get("label", ""), "terms": []}),
            list(item.get("evidence") or []),
            snapshot=None,
            resume_text=resume_text,
        )
        for item in results
    }
