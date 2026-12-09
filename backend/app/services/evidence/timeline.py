"""Experience over time, from a résumé's dated entries, without double counting.

- Overlapping periods are counted once: two roles held at the same time add their union, not their sum. The
  overlaps are listed so a reviewer can see why the total is what it is.
- A range given only in years has uncertain months, and says so.
- Time between roles is never computed or shown. A gap, a career break, caregiving or a change of direction is
  not evidence of anything, so the timeline doesn't surface it (screening rule 7).
"""

from collections.abc import Iterable
from dataclasses import dataclass

from app.services.evidence.resume import DateRange, Entry, ParsedResume

# Entries whose time counts as working experience. Projects, study and volunteering are evidence of skills,
# shown with their context, but not years of employment.
WORK_KINDS = frozenset({"job", "freelance", "internship"})


@dataclass(frozen=True)
class Overlap:
    first: str
    second: str
    months: int


@dataclass(frozen=True)
class Timeline:
    months: int  # the union of every work period
    uncertain: bool  # some dates were given in years only
    overlaps: tuple[Overlap, ...]
    undated: tuple[str, ...]  # work entries with no dates at all

    @property
    def years_label(self) -> str:
        years = self.months / 12
        approx = "about " if self.uncertain else ""
        if self.months < 12:
            return f"{approx}{self.months} month{'s' if self.months != 1 else ''}"
        return f"{approx}{years:.1f}".rstrip("0").rstrip(".") + " years"


def _span(dates: DateRange) -> tuple[int, int] | None:
    """[start, end) in months, or None for an inverted range (a conflict to clarify, never counted)."""
    if dates.inverted:
        return None
    return dates.start.months(), dates.end.months() + 1


def union_months(ranges: Iterable[DateRange]) -> int:
    spans = sorted(span for dates in ranges if (span := _span(dates)) is not None)
    total = 0
    current_start, current_end = None, None
    for start, end in spans:
        if current_end is None or start > current_end:
            if current_end is not None and current_start is not None:
                total += current_end - current_start
            current_start, current_end = start, end
        else:
            current_end = max(current_end, end)
    if current_start is not None and current_end is not None:
        total += current_end - current_start
    return total


def build(resume: ParsedResume, kinds: frozenset[str] = WORK_KINDS) -> Timeline:
    work: list[Entry] = [entry for entry in resume.entries if entry.kind in kinds]
    dated = [entry for entry in work if entry.dates is not None]
    overlaps = []
    for index, first in enumerate(dated):
        for second in dated[index + 1 :]:
            a, b = _span(first.dates), _span(second.dates)  # type: ignore[arg-type]
            if a and b:
                months = min(a[1], b[1]) - max(a[0], b[0])
                if months >= 2:  # a month's overlap is a handover, not two jobs at once
                    overlaps.append(Overlap(first.heading, second.heading, months))
    return Timeline(
        months=union_months(entry.dates for entry in dated if entry.dates),
        uncertain=any(not entry.dates.precise for entry in dated if entry.dates),
        overlaps=tuple(overlaps),
        undated=tuple(entry.heading for entry in work if entry.dates is None),
    )
