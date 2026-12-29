"""Evidence for each criterion, from the résumé's own lines and the material the candidate submitted, and how
each criterion stands. There is no score, no rank and no recommendation: each criterion is

    evidenced            shown directly, quoted, with the context it was used in
    partially_evidenced  shown, but less than the criterion states (fewer years shown than the minimum, or a
                         required skill only listed, never described in use)
    related              not shown directly; related experience is, which a person may weigh (an equivalent
                         skill in the same family, or an alternative pathway the employer accepts)
    needs_verification   shown, but unclear in a way worth a clarifying question (a certification in progress)
    not_evidenced        not found in what the candidate provided. That is not a rejection and not proof the
                         candidate lacks it: résumés leave things out, and the wording may differ

Context (screening rule 5) separates listing a skill from using it: listed (a skills list), summary, academic,
project, open_source, volunteer, internship, freelance, professional, production (maintained or deployed for
real use) and leadership (led the work). It comes from the section and the entry the line is in, and from the
words of the line itself, never from anything about the person.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.services.evidence import skills
from app.services.evidence.criteria import Criterion
from app.services.evidence.resume import Entry, Line, ParsedResume
from app.services.evidence.timeline import union_months

Status = Literal["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"]
Context = Literal[
    "listed", "summary", "application", "academic", "project", "open_source", "volunteer", "internship",
    "freelance", "professional", "production", "leadership",
]  # fmt: skip
Source = Literal["resume", "candidate_submission"]

# Strongest first, for ordering a criterion's evidence and naming its strongest context.
CONTEXT_ORDER: tuple[Context, ...] = (
    "leadership", "production", "professional", "freelance", "internship", "open_source", "project", "volunteer",
    "academic", "application", "summary", "listed",
)  # fmt: skip
NOT_FOUND = "Not found in the résumé. It may be worded differently, or worth asking about."
CONTEXT_LABELS: dict[Context, str] = {
    "leadership": "Led work using it",
    "production": "Used in production",
    "professional": "Used professionally",
    "freelance": "Used in freelance work",
    "internship": "Used in an internship",
    "open_source": "Used in open-source work",
    "project": "Used in a project",
    "volunteer": "Used in volunteer work",
    "academic": "Used in study",
    # What someone said when they applied by describing their experience (services/evidence/support.py).
    "application": "From their application",
    "summary": "Mentioned in the summary",
    "listed": "Listed as a skill",
}
WORK_CONTEXTS: frozenset[Context] = frozenset({"leadership", "production", "professional", "freelance"})

_LEADERSHIP = re.compile(
    r"\b(led|lead(?:ing)?|managed|managing|mentored|mentoring|headed|directed|supervised|owned|architected|"
    r"spearheaded|coordinated a team|team lead)\b",
    re.IGNORECASE,
)
_PRODUCTION = re.compile(
    r"\b(production|in prod|deployed|deploying|maintained|maintaining|on[- ]call|uptime|sla|scaled|scaling|"
    r"serving \d|millions? of|incident|monitoring|live (?:system|service)s?|shipped)\b",
    re.IGNORECASE,
)
_IN_PROGRESS = re.compile(
    r"\b(in progress|pursuing|expected|studying for|candidate for|working towards?|scheduled)\b", re.IGNORECASE
)
_DEGREE_LEVELS: tuple[tuple[int, re.Pattern[str]], ...] = (
    (4, re.compile(r"\b(ph\.?d|doctor(?:ate|al)?|d\.?phil)\b", re.IGNORECASE)),
    (3, re.compile(r"\b(master'?s?|m\.?s\.?c?|m\.?a\.?|m\.?eng|mba|m\.?b\.?a)\b", re.IGNORECASE)),
    (2, re.compile(r"\b(bachelor'?s?|b\.?s\.?c?|b\.?a\.?|b\.?eng|b\.?tech|undergraduate degree)\b", re.IGNORECASE)),
    (1, re.compile(r"\b(associate'?s? degree|a\.?a\.?s|hnd|foundation degree|diploma)\b", re.IGNORECASE)),
)
_ALTERNATIVE_PATHWAYS = re.compile(
    r"\b(bootcamp|apprenticeship|certificat(?:e|ion)|certified|vocational|trade school|nanodegree|self[- ]taught|"
    r"online course|coursera|edx|udacity)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Evidence:
    quote: str
    start: int  # in the source text
    end: int
    source: Source
    section: str
    context: Context
    term: str  # what was found ("FastAPI", "postgres")
    match: Literal["exact", "related", "alternative"]
    entry: str | None = None  # "Backend Engineer, Acme"
    dates: str | None = None  # "Jan 2020 – present"
    related_to: str | None = None  # for a related match: the criterion's own term it stands in for
    note: str | None = None


@dataclass
class Assessment:
    criterion: Criterion
    status: Status
    evidence: list[Evidence] = field(default_factory=list)
    explanation: str = ""
    years_shown: float | None = None
    strongest: Context | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "criterion_id": self.criterion.id,
            "status": self.status,
            "explanation": self.explanation,
            "years_shown": self.years_shown,
            "strongest_context": self.strongest,
            "evidence": [evidence.__dict__ for evidence in self.evidence],
        }


@dataclass(frozen=True)
class Settings:
    """The configurable screening rules (the rest always apply)."""

    equivalents: bool = True  # rule 2: show related skills from the same family
    projects: bool = True  # rule 3: count projects, internships, open source and freelance as evidence
    listed_counts: bool = True  # rule 5: a skill only listed (never described in use) still counts as partial


def context_of(line: Line, entry: Entry | None) -> Context:
    if line.section == "skills":
        return "listed"
    if line.section in ("summary", "other"):
        return "summary"
    if line.section == "certifications":
        return "academic"
    if line.section == "education":
        return "academic"
    if line.section == "volunteer":
        return "volunteer"
    if line.section == "open_source":
        return "open_source"
    kind = entry.kind if entry else "job"
    if line.section == "projects":
        return "open_source" if kind == "open_source" else "project"
    base: Context = {"internship": "internship", "freelance": "freelance"}.get(kind, "professional")  # type: ignore[assignment]
    if base == "internship":
        return base
    if _LEADERSHIP.search(line.text):
        return "leadership"
    if _PRODUCTION.search(line.text):
        return "production"
    return base


def _evidence(
    resume: ParsedResume, line: Line, start: int, end: int, term: str, match: str, related_to: str | None = None
) -> Evidence:
    entry = resume.entry_of(line)
    return Evidence(
        quote=line.text,
        start=line.start,
        end=line.end,
        source="resume",
        section=line.section,
        context=context_of(line, entry),
        term=resume.text[start:end] if 0 <= start < end <= len(resume.text) else term,
        match=match,  # type: ignore[arg-type]
        entry=entry.heading if entry else None,
        dates=entry.dates.label() if entry and entry.dates else None,
        related_to=related_to,
    )


def _find(resume: ParsedResume, term: str) -> list[tuple[Line, int, int]]:
    pattern = skills.term_pattern(term)
    found = []
    for line in resume.lines:  # headings count too: "Python Developer, Acme"
        match = pattern.search(line.text)
        if match:
            found.append((line, line.start + match.start(), line.start + match.end()))
    return found


def _years(resume: ParsedResume, evidence: list[Evidence]) -> tuple[float | None, bool]:
    """Years of work (professional, production, leadership, freelance) the evidence's dated entries cover,
    counted once, and whether some dates were years only."""
    headings = {item.entry for item in evidence if item.context in WORK_CONTEXTS and item.entry}
    ranges = [entry.dates for entry in resume.entries if entry.heading in headings and entry.dates]
    if not ranges:
        return None, False
    return round(union_months(ranges) / 12, 1), any(not dates.precise for dates in ranges)


def _strongest(evidence: list[Evidence]) -> Context | None:
    contexts = {item.context for item in evidence}
    return next((context for context in CONTEXT_ORDER if context in contexts), None)


def _sort(evidence: list[Evidence]) -> list[Evidence]:
    return sorted(evidence, key=lambda item: (CONTEXT_ORDER.index(item.context), item.start))


def _degree_level(text: str) -> int:
    return max((level for level, pattern in _DEGREE_LEVELS if pattern.search(text)), default=0)


def _education(resume: ParsedResume, criterion: Criterion, total_work_years: float) -> Assessment:
    required = _degree_level(criterion.label) or 2
    lines = [line for line in resume.lines if line.section in ("education", "certifications", "summary", "other")]
    degree_lines = [line for line in lines if _degree_level(line.text) >= required]
    if degree_lines:
        evidence = [_evidence(resume, line, line.start, line.end, line.text, "exact") for line in degree_lines]
        unclear = [item for item in degree_lines if _IN_PROGRESS.search(item.text)]
        if unclear:
            return Assessment(
                criterion, "needs_verification", evidence, "A qualification is shown as in progress or expected."
            )
        return Assessment(criterion, "evidenced", evidence, "The education the job asks for is shown.")
    if criterion.legal:
        return Assessment(criterion, "not_evidenced", [], "This is a legal requirement for the role; it isn't shown.")
    if not criterion.alternatives:
        return Assessment(criterion, "not_evidenced", [], "Not shown in the résumé.")
    pathways = [line for line in resume.lines if _ALTERNATIVE_PATHWAYS.search(line.text)]
    evidence = [_evidence(resume, line, line.start, line.end, line.text, "alternative") for line in pathways[:3]]
    parts = []
    if total_work_years >= 1:
        parts.append(f"{total_work_years:g} years of work experience")
    if pathways:
        parts.append("alternative training or certification")
    if not parts:
        return Assessment(
            criterion,
            "not_evidenced",
            [],
            "No degree is shown, and the job accepts equivalent experience: none is shown either.",
        )
    return Assessment(
        criterion,
        "related",
        evidence,
        f"No degree is shown. The job accepts equivalent experience, and the résumé shows {' and '.join(parts)}: a person decides whether it is equivalent.",
        years_shown=total_work_years or None,
    )


def assess(
    resume: ParsedResume,
    criterion: Criterion,
    *,
    settings: Settings | None = None,
    submissions: Sequence[tuple[str, str]] = (),
    total_work_years: float = 0.0,
) -> Assessment:
    """How one criterion stands against the résumé (and any accepted material the candidate submitted)."""
    settings = settings or Settings()
    if criterion.category == "education":
        return _education(resume, criterion, total_work_years)

    exact: list[Evidence] = []
    for term in criterion.terms:
        for line, start, end in _find(resume, term):
            exact.append(_evidence(resume, line, start, end, term, "exact"))
    for label, text in submissions:
        for term in criterion.terms:
            match = skills.term_pattern(term).search(text)
            if match:
                exact.append(
                    Evidence(
                        quote=text[max(0, match.start() - 120) : match.end() + 120].strip(),
                        start=match.start(),
                        end=match.end(),
                        source="candidate_submission",
                        section="submission",
                        context="summary",
                        term=text[match.start() : match.end()],
                        match="exact",
                        entry=label,
                        note="From material the candidate submitted, reviewed and accepted by the hiring team.",
                    )
                )
    if not settings.projects:
        exact = [item for item in exact if item.context not in ("project", "open_source", "internship", "volunteer")]
    exact = _dedupe(exact)

    if exact:
        evidence = _sort(exact)
        used = [item for item in evidence if item.context != "listed"]
        years, uncertain = _years(resume, evidence)
        strongest = _strongest(evidence)
        in_progress = criterion.category == "certification" and all(
            _IN_PROGRESS.search(item.quote) for item in evidence
        )
        if in_progress:
            return Assessment(
                criterion, "needs_verification", evidence, "Shown as in progress or expected.", years, strongest
            )
        if criterion.min_years is not None:
            shown = years or 0.0
            approx = "about " if uncertain else ""
            if shown >= criterion.min_years:
                return Assessment(
                    criterion, "evidenced", evidence,
                    f"{approx}{shown:g} years of work using it are shown; the job asks for {criterion.min_years}+.",
                    years, strongest,
                )  # fmt: skip
            note = (
                f"Shown, with {approx}{shown:g} years of work using it dated in the résumé; the job asks for "
                f"{criterion.min_years}+. Undated or project experience isn't counted as years."
            )
            return Assessment(criterion, "partially_evidenced", evidence, note, years, strongest)
        if not used:
            if not settings.listed_counts:
                return Assessment(
                    criterion, "not_evidenced", [], "Only listed as a skill; listing alone isn't counted for this job."
                )
            return Assessment(
                criterion,
                "partially_evidenced",
                evidence,
                "Listed as a skill, but not described in use.",
                years,
                strongest,
            )
        return Assessment(criterion, "evidenced", evidence, CONTEXT_LABELS[strongest] + ".", years, strongest)  # type: ignore[index]

    if settings.equivalents:
        related: list[Evidence] = []
        for term in criterion.terms:
            for other in skills.family_of(term):
                for line, start, end in _find(resume, other.name):
                    related.append(_evidence(resume, line, start, end, other.name, "related", related_to=term))
        related = _dedupe(related)
        if not settings.projects:
            related = [
                item for item in related if item.context not in ("project", "open_source", "internship", "volunteer")
            ]
        if related:
            family = skills.lookup(criterion.terms[0]).family if skills.lookup(criterion.terms[0]) else None  # type: ignore[union-attr]
            names = ", ".join(dict.fromkeys(item.term for item in related))
            return Assessment(
                criterion,
                "related",
                _sort(related),
                f"Not shown directly. Related experience is: {names}"
                + (f" ({family}s, like {criterion.terms[0]})." if family else ".")
                + " A person decides whether it transfers.",
                strongest=_strongest(related),
            )
    return Assessment(criterion, "not_evidenced", [], NOT_FOUND)


def _dedupe(evidence: list[Evidence]) -> list[Evidence]:
    seen: set[tuple[str, int]] = set()
    unique = []
    for item in evidence:
        key = (item.source, item.start)
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique
