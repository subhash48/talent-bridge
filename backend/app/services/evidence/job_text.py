"""A job description's parts, from its own text: what the role involves, what it requires, what is preferred,
and the skills it names. Used for jobs from employers' feeds, whose descriptions are free text, and as the
starting point for screening criteria and the Career Copilot.

Headings are recognised by their usual wording ("Requirements", "What you'll need", "Nice to have"). Items are
the lines under a heading (bulleted or not), or a "Requirements: a, b, c" line split on its commas. Nothing is
added that the text doesn't say.
"""

import re
from dataclasses import dataclass, field

from app.services.evidence import skills

_HEADINGS: dict[str, re.Pattern[str]] = {
    "preferred": re.compile(
        r"^(?:preferred|nice[ -]to[ -]haves?|bonus(?: points)?|pluses|it'?s a plus|good to have|desired|ideally)\b",
        re.IGNORECASE,
    ),
    "requirements": re.compile(
        r"^(?:requirements?|qualifications?|minimum qualifications|basic qualifications|required|must[ -]haves?"
        r"|what you(?:'|’)?ll (?:need|bring)|what we(?:'|’)?re looking for|who you are|you (?:have|bring|are)|skills"
        r"|about you|your (?:skills|experience|background))\b",
        re.IGNORECASE,
    ),
    "responsibilities": re.compile(
        r"^(?:responsibilities|what you(?:'|’)?ll (?:do|work on)|the role|your role|in this role|day[ -]to[ -]day"
        r"|you will|key responsibilities|duties)\b",
        re.IGNORECASE,
    ),
    "other": re.compile(
        r"^(?:about (?:us|the company|the team)|benefits|perks|why join|compensation|our values|equal opportunity)\b",
        re.IGNORECASE,
    ),
}
_INLINE = re.compile(r"^(requirements?|preferred(?: qualifications)?|nice to have|skills)\s*:\s*(.+)$", re.IGNORECASE)
_BULLET = re.compile(r"^(?:[-*•–]|\d+[.)])\s*")
MAX_ITEM = 300
MAX_ITEMS = 25


@dataclass
class JobSections:
    about: list[str] = field(default_factory=list)
    responsibilities: list[str] = field(default_factory=list)
    requirements: list[str] = field(default_factory=list)
    preferred: list[str] = field(default_factory=list)
    skills: list[str] = field(default_factory=list)


def _heading(line: str) -> str | None:
    text = line.strip().rstrip(":").strip()
    if not text or len(text) > 60 or _BULLET.match(line.strip()):
        return None
    for section, pattern in _HEADINGS.items():
        if pattern.match(text):
            return section
    return None


def sections(description: str | None) -> JobSections:
    result = JobSections()
    current = "about"
    bulleted = after_blank = False  # whether the section's items were bullets; whether a blank line came just before
    for raw in (description or "").splitlines():
        line = raw.strip()
        if not line:
            after_blank = True
            continue
        # A plain paragraph after a blank line ends a bulleted list: it's the text after the list, not an item.
        if bulleted and after_blank and not _BULLET.match(line) and current != "about":
            current, bulleted = "about", False
        after_blank = False
        inline = _INLINE.match(line)
        if inline and not _BULLET.match(line):
            target = "preferred" if inline.group(1).lower().startswith(("preferred", "nice")) else "requirements"
            items = [part.strip(" .") for part in re.split(r"[,;]", inline.group(2)) if part.strip(" .")]
            getattr(result, target).extend(items)
            continue
        heading = _heading(line)
        if heading is not None:
            current, bulleted = heading, False
            continue
        bulleted = bulleted or bool(_BULLET.match(line))
        item = _BULLET.sub("", line)[:MAX_ITEM]
        if current == "other" or not item:
            continue
        getattr(result, current).append(item)
    for name in ("responsibilities", "requirements", "preferred"):
        setattr(result, name, list(dict.fromkeys(getattr(result, name)))[:MAX_ITEMS])
    result.skills = [found.skill.name for found in skills.find(description or "")]
    return result
