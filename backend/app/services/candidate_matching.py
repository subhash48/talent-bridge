"""Candidates against job-related criteria the recruiter chose: a shortlist they make themselves.

"The top 10 for the ML Engineer role" means the applicants whose applications show the most of the
criteria the recruiter picked (or, without any, the job's own listed requirements), and each result
says which ones and where: the candidate's listed skills, their headline, what they wrote in this
application, or their résumé, with the words it was found in. "Available Friday and Saturday" is a
criterion too, read from the days the applicant said they can work. Years of relevant experience the
application states are quoted alongside. Nothing else is read: never demographics, pronouns, portal
activity, engagement or anything else a person could be judged by, and there is no score. Nobody is
rejected or moved: candidates who show none of the criteria simply aren't in this list, and stay in the
pipeline as before. The recruiter decides who to contact.

Experience in closely related work counts, and says so: "Kitchen experience" is also found as restaurant
or cook experience, labelled "Restaurant experience" rather than claiming kitchen work. The related
words are listed below (RELATED), all job-related.
"""

import re
import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import contains_eager

from app.core.enums import ResumePurpose, Weekday
from app.core.errors import BadRequestError
from app.models import Application, Candidate, CandidateResume, Job
from app.models.base import utcnow
from app.schemas.matching import (
    MAX_CRITERIA,
    MAX_CRITERION,
    CandidateMatch,
    EvidenceSource,
    ExperienceNote,
    InterviewState,
    MatchEvidence,
    MatchFilter,
    MatchRequest,
    MatchResult,
)
from app.services import personal_characteristics
from app.services.ai.context import parse_requirements
from app.services.communication.health import assess
from app.services.communication.rules import load_rules
from app.services.pipeline_service import load_snapshots
from app.services.snapshot import ApplicationSnapshot

ORDER = "Most of your criteria first, then the earliest applications. No scores."
INTERVIEW_LABELS: dict[InterviewState, str] = {
    "upcoming": "Interview booked",
    "interviewed": "Interviewed",
    "awaiting_update": "Interviewed, no update since",
    "none": "No interview yet",
}
COMMUNICATION_LABELS = {
    "needs_attention": "Needs an update",
    "due_soon": "Update due within a day",
    "on_track": "On track",
}
SENIORITY = re.compile(r"^(?:senior|sr\.?|junior|jr\.?|lead|staff|principal|mid[- ]level|head of)\s+", re.IGNORECASE)
# "Product Designer" is product design experience; "ML Engineer", ML engineering.
TOPICS = {
    "designer": "design",
    "engineer": "engineering",
    "scientist": "science",
    "manager": "management",
    "researcher": "research",
    "developer": "development",
    "analyst": "analysis",
    "recruiter": "recruiting",
}
YEARS = re.compile(r"\b(\d{1,2})\+?\s*(?:years?|yrs?)(?:'|\u2019)?(?![\w-])", re.IGNORECASE)
# Next to the years: it's experience ("6 years of experience", "worked as … for 6 years", "6+ years designing").
WORKED = re.compile(
    r"\b(experienced?|exp|worked|working|work|career|professional(?:ly)?|building|designing|developing|engineering"
    r"|leading|managing|shipping|practi[cs]ing)\b",
    re.IGNORECASE,
)
# Right after the years: an age or time away, never experience ("52 years old", "3 years of parental leave").
NOT_WORKED_AFTER = re.compile(
    r"^\s*(?:old|of age|ago|off|of (?:\w+ ){0,2}(?:leave|break|sabbatical|gap|absence|unemployment|caregiving|caring)"
    r"|(?:\w+ ){0,2}(?:leave|break|sabbatical|gap|absence))\b",
    re.IGNORECASE,
)
NOT_WORKED_BEFORE = re.compile(r"\b(?:aged?|age of|turning|turned)\s*$", re.IGNORECASE)
SENTENCE = re.compile(r"(?<=[.!?;])\s+|\n+")
# Said not to have it, in the few words before: "no kitchen experience", "never worked in a restaurant",
# "I don't have any barista experience".
NEGATED = re.compile(
    r"\b(?:no|not|never|without|none|zero|cannot|dont|didnt|doesnt|havent|hasnt|hadnt|cant|wont|wasnt|isnt|arent"
    r"|werent|couldnt)\b(?:\W+\w+){0,4}\W*$",
    re.IGNORECASE,
)
# What someone wrote reads as work: a job, a time spent at it, a place they did it. "I love to cook for my
# family" and "I go to the cafe" don't.
AS_WORK = re.compile(
    r"\b(?:work\w*|job|jobs|years?|months?|experience|employ\w*|shifts?|roles?|positions?|served|serving|ran"
    r"|running|managed|cooked|prepped|staff|crew|intern\w*|volunteer\w*|(?:19|20)\d\d)\b|\bas an?\b|\bat (?:an?|the)\b",
    re.IGNORECASE,
)
NOT_WORK = re.compile(
    r"\b(?:for (?:my|our) (?:family|kids|children|friends|partner)|at home|as a hobby|for fun|i (?:love|like|enjoy) to)\b",
    re.IGNORECASE,
)
EXPERIENCE = re.compile(r"\s+experience$", re.IGNORECASE)
# Closely related work that shows the same experience, by the criterion's core words. Each match is labelled
# with the word found ("Restaurant experience"), never as the criterion itself.
# Words with an everyday other meaning ("server" for computers, "host" of a show) aren't among them.
RELATED: dict[str, tuple[str, ...]] = {
    "kitchen": ("restaurant", "line cook", "prep cook", "cook", "chef", "food prep", "catering", "dishwasher"),
    "customer service": (
        "cashier",
        "front of house",
        "retail",
        "barista",
        "serving tables",
        "waiter",
        "waitress",
        "hospitality",
    ),
    "restaurant": ("kitchen", "serving tables", "waiter", "waitress", "front of house", "line cook", "cook"),
    "cashier": ("till", "checkout", "point of sale", "register"),
    "barista": ("coffee", "espresso", "cafe"),
    "warehouse": ("forklift", "picking", "packing", "inventory", "stockroom"),
    "delivery": ("driver", "courier", "driving"),
    "cleaning": ("cleaner", "janitorial", "housekeeping"),
    "retail": ("cashier", "sales associate", "shop", "store"),
}


