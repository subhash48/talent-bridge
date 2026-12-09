"""What can be posted on Hirvello Gigs, and what needs a person to look first.

Refused outright:
- services for children or teenagers (tutoring a child, babysitting, coaching a youth team): Hirvello has no
  safeguarding or background checks yet, and won't pretend otherwise;
- restricted or high-risk services: adult content, weapons, drugs, gambling, money transfers and loans,
  "pay a fee to apply", medical, legal or immigration advice;
- contact details in the request (emails, phone numbers, links): people reach each other through Hirvello
  messages, so nobody's contact details are published;
- shouting and repeated punctuation, and the same request posted twice.

Held for review instead of published: a request with a very high budget for its unit, or one reported by
several people (services/gigs/service.py). Nothing here claims identity checks, background checks, payment
protection or dispute resolution: Hirvello Gigs has none of them.
"""

import re

from app.schemas.gigs import GigFields

_MINORS = re.compile(
    r"\b(?:my (?:son|daughter|kids?|child(?:ren)?|teen(?:ager)?s?|boy|girl)|for (?:a|my|our) (?:child|kid|teen(?:ager)?)"
    r"|babysit\w*|baby[- ]?sit\w*|nanny|childminder|toddlers?|infants?|kids?|children|teen(?:ager)?s?|minors?"
    r"|(?:high|middle|elementary|primary|secondary) school (?:student|pupil|kid)s?|under[- ]?(?:1[0-8]|[5-9])s?"
    r"|\b(?:[4-9]|1[0-7])[- ]?(?:year[- ]?olds?|yo)\b|youth (?:team|league|player)s?|grade [1-9]\b)",
    re.IGNORECASE,
)
_RESTRICTED = re.compile(
    r"\b(?:escort\w*|adult (?:content|services|work)|sugar (?:daddy|mommy|baby)|massage|onlyfans|weapons?|guns?|"
    r"firearms?|ammunition|cbd|marijuana|cannabis|weed|drugs?|prescriptions?|gambl\w*|casino|betting|loans?|"
    r"crypto\w*|bitcoin|forex|wire transfer|gift ?cards?|send (?:me )?money|western union|pay (?:a|the) fee|"
    r"upfront (?:fee|payment|deposit)|deposit required|medical advice|diagnos\w*|legal advice|immigration advice|"
    r"visa sponsorship|essay writing service|write my (?:exam|thesis|dissertation)|take my (?:exam|test|class))\b",
    re.IGNORECASE,
)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\w)\+?\d[\d ().-]{7,}\d(?!\w)")
_LINK = re.compile(r"https?://|www\.|\b[\w-]+\.(?:com|net|org|io|co|me|ly|app)\b", re.IGNORECASE)
_SHOUTING = re.compile(r"[!?$]{3,}")
# Per unit, past these a budget is unusual enough for a person to look before it's listed.
REVIEW_ABOVE = {"hour": 500, "session": 1000, "week": 10_000, "month": 30_000, "fixed": 50_000}

MINORS = (
    "Requests involving children or teenagers aren't available on Hirvello Gigs yet: they need safeguarding and "
    "background checks Hirvello doesn't offer. Adult learners and adult clients only."
)
RESTRICTED = "This kind of service can't be posted on Hirvello Gigs."
CONTACT = "Leave contact details and links out of the request. People reach you through Hirvello messages."
SHOUTING = "Please write the request in plain sentences, without repeated punctuation or all capitals."


def _has_phone(text: str) -> bool:
    """A phone number: nine or more digits in one run of digits, spaces, dots, dashes and brackets, that isn't a
    date (2026-01-15) or a range of years."""
    for match in _PHONE.finditer(text):
        value = match.group(0)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}|(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}", value.strip()):
            continue
        if sum(character.isdigit() for character in value) >= 9:
            return True
    return False


def has_contact(text: str) -> bool:
    """Whether the text carries an email address, a phone number or a link."""
    return bool(_EMAIL.search(text) or _has_phone(text) or _LINK.search(text))


def _text(fields: GigFields) -> str:
    return " ".join(
        filter(
            None, [fields.title, fields.description, fields.schedule, fields.duration, fields.location, *fields.skills]
        )
    )


def check(fields: GigFields) -> tuple[list[str], bool]:
    """(problems that stop it being posted, whether a person should review it before it's listed)."""
    text = _text(fields)
    problems: list[str] = []
    if _MINORS.search(text):
        problems.append(MINORS)
    if _RESTRICTED.search(text):
        problems.append(RESTRICTED)
    if has_contact(text):
        problems.append(CONTACT)
    letters = [character for character in fields.title + fields.description if character.isalpha()]
    if _SHOUTING.search(text) or (
        len(letters) > 30 and sum(character.isupper() for character in letters) / len(letters) > 0.5
    ):
        problems.append(SHOUTING)
    budget = max(value for value in (fields.budget_min, fields.budget_max, 0) if value is not None)
    needs_review = budget > REVIEW_ABOVE[fields.payment_unit]
    return problems, needs_review


def fingerprint(fields: GigFields) -> str:
    """The description in lowercase words, to spot the same request posted twice."""
    return " ".join(re.findall(r"[a-z0-9]+", fields.description.lower()))
