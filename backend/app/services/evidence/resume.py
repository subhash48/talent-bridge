"""A résumé's structure, from its own text: sections, the entries in them (a job, a project, a degree), each
entry's date range, and every line with its position, so any finding can quote the exact passage.

Parsing is forgiving and never invents: a line outside any recognised section is "other", an entry without dates
has none, and a date given only as a year is marked as year-precision (its months are uncertain).
"""

import re
from dataclasses import dataclass, field
from datetime import date
from typing import Literal

Section = Literal[
    "summary", "experience", "projects", "education", "skills", "certifications", "volunteer", "open_source", "other"
]
EntryKind = Literal["job", "internship", "freelance", "project", "open_source", "education", "volunteer", "other"]

_HEADINGS: tuple[tuple[Section, re.Pattern[str]], ...] = tuple(
    (section, re.compile(rf"^(?:{words})$", re.IGNORECASE))
    for section, words in (
        ("summary", r"summary|profile|professional summary|about( me)?|objective"),
        (
            "experience",
            r"(?:professional |work |relevant )?experience|employment(?: history)?|work history|career history|internships?",
        ),
        ("projects", r"(?:personal |selected |academic |side |key )?projects"),
        ("education", r"education(?: and training)?|academic background|training"),
        ("skills", r"(?:technical |core |key )?skills(?: and tools)?|technologies|tools|tech stack|competencies"),
        ("certifications", r"certifications?|licen[cs]es?(?: and certifications)?|certificates?|credentials"),
        ("volunteer", r"volunteer(?:ing| experience| work)?|community(?: involvement)?"),
        ("open_source", r"open[- ]source(?: contributions)?|contributions"),
        ("other", r"awards|honou?rs|publications|interests|languages|references|activities"),
    )
)

_MONTHS = {
    name: number
    for number, names in enumerate(
        (
            ("jan", "january"), ("feb", "february"), ("mar", "march"), ("apr", "april"), ("may",), ("jun", "june"),
            ("jul", "july"), ("aug", "august"), ("sep", "sept", "september"), ("oct", "october"), ("nov", "november"),
            ("dec", "december"),
        ),
        start=1,
    )
    for name in names
}  # fmt: skip
_MONTH = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?"
_POINT = rf"(?:{_MONTH}\s+\d{{4}}|\d{{1,2}}/\d{{4}}|\d{{4}})"
_END = rf"(?:{_POINT}|present|current|now|today|ongoing)"
DATE_RANGE = re.compile(rf"(?P<start>{_POINT})\s*(?:-|–|—|to|until)\s*(?P<end>{_END})", re.IGNORECASE)
SINGLE_DATE = re.compile(
    rf"(?:expected\s+|graduated?\s+|completed\s+)?(?P<point>{_MONTH}\s+\d{{4}}|\d{{1,2}}/\d{{4}}|(?<!\d)(?:19|20)\d{{2}}(?!\d))",
    re.IGNORECASE,
)
_BULLET = re.compile(r"^\s*(?:[-*•–▪●◦]|\d+[.)])\s+")


@dataclass(frozen=True)
class Point:
    year: int
    month: int  # 1..12; 1 (start) or 12 (end) when only the year is known
    precise: bool  # the month was given

    def months(self) -> int:
        return self.year * 12 + (self.month - 1)

    def label(self) -> str:
        return f"{date(self.year, self.month, 1):%b %Y}" if self.precise else str(self.year)


@dataclass(frozen=True)
class DateRange:
    start: Point
    end: Point  # for an ongoing role, today
    ongoing: bool
    text: str  # as written

    @property
    def precise(self) -> bool:
        return self.start.precise and (self.end.precise or self.ongoing)

    @property
    def inverted(self) -> bool:
        return self.end.months() < self.start.months()

    def label(self) -> str:
        return f"{self.start.label()} – {'present' if self.ongoing else self.end.label()}"


@dataclass(frozen=True)
class Line:
    text: str
    start: int
    end: int
    section: Section
    entry: int | None  # index into ParsedResume.entries
    bullet: bool


@dataclass
class Entry:
    heading: str
    section: Section
    kind: EntryKind
    start: int
    end: int
    dates: DateRange | None = None
    lines: list[int] = field(default_factory=list)  # indexes into ParsedResume.lines
    has_bullets: bool = False