async def match(session: AsyncSession, request: MatchRequest, now: datetime | None = None) -> MatchResult:
    now = now or utcnow()
    query = (
        select(Application)
        .join(Application.candidate)
        .join(Application.job)
        .options(contains_eager(Application.candidate), contains_eager(Application.job))
        .where(Application.archived_at.is_(None))
        .order_by(Application.applied_at, Application.id)
    )
    if request.job_ids:
        query = query.where(Application.job_id.in_(request.job_ids))
    if request.stage is not None:
        query = query.where(Application.stage == request.stage)
    if request.application_ids is not None:
        query = query.where(Application.id.in_(request.application_ids))
    applications = list((await session.scalars(query)).unique())

    filters = await _describe(session, request)
    if request.location:
        place = request.location.casefold()
        applications = [app for app in applications if place in (app.candidate.location or "").casefold()]
    if request.messaging is not None:
        applications = [app for app in applications if app.candidate_messaging_enabled == request.messaging]
    if request.interview is not None or request.communication is not None:
        applications = await _by_progress(session, applications, request, now)

    criteria, source = request.skills, "recruiter"
    if any(personal_characteristics.mentions(term) for term in criteria):
        raise BadRequestError(personal_characteristics.REFUSAL, code="personal_characteristic")
    if not criteria and request.job_ids:
        jobs = await session.scalars(select(Job).where(Job.id.in_(request.job_ids)))
        listed = (item for job in jobs for item in parse_requirements(job.description))
        # A posting's line that's about a person rather than the work is never matched on, and the criteria are
        # what a request may send back (the Shortlist panel offers them to edit): 20, of 60 characters at most.
        kept = (item for item in listed if len(item) <= MAX_CRITERION and not personal_characteristics.mentions(item))
        criteria = list(dict.fromkeys(kept))[:MAX_CRITERIA]
        source = "job_requirements"
    if not criteria:
        source = "none"

    days = [day for day in Weekday if day in request.available_days]
    resumes = await _resume_texts(session, {app.candidate_id for app in applications})
    found = [_match(app, criteria, days, resumes.get(app.candidate_id)) for app in applications]
    # Only what was asked for leaves anyone out. The job's own requirements, used when nothing was asked,
    # order everyone who applied by what their application shows, and hide no one.
    asked = bool(criteria and source == "recruiter") or bool(days)
    matching = [item for item in found if item.matched] if asked else found
    matching.sort(key=lambda item: (-item.matched, item.applied_at, item.name))
    return MatchResult(
        criteria=criteria,
        available_days=days,
        criteria_source=source,  # type: ignore[arg-type]
        filters=filters,
        considered=len(applications),
        matching=len(matching),
        limit=request.limit,
        items=matching[: request.limit],
        order=ORDER,
    )


