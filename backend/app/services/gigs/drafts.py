"""A gig request drafted from someone's own words ("I need a Python tutor twice a week, online, $20 an hour").

The draft is only ever a draft: the person reviews and edits it, and nothing is posted until they publish it.
The AI fills the fields; a rule-based reader does the same when there's no AI, and is what the AI's answer is
checked against: a budget, a schedule or a skill the person didn't mention is never added. Both drafts pass
through the same policy as a published request, so a draft for something Hirvello can't list says why at once.
"""

import re
import uuid

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.gigs import GigDraft, GigFields
from app.services.ai import structured
from app.services.ai.client import AIProvider
from app.services.ai.untrusted import fence
from app.services.evidence import skills
from app.services.gigs import policy

_BUDGET = re.compile(
    r"(?P<currency>[$£€])\s?(?P<low>\d{1,6})(?:\s*(?:-|–|to)\s*[$£€]?\s?(?P<high>\d{1,6}))?"
    r"(?:\s*(?:/|per|an?|each)\s*(?P<unit>hour|hr|session|lesson|class|week|month))?",
    re.IGNORECASE,
)
_CURRENCIES = {"$": "USD", "£": "GBP", "€": "EUR"}
_UNITS = {
    "hour": "hour",
    "hr": "hour",
    "session": "session",
    "lesson": "session",
    "class": "session",
    "week": "week",
    "month": "month",
}
_TIMES = {"once": 1, "twice": 2, "three times": 3, "four times": 4, "five times": 5, "every day": 7, "daily": 7}
_CATEGORIES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (category, re.compile(pattern, re.IGNORECASE))
    for category, pattern in (
        (
            "language",
            r"\b(?:spanish|french|german|english|mandarin|japanese|arabic|hindi|language|conversation practice)\b",
        ),
        (
            "sports_coaching",
            r"\b(?:football|soccer|tennis|basketball|swimming|golf|cricket|running) (?:coach|coaching|lessons?|training)\b|\bcoach\b",
        ),
        ("fitness", r"\b(?:personal trainer|personal training|fitness|workout|yoga|pilates|strength training)\b"),
        ("design", r"\b(?:logo|graphic design|designer|branding|illustration|poster|flyer)\b"),
        ("video", r"\b(?:video edit\w*|editor for (?:my )?videos?|youtube|reels|premiere|final cut)\b"),
        ("web", r"\b(?:website|web site|web developer|wordpress|shopify|landing page|web app)\b"),
        ("admin", r"\b(?:admin\w*|data entry|bookkeep\w*|virtual assistant|scheduling|inbox)\b"),
        ("tutoring", r"\b(?:tutor\w*|teach(?:er|ing)?|lessons?|learn)\b"),
        ("academic", r"\b(?:homework|study help|exam prep|statistics|calculus|physics|chemistry)\b"),
        ("part_time", r"\b(?:part[- ]time|help with|assistant|helper)\b"),
    )
)


