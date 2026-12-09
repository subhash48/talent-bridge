"""Inconsistencies in a résumé that are worth a clarifying question (screening rule 10).

Every finding is phrased as something to clarify, never as an accusation: résumés are written quickly, dates are
approximate, people return to employers, and certifications take time. None of these changes how any criterion
is assessed; each is shown to the reviewer with the passage it comes from and a neutral question they may ask.
"""

import re
from dataclasses import dataclass
from typing import Literal

from app.services.evidence.resume import ParsedResume
from app.services.evidence.timeline import Timeline

Kind = Literal[
    "dates_inverted", "future_start", "same_role_different_dates", "certification_status", "summary_years_differ"
]

_IN_PROGRESS = re.compile(
    r"\b(in progress|pursuing|expected|studying for|working towards?|candidate for)\b", re.IGNORECASE
)
_SUMMARY_YEARS = re.compile(
    r"(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?(?:professional\s+|industry\s+|work\s+)?experience", re.IGNORECASE
)


@dataclass(frozen=True)
class Conflict:
    kind: Kind
    message: str
    question: str
    quotes: tuple[str, ...]


def find(resume: ParsedResume, timeline: Timeline) -> list[Conflict]:
    found: list[Conflict] = []
    for entry in resume.entries:
        if entry.dates and entry.dates.inverted:
            found.append(
                Conflict(
                    "dates_inverted",
                    f'The dates for "{entry.heading}" end before they start ({entry.dates.text}).',
                    f'Could you confirm the dates you worked on "{entry.heading}"?',
                    (entry.dates.text,),
                )
            )
        elif (
            entry.dates
            and not entry.dates.ongoing
            and entry.kind != "education"  # an expected graduation date is normal
            and entry.dates.start.months() > resume.today.year * 12 + resume.today.month
        ):
            found.append(
                Conflict(
                    "future_start",
                    f'"{entry.heading}" starts in the future ({entry.dates.text}).',
                    f'Is "{entry.heading}" a role you\'re about to start?',
                    (entry.dates.text,),
                )
            )
    by_heading: dict[str, list[str]] = {}
    for entry in resume.entries:
        if entry.dates and entry.kind in ("job", "internship", "freelance"):
            by_heading.setdefault(entry.heading.lower(), []).append(entry.dates.text)
    for heading, ranges in by_heading.items():
        if len(set(ranges)) > 1:
            found.append(
                Conflict(
                    "same_role_different_dates",
                    f'"{heading}" appears more than once with different dates.',
                    "Was this the same role held twice, or could you confirm the dates?",
                    tuple(ranges),
                )
            )
    for line in resume.lines:
        if line.section == "certifications" and _IN_PROGRESS.search(line.text):
            found.append(
                Conflict(
                    "certification_status",
                    "A certification is listed as in progress.",
                    f'What is the current status of "{line.text}"?',
                    (line.text,),
                )
            )
    for line in resume.lines:
        if line.section != "summary":
            continue
        match = _SUMMARY_YEARS.search(line.text)
        if match and timeline.months:
            stated, dated = int(match.group(1)), timeline.months / 12
            if abs(stated - dated) >= 2:
                found.append(
                    Conflict(
                        "summary_years_differ",
                        f"The summary says {stated} years of experience; the dated roles add up to about {dated:.0f}.",
                        "Could you tell us about experience that isn't dated in the résumé?",
                        (line.text,),
                    )
                )
            break
    return found
