"""A work example as a candidate described it, field by field, with where each field came from.

    statement = {
        "id": "s1",
        "origin": "extracted" | "candidate" | "profile",   who made the item
        "include": True,                                    the candidate can leave one out of this application
        "quote": {"text", "start", "end"} | None,           the exact passage of their answer it rests on
        "fields": {name: field},                            title, role, employer, period, context, action, outcome,
                                                            metric, artifact_url
        "tools": {"value": [...], "source", "edited", "original"},
    }
    field = {"value", "source", "edited", "original", "ref"}

`declined` (optional) lists the follow-up questions about this piece of work the candidate chose not to answer.
`changed` (optional) is true once the candidate has changed the example on the review page, whether by including it,
leaving it out or editing a detail: the page uses it to know where they were. It is not part of what is sent, and it
is not `touched()` below, which asks whether they put words of their own into it.

A field's `source` says whose words it is: "answer" (what they said or typed in their answer), "clarification" (their
reply to a follow-up question; `ref` points at the reply and the span), "candidate" (typed in by them while
reviewing) or "profile" (brought from their own career profile). `edited` is true once the candidate changes it,
and `original` keeps what was there before, so a correction is always told apart from what was read.

Ownership and gaps are never stored: they are read from the fields each time, so they can't go stale.
"""

from typing import Any

from app.services.intake import text

FIELDS = ("title", "role", "employer", "period", "context", "action", "outcome", "metric", "artifact_url")
LIMITS = {
    "title": 160,
    "role": 160,
    "employer": 160,
    "period": 80,
    "context": 1200,
    "action": 1200,
    "outcome": 800,
    "metric": 400,
    "artifact_url": 500,
}
MAX_STATEMENTS = 12
MAX_TOOLS = 12
MAX_SKILLS = 30
SOURCES = ("answer", "clarification", "candidate", "profile")

PERSONAL_CONTRIBUTION = "personal_contribution"
MEASUREMENT = "measurement"
GAP_LABELS = {
    PERSONAL_CONTRIBUTION: "What they did themselves isn't stated.",
    MEASUREMENT: "How the result was measured isn't stated.",
}


def field(value: str | None, source: str, ref: dict[str, Any] | None = None) -> dict[str, Any]:
    cleaned = " ".join(value.split()) if isinstance(value, str) else None
    return {"value": cleaned or None, "source": source, "edited": False, "original": None, "ref": ref}


def empty(statement_id: str, origin: str) -> dict[str, Any]:
    source = "profile" if origin == "profile" else "candidate" if origin == "candidate" else "answer"
    return {
        "id": statement_id,
        "origin": origin,
        "include": True,
        "quote": None,
        "fields": {name: field(None, source) for name in FIELDS},
        "tools": {"value": [], "source": source, "edited": False, "original": None},
    }


def value(statement: dict[str, Any], name: str) -> str | None:
    found = (statement.get("fields") or {}).get(name) or {}
    result = found.get("value")
    return result if isinstance(result, str) and result.strip() else None


def tools(statement: dict[str, Any]) -> list[str]:
    return [tool for tool in (statement.get("tools") or {}).get("value") or [] if isinstance(tool, str)]


def quote_text(statement: dict[str, Any]) -> str:
    return ((statement.get("quote") or {}).get("text")) or ""


def basis(statement: dict[str, Any]) -> str:
    """The words the statement's claim rests on: the quoted passage, the outcome and the context."""
    return " ".join(
        part for part in (quote_text(statement), value(statement, "outcome"), value(statement, "context")) if part
    )


def ownership(statement: dict[str, Any]) -> str:
    """individual: they say what they did themselves. team: only a group is credited. unknown: not stated."""
    if value(statement, "action"):
        return "individual"
    return "team" if text.team_language(basis(statement)) else "unknown"


def gaps(statement: dict[str, Any]) -> list[str]:
    """What a described example leaves unstated. Only two things are ever asked about: the person's own part in
    work credited to a group or to no one, and how a quantified result was measured."""
    found = []
    claim = basis(statement)
    if not value(statement, "action") and (text.team_language(claim) or value(statement, "outcome")):
        found.append(PERSONAL_CONTRIBUTION)
    if text.claims_result(claim) and not value(statement, "metric"):
        found.append(MEASUREMENT)
    return found


def declined(statement: dict[str, Any]) -> list[str]:
    """The follow-up questions about this piece of work the candidate chose not to answer: skipped, or they said
    they don't know or can't share it. Those aren't asked again, in this application or a later one about the same
    work. The fact stays unstated unless the candidate fills it in themselves."""
    return [gap for gap in statement.get("declined") or [] if gap in GAP_LABELS]


def decline(statement: dict[str, Any], gap: str) -> None:
    if gap in GAP_LABELS:
        statement["declined"] = sorted({*declined(statement), gap})


def set_field(statement: dict[str, Any], name: str, new: str | None, *, by_candidate: bool) -> bool:
    """Change one field. A candidate's change keeps the first value that was read as `original` and marks the
    field edited; returns whether anything changed."""
    current = statement["fields"].setdefault(name, field(None, "candidate"))
    cleaned = " ".join(new.split())[: LIMITS[name]] if isinstance(new, str) and new.strip() else None
    if cleaned == current.get("value"):
        return False
    if by_candidate:
        read = current.get("original") if current.get("edited") else current.get("value")
        if read is None:
            # Nothing was read here: these are simply their own words, not a correction of anything.
            current.update(source="candidate", ref=None, edited=False, original=None)
        else:
            current["edited"] = cleaned != read
            current["original"] = read if current["edited"] else None
    current["value"] = cleaned
    return True


def set_tools(statement: dict[str, Any], new: list[str], *, by_candidate: bool) -> bool:
    current = statement.setdefault("tools", {"value": [], "source": "candidate", "edited": False, "original": None})
    cleaned = list(dict.fromkeys(" ".join(tool.split())[:60] for tool in new if tool and tool.strip()))[:MAX_TOOLS]
    if cleaned == (current.get("value") or []):
        return False
    if by_candidate:
        read = current.get("original") if current.get("edited") else current.get("value")
        if not read:
            current.update(source="candidate", edited=False, original=None)
        else:
            current["edited"] = cleaned != list(read)
            current["original"] = list(read) if current["edited"] else None
    current["value"] = cleaned
    return True


def corrected(statement: dict[str, Any]) -> list[str]:
    """The fields the candidate changed from what was read."""
    changed = [name for name in FIELDS if (statement["fields"].get(name) or {}).get("edited")]
    if (statement.get("tools") or {}).get("edited"):
        changed.append("tools")
    return changed


def touched(statement: dict[str, Any]) -> bool:
    """Whether the candidate has put anything of their own into this example in this application: a correction, or
    a detail typed in where nothing was."""
    parts = [*(statement.get("fields") or {}).values(), statement.get("tools") or {}]
    return any(part.get("edited") or (part.get("source") == "candidate" and part.get("value")) for part in parts)


def key(statement: dict[str, Any]) -> str:
    """What names a piece of work: its name, else what came of it, else what they did."""
    return text.normalise(value(statement, "title") or value(statement, "outcome") or value(statement, "action") or "")


def same_work(one: dict[str, Any], other: dict[str, Any]) -> bool:
    """Whether two examples are the same piece of work: the same name (key), and not at two different employers.
    An employer only one of them names doesn't tell them apart; "Payment latency" at two companies is two pieces of
    work, each with its own details and its own questions."""
    if not key(one) or key(one) != key(other):
        return False
    here = text.normalise(value(one, "employer") or "")
    there = text.normalise(value(other, "employer") or "")
    return not (here and there and here != there)


def fill_from_profile(statement: dict[str, Any], known: dict[str, Any]) -> None:
    """Details the candidate confirmed for the same piece of work in an earlier application, put where this
    example says nothing and marked as from their profile. What this answer says is never replaced."""
    for name in FIELDS:
        if not value(statement, name) and value(known, name):
            statement["fields"][name] = field(value(known, name), "profile")
    if not tools(statement) and tools(known):
        statement["tools"] = {"value": tools(known), "source": "profile", "edited": False, "original": None}
    for gap in declined(known):
        decline(statement, gap)  # what they chose not to answer about this work isn't asked again


def summary(statement: dict[str, Any]) -> str:
    """One line naming the example, for lists: its title, else the start of what was said."""
    return (
        value(statement, "title")
        or value(statement, "outcome")
        or value(statement, "action")
        or quote_text(statement)
        or "Work example"
    )[:160]