def _match(application: Application, criteria: list[str], days: list[Weekday], resume: str | None) -> CandidateMatch:
    candidate: Candidate = application.candidate
    evidence = [_evidence(term, candidate, application.experience_note, resume) for term in criteria]
    evidence += [_available(day, application) for day in days]
    return CandidateMatch(
        application_id=application.id,
        candidate_id=candidate.id,
        name=candidate.full_name,
        job_id=application.job_id,
        job_title=application.job.title,
        company_name=application.job.company.name,
        stage=application.stage,
        location=candidate.location,
        applied_at=application.applied_at,
        matched=sum(1 for item in evidence if item.matched),
        evidence=evidence,
        experience=experience(application.job.title, candidate.headline, resume),
    )


def _norm(text: str) -> str:
    return " ".join(text.casefold().replace("-", " ").split())


def _mentions(text: str | None, term: str) -> bool:
    if not text:
        return False
    said = term.strip()
    if 0 < len(said.replace("#", "").replace("+", "")) <= 2:
        # "Go", "R", "C", "UX": also everyday words and letters, so only as a name is written ("Go", "GO", never
        # "go"), and never inside another word or name ("go-to-market", "R&D", "C-suite", "C++" for "C").
        names = {said.upper(), said[:1].upper() + said[1:].lower()}
        pattern = "|".join(map(re.escape, sorted(names)))
        return re.search(rf"(?<![\w&/.+#-])(?:{pattern})(?![\w&/+#-])", text) is not None
    words = _norm(term).split()
    if not words:
        return False
    # Singular or plural: "design system" and "design systems" are the same thing ("Sass" isn't "SAS").
    plural = len(words[-1]) > 3 and words[-1].endswith("s") and not words[-1].endswith("ss")
    last = words[-1][:-1] if plural else words[-1]
    pattern = r"[\s-]+".join([*map(re.escape, words[:-1]), re.escape(last)])
    return re.search(rf"(?<![\w]){pattern}(?:e?s)?(?![\w])", text.casefold()) is not None


def _evidence(term: str, candidate: Candidate, note: str | None, resume: str | None) -> MatchEvidence:
    """Where the application shows the criterion: a listed skill first, then the headline, then what they wrote
    in this application, then the résumé; and only then closely related work (RELATED), said as such."""
    core = EXPERIENCE.sub("", term.strip()) or term
    wanted = _norm(term)
    if any(_norm(skill) in (wanted, _norm(core)) or _mentions(skill, core) for skill in candidate.skills or []):
        return MatchEvidence(criterion=term, matched=True, source="skills", label=term)
    texts: tuple[tuple[EvidenceSource, str | None], ...] = (
        ("headline", candidate.headline),
        ("application", note),
        ("resume", resume),
    )
    for words, label in ((core, term), *((related, _related_label(term, related)) for related in _related(core))):
        for source, text in texts:
            sentence = _shown(text, words, source)
            if sentence is not None:
                return MatchEvidence(criterion=term, matched=True, source=source, label=label, quote=_short(sentence))
    return MatchEvidence(criterion=term, matched=False, label=term)


def _shown(text: str | None, words: str, source: EvidenceSource) -> str | None:
    """The first sentence that shows the words as experience: never one saying it's missing ("no kitchen
    experience"); outside the headline, not about home or a hobby; and in what they wrote with the application
    (not a résumé, which is about work throughout), about work."""
    for sentence in SENTENCE.split(text or ""):
        if not _mentions(sentence, words):
            continue
        before = sentence.casefold()[: _position(sentence, words)].replace("’", "'").replace("'", "")
        if NEGATED.search(before):
            continue
        if source != "headline" and NOT_WORK.search(sentence):
            continue
        if source == "application" and not AS_WORK.search(sentence):
            continue
        return sentence.strip()
    return None


def _position(sentence: str, words: str) -> int:
    """Where the words start in the sentence (a match _mentions() found)."""
    first = _norm(words).split()[0]
    found = re.search(rf"(?<![\w]){re.escape(first)}", sentence.casefold())
    return found.start() if found else 0


def _related(core: str) -> tuple[str, ...]:
    return RELATED.get(_norm(core), ())


def _related_label(term: str, related: str) -> str:
    """ "Restaurant experience" for kitchen experience found as restaurant work."""
    said = related[:1].upper() + related[1:]
    return f"{said} experience" if EXPERIENCE.search(term) else said


def _short(sentence: str) -> str:
    """The sentence the words were found in, as written, up to 160 characters."""
    return sentence if len(sentence) <= 160 else f"{sentence[:159].rstrip()}…"


def _available(day: Weekday, application: Application) -> MatchEvidence:
    """A day the applicant said they can work, from their application. Never assumed from anything else."""
    if day.value in (application.availability or []):
        return MatchEvidence(
            criterion=day.label, matched=True, source="application", kind="availability", label=f"{day.label} available"
        )
    return MatchEvidence(
        criterion=day.label, matched=False, kind="availability", label=f"No {day.label} availability given"
    )


