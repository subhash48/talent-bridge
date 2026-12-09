"""Checking AI findings against the source, claim by claim (screening rule 13).

A model's finding is a claim: "criterion X is shown by this passage". It is kept only if the passage is really in
the candidate's résumé or submitted material (compared after normalising whitespace, quotes and case), and the
passage really mentions the criterion (one of its terms, or a skill in the same family for a related claim).
Anything else is dropped and counted as unsupported, and never shown as evidence. A second model pass can't do
this check: only the source text can.
"""

import re
from dataclasses import dataclass

from app.services.evidence import skills
from app.services.evidence.criteria import Criterion

MIN_QUOTE = 8
_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-"})


def normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text.translate(_QUOTES)).strip().lower()


@dataclass(frozen=True)
class Claim:
    criterion_id: str
    quote: str
    related: bool = False


@dataclass(frozen=True)
class Verified:
    claim: Claim
    source: str  # which source text it was found in
    start: int  # in the normalised source


@dataclass(frozen=True)
class Unsupported:
    claim: Claim
    reason: str


def _mentions(quote: str, criterion: Criterion, related: bool) -> bool:
    for term in criterion.terms:
        if skills.term_pattern(term).search(quote):
            return True
        if related and any(skills.term_pattern(other.name).search(quote) for other in skills.family_of(term)):
            return True
    return not criterion.terms  # a criterion without terms (education) is checked by its passage alone


def verify(
    claims: list[Claim], criteria: dict[str, Criterion], sources: dict[str, str]
) -> tuple[list[Verified], list[Unsupported]]:
    normalised = {name: normalise(text) for name, text in sources.items()}
    verified: list[Verified] = []
    unsupported: list[Unsupported] = []
    for claim in claims:
        criterion = criteria.get(claim.criterion_id)
        quote = normalise(claim.quote)
        if criterion is None:
            unsupported.append(Unsupported(claim, "not one of the job's criteria"))
            continue
        if len(quote) < MIN_QUOTE:
            unsupported.append(Unsupported(claim, "the passage is too short to check"))
            continue
        found = next(((name, text.find(quote)) for name, text in normalised.items() if quote in text), None)
        if found is None:
            unsupported.append(Unsupported(claim, "the passage isn't in the candidate's material"))
            continue
        if not _mentions(claim.quote, criterion, claim.related):
            unsupported.append(Unsupported(claim, "the passage doesn't mention the criterion"))
            continue
        verified.append(Verified(claim, found[0], found[1]))
    return verified, unsupported