@dataclass
class ParsedResume:
    text: str
    lines: list[Line]
    entries: list[Entry]
    today: date

    def entry_of(self, line: Line) -> Entry | None:
        return self.entries[line.entry] if line.entry is not None else None


def _point(text: str, *, end: bool, today: date) -> tuple[Point, bool]:
    """A date as written, and whether it means "still ongoing"."""
    value = text.strip().lower().rstrip(".")
    if value in ("present", "current", "now", "today", "ongoing"):
        return Point(today.year, today.month, True), True
    if match := re.fullmatch(r"(\d{1,2})/(\d{4})", value):
        month = int(match.group(1))
        return Point(int(match.group(2)), month if 1 <= month <= 12 else (12 if end else 1), 1 <= month <= 12), False
    if match := re.fullmatch(rf"({_MONTH})\s+(\d{{4}})", value, re.IGNORECASE):
        month = _MONTHS.get(match.group(1).lower().rstrip("."), 12 if end else 1)
        return Point(int(match.group(2)), month, True), False
    return Point(int(value[-4:]), 12 if end else 1, False), False


def parse_range(text: str, today: date) -> DateRange | None:
    match = DATE_RANGE.search(text)
    if not match:
        return None
    start, _ = _point(match.group("start"), end=False, today=today)
    end, ongoing = _point(match.group("end"), end=True, today=today)
    return DateRange(start=start, end=end, ongoing=ongoing, text=match.group(0))


def _heading(line: str) -> Section | None:
    text = re.sub(r"[:\s]+$", "", line.strip())
    if not text or len(text) > 40 or _BULLET.match(line):
        return None
    for section, pattern in _HEADINGS:
        if pattern.match(text):
            return section
    return None


def _kind(section: Section, heading: str) -> EntryKind:
    words = heading.lower()
    if section == "experience":
        if re.search(r"\bintern(ship)?\b", words):
            return "internship"
        if re.search(r"\b(freelance|self[- ]employed|contract(or)?|consultant)\b", words):
            return "freelance"
        return "job"
    if section == "projects":
        return "open_source" if re.search(r"open[- ]source|contributor", words) else "project"
    if section in ("education", "volunteer", "open_source"):
        return {"education": "education", "volunteer": "volunteer", "open_source": "open_source"}[section]  # type: ignore[return-value]
    return "other"


ENTRY_SECTIONS: frozenset[Section] = frozenset({"experience", "projects", "education", "volunteer", "open_source"})


def parse(text: str, today: date) -> ParsedResume:
    lines: list[Line] = []
    entries: list[Entry] = []
    section: Section = "summary"
    position = 0
    current: int | None = None
    for raw in text.splitlines(keepends=True):
        start, position = position, position + len(raw)
        content = raw.strip()
        if not content:
            continue
        begin = start + raw.index(content)
        heading = _heading(content)
        if heading is not None:
            section, current = heading, None
            lines.append(Line(content, begin, begin + len(content), section, None, False))
            continue
        bullet = bool(_BULLET.match(content))
        dates = parse_range(content, today)
        if section in ENTRY_SECTIONS:
            entry = entries[current] if current is not None else None
            without_dates = DATE_RANGE.sub("", content).strip(" |,·-–—()")
            if entry is not None and dates is not None and len(without_dates) < 3 and entry.dates is None:
                entry.dates = dates  # a dates-only line under its entry's heading
            elif not bullet and (entry is None or entry.has_bullets or (dates is not None and entry.dates is not None)):
                # A new entry: the first in the section, a heading after the previous entry's list, or a second
                # line with its own dates (two roles in a row without bullets).
                entries.append(Entry(without_dates or content, section, _kind(section, content), begin, begin, dates))
                current = len(entries) - 1
            elif not bullet and entry is not None:
                # A subtitle under the heading ("Acme Corp, London"): it may carry the dates or say "Intern".
                entry.dates = entry.dates or dates
                entry.kind = _kind(section, f"{entry.heading} {content}")
            elif bullet and entry is not None:
                entry.has_bullets = True
        line = Line(
            content, begin, begin + len(content), section, current if section in ENTRY_SECTIONS else None, bullet
        )
        lines.append(line)
        if line.entry is not None:
            entries[line.entry].lines.append(len(lines) - 1)
            entries[line.entry].end = line.end
    return ParsedResume(text=text, lines=lines, entries=entries, today=today)
