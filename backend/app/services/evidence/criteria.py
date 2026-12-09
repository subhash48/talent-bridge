"""Job-related criteria: what a role requires or prefers, in a form evidence can be looked for.

A criterion comes from a requirement line ("3+ years of Python", "Bachelor's degree in CS or equivalent
experience", "Licensed to practise as a registered nurse") or is written by a recruiter. It names:

    terms          the skills or words that show it (Python), matched by name and alias
    min_years      a minimum the requirement states (3), never a maximum
    category       skill, experience, education, certification or other
    alternatives   whether the employer accepts equivalent pathways (the requirement says "or equivalent", or
                   the recruiter allows them): practical experience, certifications, vocational routes
    legal          a credential the law requires for the job (a nursing licence, a bar admission): never
                   substituted by alternatives, whatever else the résumé shows

Nothing about a person's characteristics can be a criterion: criteria are checked against a list of protected
and irrelevant traits and refused (policy_problem).
"""

import hashlib
import re
from dataclasses import dataclass, field
from typing import Literal

from app.services.evidence import skills

Category = Literal["skill", "experience", "education", "certification", "other"]
Importance = Literal["required", "preferred"]

_YEARS = re.compile(r"(\d{1,2})\s*\+?\s*(?:years?|yrs?)", re.IGNORECASE)
_DEGREE = re.compile(
    r"\b(bachelor'?s?|master'?s?|ph\.?d|doctorate|degree|b\.?s\.?c?|b\.?a\.?|m\.?s\.?c?|m\.?b\.?a|associate'?s?|diploma)\b",
    re.IGNORECASE,
)
_ALTERNATIVES = re.compile(
    r"\bor (?:an? )?(?:equivalent|comparable|related|relevant)\b|\bequivalent (?:practical |work )?experience\b",
    re.IGNORECASE,
)
_LEGAL = re.compile(
    r"\b(licen[cs]ed|licen[cs]e|licensure|registered nurse|\bRN\b|bar admission|admitted to (?:the|a) bar|board[- ]certified"
    r"|certified public accountant|\bCPA\b|commercial driver|\bCDL\b|security clearance)\b",
    re.IGNORECASE,
)
_CERT = re.compile(r"\b(certif(?:ied|ication|icate)s?|accredited)\b", re.IGNORECASE)
_FILLER = re.compile(
    r"^(?:(?:\d{1,2}\s*\+?\s*(?:years?|yrs?)\s*(?:of\s+)?)?(?:strong |solid |proven |deep |hands[- ]on |working |demonstrated |"
    r"excellent |good |some )?(?:experience|knowledge|understanding|proficiency|familiarity|expertise|skills?|background)"
    r"(?:\s+(?:with|in|of|using|building|on))?\s+)",
    re.IGNORECASE,
)

# Never criteria: protected characteristics and traits unrelated to doing the job (screening safety). Each phrase
# describes the person, not the work: "race conditions", "health informatics", "single-page apps" and "model
# weights" are job skills and stay allowed.
_FORBIDDEN_PHRASES = (
    r"\b(?:young|youthful|digital natives?|recent grad(?:uate)?s? only)\b",
    r"\b(?:under|over|below|above|between)\s+\d{2}(?:\s*(?:and|-|to)\s*\d{2})?\s+years? (?:old|of age)\b",
    r"\bages?\s+\d{2}\b|\bage (?:limit|range|requirement)\b|\bdate of birth\b",
    r"\b(?:male|female|men|women|man|woman|gender)\b",
    r"\b(?:pregnan\w*|marital status|married|unmarried|family status|(?:has|no|without) children)\b",
    r"\brace\b(?!\s+conditions?)|\b(?:racial|ethnicity|ethnic (?:background|origin))\b",
    r"\b(?:religion|religious|christian|muslim|jewish|hindu|sikh|buddhist)\b",
    r"\b(?:nationality|national origin|native (?:english )?speakers?)\b",
    r"\b(?:disab(?:led|ility|ilities)|handicap\w*|medical (?:condition|history)|mental (?:illness|condition))\b",
    r"\bhealth (?:condition|status)\b",
    r"\b(?:sexual orientation|gay|lesbian|transgender|heterosexual)\b",
    r"\bveteran status\b",
    r"\b(?:attractive|good[- ]looking|physical appearance|personality|culture fit|emotional|facial)\b",
    r"\b(?:height and weight|(?:your|candidate'?s|applicant'?s) (?:height|weight|photo))\b",
)
_FORBIDDEN = re.compile("|".join(_FORBIDDEN_PHRASES), re.IGNORECASE)