def rules_fields(text: str) -> GigFields | None:
    """The fields the person's words actually give. Never a budget, schedule or skill they didn't mention."""
    words = " ".join(text.split())
    category = next((name for name, pattern in _CATEGORIES if pattern.search(words)), "other")
    # "Tutor" is the Teaching skill, which a tutoring request's category already says.
    restated = {"Teaching"} if category in ("tutoring", "language", "academic") else set()
    found_skills = [found.skill.name for found in skills.find(words) if found.skill.name not in restated]
    budget = _BUDGET.search(words)
    low = int(budget.group("low")) if budget else None
    high = int(budget.group("high")) if budget and budget.group("high") else None
    unit = _UNITS.get((budget.group("unit") or "").lower(), "hour") if budget else "hour"
    times = next(
        (
            count
            for phrase, count in _TIMES.items()
            if re.search(rf"\b{phrase}\b(?: a| per)? week", words, re.IGNORECASE)
        ),
        None,
    )
    if times is None and re.search(r"\b(?:daily|every day)\b", words, re.IGNORECASE):
        times = 7
    remote = re.search(r"\b(?:online|remote(?:ly)?|zoom|video call|virtual)\b", words, re.IGNORECASE)
    in_person = re.search(r"\b(?:in person|in-person|at my (?:home|house|place)|near me|local)\b", words, re.IGNORECASE)
    place = re.search(r"\b(?:in|near|around) ([A-Z][\w'-]+(?:,? [A-Z][\w'-]+)?)", words)
    mode = "either" if remote and in_person else "in_person" if in_person else "remote"
    subject = found_skills[0] if found_skills else None
    noun = {
        "tutoring": "tutor", "language": "language tutor", "sports_coaching": "coach", "fitness": "personal trainer",
        "design": "designer", "video": "video editor", "web": "web developer", "admin": "assistant",
        "academic": "study helper", "part_time": "helper", "other": "helper",
    }[category]  # fmt: skip
    title = f"{subject} {noun}" if subject and category in ("tutoring", "web", "design", "video") else noun.capitalize()
    title = title[0].upper() + title[1:]
    if times:
        title += f", {times}x a week"
    description = words if len(words) >= 20 else f"{words}. Details to be agreed."
    try:
        return GigFields(
            title=title[:120],
            category=category,  # type: ignore[arg-type]
            description=description[:4000],
            mode=mode,  # type: ignore[arg-type]
            location=place.group(1) if place and mode != "remote" else ("To be agreed" if mode != "remote" else None),
            budget_min=low if high is not None else None,
            budget_max=high if high is not None else low,
            currency=_CURRENCIES.get(budget.group("currency"), "USD") if budget else "USD",
            payment_unit=unit,  # type: ignore[arg-type]
            recurrence="recurring" if times else "one_time",
            sessions_per_week=times,
            skills=found_skills[:10],
        )
    except ValidationError:
        return None


SYSTEM = structured.system_prompt(
    "You turn a person's description of help they need into a structured request they will review before posting.",
    "- Use only what the person wrote. Never add a budget, schedule, location, skill or requirement they didn't give.",
    "- Write a clear, friendly title and description in the first person.",
    "- No contact details, links or names.",
)

PROMPT = """{text}

Return a JSON object with: "title" (short), "category" (one of tutoring, academic, sports_coaching, language, fitness, design, video, web, admin, part_time, other), "description" (2 to 4 sentences, 20+ characters), "mode" (remote, in_person or either), "location" (only if given), "budget_min" and "budget_max" (whole numbers, only if given), "currency" (3 letters), "payment_unit" (hour, session, week, month or fixed), "recurrence" (one_time or recurring), "sessions_per_week" (only if given), "duration", "schedule" (only if given), "skills" (array, only if named)."""


def _numbers(text: str) -> set[int]:
    return {int(value) for value in re.findall(r"\d+", text)}


async def draft(session: AsyncSession, provider: AIProvider, text: str, user_id: uuid.UUID | None) -> GigDraft:
    base = rules_fields(text)
    said = _numbers(text)

    def check(fields: GigFields) -> GigFields:
        for value in (fields.budget_min, fields.budget_max, fields.sessions_per_week):
            if value is not None and value not in said:
                raise structured.Rejected("a number the person didn't give")
        if any(not skills.term_pattern(skill).search(text) for skill in fields.skills):
            raise structured.Rejected("a skill the person didn't name")
        return fields

    result = await structured.generate(
        provider,
        feature="gigs.draft",
        system=SYSTEM,
        prompt=PROMPT.format(text=fence("request", text, 1000)),
        schema=GigFields,
        fallback=lambda: (
            base
            or GigFields(title="Help needed", category="other", description=f"{text.strip()} Details to be agreed.")
        ),
        check=check,
        user_id=user_id,
        session=session,
    )
    fields = result.value
    problems, _ = policy.check(fields)
    return GigDraft(fields=fields, problems=problems, generator=result.source)