def experience(job_title: str, headline: str | None, resume: str | None) -> ExperienceNote | None:
    """Years of experience the application states in a sentence about this kind of work, quoted as written: the
    sentence names every word of the job ("product" and "design" for a Product Designer), and the years are
    said as experience. Never an age ("29 years old") or time away ("3 years of parental leave")."""
    words = SENIORITY.sub("", job_title.strip()).split()
    stems = {word.casefold()[:5] for word in words if len(word) >= 4} | {
        word.casefold() for word in words if word.isupper()
    }
    if not stems:
        return None
    topic = " ".join(word if word.isupper() else TOPICS.get(word.casefold(), word.casefold()) for word in words)
    for source, text in (("headline", headline), ("resume", resume)):
        for sentence in SENTENCE.split(text or ""):
            lowered = sentence.casefold()
            if not all(re.search(rf"\b{re.escape(stem)}", lowered) for stem in stems):
                continue
            for years in YEARS.finditer(sentence):
                count = int(years.group(1))
                around = sentence[max(0, years.start() - 50) : years.end() + 50]
                if (
                    not 1 <= count <= 50
                    or NOT_WORKED_AFTER.match(sentence[years.end() :])
                    or NOT_WORKED_BEFORE.search(sentence[: years.start()])
                    or not WORKED.search(around)
                ):
                    continue
                return ExperienceNote(
                    label=f"{count} year{'' if count == 1 else 's'} {topic} experience",
                    source=source,  # type: ignore[arg-type]
                    quote=sentence.strip()[:200],
                )
    return None


async def _resume_texts(session: AsyncSession, candidate_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Each candidate's latest résumé text, where there is one."""
    if not candidate_ids:
        return {}
    rows = await session.execute(
        select(CandidateResume.candidate_id, CandidateResume.text)
        .where(
            CandidateResume.candidate_id.in_(candidate_ids),
            CandidateResume.text.is_not(None),
            CandidateResume.purpose == ResumePurpose.APPLICATION,  # never a candidate's private library
        )
        .order_by(CandidateResume.created_at.desc())
    )
    texts: dict[uuid.UUID, str] = {}
    for candidate_id, text in rows.all():
        texts.setdefault(candidate_id, text)
    return texts


def interview_state(
    snapshot: ApplicationSnapshot, last_update_at: datetime | None, now: datetime
) -> set[InterviewState]:
    states: set[InterviewState] = set()
    held = snapshot.last_interview(now)
    if snapshot.upcoming_interview(now) is not None:
        states.add("upcoming")
    if held is not None:
        states.add("interviewed")
        if last_update_at is None or last_update_at < held.scheduled_at:
            states.add("awaiting_update")
    if not states:
        states.add("none")
    return states


async def _by_progress(
    session: AsyncSession, applications: list[Application], request: MatchRequest, now: datetime
) -> list[Application]:
    rules = await load_rules(session)
    kept = []
    for snapshot in await load_snapshots(session, applications):
        health = assess(snapshot, rules, now)
        if request.communication is not None and health.status != request.communication:
            continue
        if request.interview is not None and request.interview not in interview_state(
            snapshot, health.last_update_at, now
        ):
            continue
        kept.append(snapshot.application)
    return kept


async def _describe(session: AsyncSession, request: MatchRequest) -> list[MatchFilter]:
    """Every filter in force, in the recruiter's words, so nothing is applied out of sight."""
    filters: list[MatchFilter] = []
    if request.job_ids:
        jobs = list(await session.scalars(select(Job).where(Job.id.in_(request.job_ids)).order_by(Job.title)))
        filters += [MatchFilter(key=f"job:{job.id}", label=f"Job: {job.title} · {job.company.name}") for job in jobs]
    if request.stage is not None:
        filters.append(MatchFilter(key="stage", label=f"Stage: {request.stage.label}"))
    if request.location:
        filters.append(MatchFilter(key="location", label=f"Location: {request.location}"))
    if request.interview is not None:
        filters.append(MatchFilter(key="interview", label=INTERVIEW_LABELS[request.interview]))
    if request.communication is not None:
        filters.append(
            MatchFilter(
                key="communication", label=COMMUNICATION_LABELS.get(request.communication, request.communication)
            )
        )
    if request.messaging is not None:
        filters.append(MatchFilter(key="messaging", label="Can message you" if request.messaging else "Messaging off"))
    if request.application_ids is not None:
        filters.append(MatchFilter(key="in_view", label=f"The {len(request.application_ids)} candidates in view"))
    return filters
