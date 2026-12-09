"""Checks that keep the Career Copilot's AI text grounded in the candidate's own résumé and the job.

- numbers_invented: every number in a draft ("40%", "5 years", "$2M", "3x") must appear in the résumé or the
  job. A model inventing an achievement nearly always invents a number, so this catches the commonest kind.
- facts_unsupported: the résumé passages a draft says it relies on must really be in the résumé.
- strip_urls: links the AI writes are removed; links only ever come from curated lists.
"""

import re

from app.services.evidence.verify import normalise

_NUMBER = re.compile(r"(?<![\w.])(\d+(?:[.,]\d+)*)(?:\s*(%|x|k|m|bn|\+))?", re.IGNORECASE)
_URL = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)


def _numbers(text: str) -> set[str]:
    return {match.group(1).replace(",", "") for match in _NUMBER.finditer(text)}


def numbers_invented(text: str, *sources: str) -> set[str]:
    """Numbers in text that none of the sources contain."""
    allowed: set[str] = set()
    for source in sources:
        allowed |= _numbers(source)
    return {number for number in _numbers(text) if number not in allowed}


def facts_unsupported(facts: list[str], resume_text: str) -> list[str]:
    source = normalise(resume_text)
    return [fact for fact in facts if len(normalise(fact)) >= 8 and normalise(fact) not in source]


def strip_urls(text: str) -> str:
    return _URL.sub("", text).replace("  ", " ").strip()