@dataclass(frozen=True)
class Criterion:
    id: str
    label: str
    importance: Importance = "required"
    terms: tuple[str, ...] = ()
    min_years: int | None = None
    category: Category = "skill"
    alternatives: bool = False
    legal: bool = False
    notes: str = ""

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "label": self.label,
            "importance": self.importance,
            "terms": list(self.terms),
            "min_years": self.min_years,
            "category": self.category,
            "alternatives": self.alternatives,
            "legal": self.legal,
            "notes": self.notes,
        }

    @classmethod
    def from_dict(cls, data: dict[str, object]) -> "Criterion":
        return cls(
            id=str(data["id"]),
            label=str(data["label"]),
            importance="preferred" if data.get("importance") == "preferred" else "required",
            terms=tuple(str(term) for term in data.get("terms") or ()),  # type: ignore[union-attr]
            min_years=int(data["min_years"]) if data.get("min_years") is not None else None,  # type: ignore[arg-type]
            category=data.get("category", "skill"),  # type: ignore[arg-type]
            alternatives=bool(data.get("alternatives")),
            legal=bool(data.get("legal")),
            notes=str(data.get("notes") or ""),
        )


def policy_problem(text: str) -> str | None:
    """Why a criterion can't be used, or None. Criteria must be about the job, never about the person."""
    match = _FORBIDDEN.search(text)
    if match:
        return (
            f'"{match.group(0)}" isn\'t a job-related criterion. Screen on skills, experience and qualifications only.'
        )
    return None


def _id(label: str) -> str:
    return hashlib.sha1(label.lower().encode()).hexdigest()[:10]


def _phrase(text: str) -> str:
    """The requirement without its filler ("Strong experience with distributed systems" -> "distributed systems")."""
    phrase = _FILLER.sub("", text.strip().rstrip("."))
    phrase = re.split(r"[,;(]| or equivalent", phrase, maxsplit=1)[0]
    return phrase.strip()[:80] or text.strip()[:80]


def from_requirement(text: str, importance: Importance = "required") -> Criterion:
    """A criterion read from one requirement line. Never adds a term the line doesn't name."""
    label = " ".join(text.split()).rstrip(".")[:200]
    years = _YEARS.search(label)
    named = [found.skill.name for found in skills.find(label)]
    legal = bool(_LEGAL.search(label))
    if _DEGREE.search(label) and not named:
        category: Category = "education"
    elif legal or _CERT.search(label):
        category = "certification"
    elif named:
        category = "skill"
    elif years:
        category = "experience"
    else:
        category = "other"
    terms = (
        tuple(named)
        if named
        else (_phrase(label),)
        if category in ("skill", "experience", "other", "certification")
        else ()
    )
    return Criterion(
        id=_id(label),
        label=label,
        importance=importance,
        terms=terms,
        min_years=int(years.group(1)) if years else None,
        category=category,
        alternatives=bool(_ALTERNATIVES.search(label)) and not legal,
        legal=legal,
    )


@dataclass
class CriteriaDraft:
    criteria: list[Criterion] = field(default_factory=list)
    refused: list[tuple[str, str]] = field(default_factory=list)  # (text, why)


def from_job(requirements: list[str], preferred: list[str]) -> CriteriaDraft:
    """A first set of criteria from the job's own requirement lists, for the recruiter to review and approve."""
    draft = CriteriaDraft()
    seen: set[str] = set()
    for importance, lines in (("required", requirements), ("preferred", preferred)):
        for line in lines:
            if (problem := policy_problem(line)) is not None:
                draft.refused.append((line, problem))
                continue
            criterion = from_requirement(line, importance)  # type: ignore[arg-type]
            if criterion.id not in seen:
                seen.add(criterion.id)
                draft.criteria.append(criterion)
    return draft
