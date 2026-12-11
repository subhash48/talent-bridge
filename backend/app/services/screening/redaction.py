"""Identity-neutral review (rule 11). With blind review on for a job, the screening API never returns an
applicant's name, email, phone, address, location or profile links, in the record or inside their résumé's
text and quotes. The values are withheld by the server, not hidden by the page, and seeing them takes an
explicit reveal that is recorded in the audit trail.
"""

import hashlib
import re
import uuid

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE = re.compile(r"(?<!\w)\+?\d[\d ()./-]{6,}\d(?!\w)")
_URL = re.compile(r"(?:https?://|www\.)\S+|(?:linkedin\.com|github\.com)/\S+", re.IGNORECASE)
_ADDRESS = re.compile(
    r"\b\d{1,5}\s+(?:[A-Z][\w.-]*\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Way|Place|Pl)\b\.?"
    # ...and the flat, town, state and postcode written after it on the same line.
    r"(?:,?[ \t]+(?:Apt|Apartment|Suite|Unit|Flat|#)\.?[ \t]*\w+)?"
    r"(?:,[ \t]*[A-Z][\w.'-]*(?:[ \t]+[A-Z][\w.'-]*){0,2}){0,3}"
    r"(?:,?[ \t]+\d{5}(?:-\d{4})?)?",
)
_YEAR_RANGE = re.compile(r"(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}")

REDACTED = "[withheld]"


def _phone(match: re.Match[str]) -> str:
    """A phone number is withheld; dates ("06/2018 - 08/2019", "2019 - 2021") and short numbers stay."""
    text = match.group(0)
    if "/" in text or _YEAR_RANGE.fullmatch(text.strip()) or sum(character.isdigit() for character in text) < 9:
        return text
    return REDACTED


def code(application_id: uuid.UUID) -> str:
    """A stable, meaningless label for an applicant in blind review: "Applicant 7F3A"."""
    return "Applicant " + hashlib.sha1(str(application_id).encode()).hexdigest()[:4].upper()


def redact(text: str | None, names: tuple[str, ...]) -> str | None:
    """The text with the applicant's names, emails, phone numbers, links and postal addresses withheld."""
    if text is None:
        return None
    out = _EMAIL.sub(REDACTED, text)
    out = _URL.sub(REDACTED, out)
    out = _ADDRESS.sub(REDACTED, out)
    out = _PHONE.sub(_phone, out)
    for name in sorted({name for name in names if len(name) >= 2}, key=len, reverse=True):
        out = re.sub(rf"\b{re.escape(name)}\b", REDACTED, out, flags=re.IGNORECASE)
    return out
