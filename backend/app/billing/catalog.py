"""The billing catalog: every plan, its price, its limits, its features and what each AI action costs in credits.

This module is the only place a price or a limit is written. The backend enforces it, the website's pricing page
shows a snapshot of it (frontend/lib/billing/catalog.json, checked against this file by the tests), Stripe's prices
are created from it (python -m app.db.billing stripe-setup) and checkout refuses any Stripe price whose amount
doesn't match it. The Marketing Studio edits the words around the prices, never the prices.

To add a plan or change an entitlement: edit PLANS or FEATURES here, bump CATALOG_VERSION, regenerate the snapshot
(python -m app.db.billing export-catalog), and for a new or repriced paid plan create its Stripe prices. Existing
subscribers keep the Stripe price they pay until they change plan; see docs/billing.md.
"""

import json
from dataclasses import dataclass, field
from enum import StrEnum
from itertools import pairwise
from typing import Any

CATALOG_VERSION = "2026-12-20"
CURRENCY = "usd"
# A year costs ten months: two months free, about 16.7% off.
ANNUAL_MONTHS = 10


class Category(StrEnum):
    """Who a plan is for. A candidate pays for themselves; a small business and a recruiting team per workspace."""

    CANDIDATE = "candidate"
    SMALL_BUSINESS = "small_business"
    RECRUITER = "recruiter"


class Tier(StrEnum):
    BASIC = "basic"
    PLUS = "plus"
    PRO = "pro"


TIER_RANK = {Tier.BASIC: 0, Tier.PLUS: 1, Tier.PRO: 2}


class Interval(StrEnum):
    MONTH = "month"
    YEAR = "year"


class Availability(StrEnum):
    """Whether a feature works today. A planned feature is shown as planned and never as included (section 5 of the
    pricing brief: nothing unimplemented is advertised as available)."""

    AVAILABLE = "available"
    PLANNED = "planned"


@dataclass(frozen=True)
class Feature:
    key: str
    label: str
    availability: Availability = Availability.AVAILABLE
    # What it is, in a line, for the comparison table. The Studio may add a longer explanation.
    detail: str = ""


@dataclass(frozen=True)
class Limits:
    """Per month for credits. None means the limit doesn't apply to this category (a candidate has no jobs)."""

    ai_credits: int
    active_jobs: int | None = None
    seats: int | None = None


@dataclass(frozen=True)
class Plan:
    code: str
    category: Category
    tier: Tier
    name: str
    monthly_cents: int
    limits: Limits
    # Every feature the plan includes, its tier's and the ones below it.
    features: tuple[str, ...] = field(default=())

    @property
    def free(self) -> bool:
        return self.monthly_cents == 0

    @property
    def annual_cents(self) -> int:
        return self.monthly_cents * ANNUAL_MONTHS

    def price_cents(self, interval: Interval) -> int:
        return self.annual_cents if interval == Interval.YEAR else self.monthly_cents

    def lookup_key(self, interval: Interval) -> str:
        """The Stripe price's lookup_key, which is how Hirvello finds the price to charge (never a hard-coded id)."""
        return f"hirvello_{self.code}_{'annual' if interval == Interval.YEAR else 'monthly'}"

    @property
    def rank(self) -> int:
        return TIER_RANK[self.tier]


def _features(
    *entries: tuple[str, str] | tuple[str, str, Availability] | tuple[str, str, Availability, str],
) -> dict[str, Feature]:
    features: dict[str, Feature] = {}
    for entry in entries:
        key, label, *rest = entry
        availability = rest[0] if rest else Availability.AVAILABLE
        detail = rest[1] if len(rest) > 1 else ""
        features[key] = Feature(key, label, availability, detail)  # type: ignore[arg-type]
    return features


A, P = Availability.AVAILABLE, Availability.PLANNED

# Every feature a plan can list, with whether it exists today. Audited 2026-12-20 against the code (docs/billing.md,
# "Feature availability"); flip a feature to AVAILABLE only once it is built, tested and secured.
FEATURES: dict[str, Feature] = _features(
    # Candidates
    ("candidate.profile", "Candidate profile", A),
    ("candidate.job_discovery", "Job discovery", A, "The job board and job alerts."),
    ("candidate.applications", "Job applications", A, "Apply to any job, on any plan."),
    ("candidate.tracking", "Application tracking", A, "Every application, its stage and its messages in one place."),
    (
        "candidate.interview_notifications",
        "Interview notifications",
        A,
        "Interview invitations and changes in your portal.",
    ),
    (
        "candidate.copilot_basic",
        "Basic Career Copilot",
        A,
        "What your résumé shows for a job, who to contact, and answers about your applications.",
    ),
    (
        "candidate.resume_analysis",
        "AI résumé analysis",
        A,
        "The requirements your résumé doesn't show yet, with resources.",
    ),
    ("candidate.resume_tailoring", "Résumé tailoring", P),
    ("candidate.match_insights", "Job match insights", P),
    (
        "candidate.interview_prep",
        "AI interview preparation",
        A,
        "Preparation for each interview, from the job and your résumé.",
    ),
    (
        "candidate.application_assistance",
        "Personalized application assistance",
        A,
        "Cover letters, outreach notes and follow-ups drafted from your résumé and the job.",
    ),
    ("candidate.copilot_advanced", "Advanced Career Copilot", P),
    ("candidate.mock_interviews", "AI mock interviews", A, "Practice questions with coaching on every answer."),
    (
        "candidate.career_guidance",
        "Personalized career guidance",
        A,
        "Portfolio project plans aimed at the jobs you want.",
    ),
    ("candidate.resume_analysis_advanced", "Advanced résumé analysis", P),
    ("candidate.interview_feedback_advanced", "Advanced interview feedback", P),
    # Small businesses
    ("business.applicants", "Applicant management", A),
    ("business.messaging", "Candidate messaging", A),
    ("business.bobby_basic", "Basic Bobby AI assistant", A, "Post jobs and follow up with applicants by asking Bobby."),
    ("business.bobby_advanced", "Advanced Bobby functionality", P),
    ("business.applicant_summaries", "AI applicant summaries", P),
    (
        "business.interview_scheduling",
        "Interview scheduling",
        A,
        "Invite applicants to interviews and track who confirmed.",
    ),
    ("business.locations", "Multiple business locations", P),
    ("business.analytics_advanced", "Advanced hiring analytics", P),
    ("business.workflows_advanced", "Advanced hiring workflows", P),
    # Recruiting teams
    ("recruiter.dashboard", "Recruitment dashboard", A),
    ("recruiter.candidates", "Candidate management", A),
    ("recruiter.pipelines", "Recruitment pipelines", A),
    ("recruiter.interviews", "Interview management", A),
    (
        "recruiter.ai_screening",
        "AI-assisted screening",
        A,
        "AI finds the evidence for your criteria in each application. People make every decision.",
    ),
    ("recruiter.custom_workflows", "Custom hiring workflows", P),
    ("recruiter.analytics", "Recruitment analytics", A, "Response times, waiting candidates and communication health."),
    ("recruiter.reporting_advanced", "Advanced reporting", P),
    ("recruiter.permissions_advanced", "Advanced team permissions", P),
    ("recruiter.integrations", "Supported advanced integrations", A, "Ashby sync, set up with the Hirvello team."),
    # Everyone
    ("support.priority", "Priority support", P),
)

_CANDIDATE_BASIC = (
    "candidate.profile",
    "candidate.job_discovery",
    "candidate.applications",
    "candidate.tracking",
    "candidate.interview_notifications",
    "candidate.copilot_basic",
)
_CANDIDATE_PLUS = (
    *_CANDIDATE_BASIC,
    "candidate.resume_analysis",
    "candidate.resume_tailoring",
    "candidate.match_insights",
    "candidate.interview_prep",
    "candidate.application_assistance",
)
_CANDIDATE_PRO = (
    *_CANDIDATE_PLUS,
    "candidate.copilot_advanced",
    "candidate.mock_interviews",
    "candidate.career_guidance",
    "candidate.resume_analysis_advanced",
    "candidate.interview_feedback_advanced",
)
_BUSINESS_BASIC = ("business.applicants", "business.messaging", "business.bobby_basic")
_BUSINESS_PLUS = (
    *_BUSINESS_BASIC,
    "business.bobby_advanced",
    "business.applicant_summaries",
    "business.interview_scheduling",
)
_BUSINESS_PRO = (
    *_BUSINESS_PLUS,
    "business.locations",
    "business.analytics_advanced",
    "business.workflows_advanced",
    "support.priority",
)
# What a recruiting workspace always has, with or without a plan: its own data and the people waiting on it. A paid
# plan adds job slots, seats, AI credits and the features below.
RECRUITER_CORE = ("recruiter.dashboard", "recruiter.candidates", "recruiter.pipelines", "recruiter.interviews")
_RECRUITER_PLUS = (*RECRUITER_CORE, "recruiter.ai_screening", "recruiter.custom_workflows", "recruiter.analytics")
_RECRUITER_PRO = (
    *_RECRUITER_PLUS,
    "recruiter.reporting_advanced",
    "recruiter.permissions_advanced",
    "recruiter.integrations",
    "support.priority",
)

PLANS: dict[str, Plan] = {
    plan.code: plan
    for plan in (
        Plan("candidate_basic", Category.CANDIDATE, Tier.BASIC, "Basic", 0, Limits(ai_credits=5), _CANDIDATE_BASIC),
        Plan("candidate_plus", Category.CANDIDATE, Tier.PLUS, "Plus", 999, Limits(ai_credits=100), _CANDIDATE_PLUS),
        Plan("candidate_pro", Category.CANDIDATE, Tier.PRO, "Pro", 1999, Limits(ai_credits=300), _CANDIDATE_PRO),
        Plan(
            "small_business_basic",
            Category.SMALL_BUSINESS,
            Tier.BASIC,
            "Basic",
            0,
            Limits(ai_credits=20, active_jobs=1, seats=1),
            _BUSINESS_BASIC,
        ),
        Plan(
            "small_business_plus",
            Category.SMALL_BUSINESS,
            Tier.PLUS,
            "Plus",
            2900,
            Limits(ai_credits=300, active_jobs=5, seats=3),
            _BUSINESS_PLUS,
        ),
        Plan(
            "small_business_pro",
            Category.SMALL_BUSINESS,
            Tier.PRO,
            "Pro",
            7900,
            Limits(ai_credits=1000, active_jobs=20, seats=10),
            _BUSINESS_PRO,
        ),
        Plan(
            "recruiter_basic",
            Category.RECRUITER,
            Tier.BASIC,
            "Basic",
            4900,
            Limits(ai_credits=500, active_jobs=5, seats=2),
            RECRUITER_CORE,
        ),
        Plan(
            "recruiter_plus",
            Category.RECRUITER,
            Tier.PLUS,
            "Plus",
            14900,
            Limits(ai_credits=2500, active_jobs=25, seats=5),
            _RECRUITER_PLUS,
        ),
        Plan(
            "recruiter_pro",
            Category.RECRUITER,
            Tier.PRO,
            "Pro",
            29900,
            Limits(ai_credits=10000, active_jobs=100, seats=15),
            _RECRUITER_PRO,
        ),
    )
}

# A recruiting workspace with no plan (before its first purchase or trial, or after a paid plan ends): it keeps its
# data and can keep talking to the people already in its pipeline, but opens no new jobs, adds nobody beyond one
# seat (its admin) and uses no AI.
RECRUITER_UNSUBSCRIBED = Limits(ai_credits=0, active_jobs=0, seats=1)

# The plan a new account of each category starts on. Recruiting teams have no free plan.
DEFAULT_PLAN: dict[Category, str | None] = {
    Category.CANDIDATE: "candidate_basic",
    Category.SMALL_BUSINESS: "small_business_basic",
    Category.RECRUITER: None,
}


@dataclass(frozen=True)
class AIAction:
    """One kind of AI request and what it costs. Costs follow the work: a long generated document costs more than a
    one-line answer (docs/billing.md has the token estimates behind them)."""

    key: str
    label: str
    credits: int
    # The plan feature it needs. None: any plan of the category the route already serves.
    feature: str | None = None
    # Whether there's a rule-based answer to give instead when the AI isn't available to this scope. Speech to text
    # has none, so it's refused instead.
    has_fallback: bool = True
    # Who pays. "account": the credits of the account that asked, within its plan. "platform": Hirvello, out of its
    # own budget, with no plan checked and nobody's credits spent. Applying for a job is always "platform": a
    # candidate never pays to apply, and what an application costs Hirvello never depends on anyone's plan. Here
    # `credits` only sizes the work for Hirvello's own accounts; it is never taken from an allowance.
    payer: str = "account"


AI_ACTIONS: dict[str, AIAction] = {
    action.key: action
    for action in (
        AIAction("candidate.assistant", "Questions to the candidate assistant", 1, "candidate.copilot_basic"),
        AIAction("candidate.prep", "Interview preparation", 3, "candidate.interview_prep"),
        AIAction("candidate.mock_feedback", "Mock interview feedback", 2, "candidate.mock_interviews"),
        AIAction("copilot.gaps", "Résumé analysis", 2, "candidate.resume_analysis"),
        AIAction("copilot.drafts", "Application drafts", 2, "candidate.application_assistance"),
        AIAction("copilot.interview", "Interview questions", 3, "candidate.interview_prep"),
        AIAction("copilot.practice", "Practice answer coaching", 2, "candidate.mock_interviews"),
        AIAction("copilot.projects", "Career project plans", 3, "candidate.career_guidance"),
        AIAction("gigs.draft", "Gig drafts", 1),
        AIAction("recruiter.ask", "Questions about an application", 1),
        AIAction("recruiter.draft", "Message drafts", 1),
        AIAction("assistant.understand", "Assistant requests", 1),
        AIAction("assistant.transcribe", "Voice requests", 1, has_fallback=False),
        AIAction("screening.suggestions", "Screening evidence (per application)", 1, "recruiter.ai_screening"),
        AIAction("jobs.posting_draft", "Job posting drafts", 2),
        # A recorded, spoken or typed application (docs/video-applications.md). Hirvello pays for all of it.
        AIAction(
            "application.transcription", "Application recordings to text", 2, has_fallback=False, payer="platform"
        ),
        AIAction("application.extraction", "Application details from an answer", 2, payer="platform"),
        AIAction("application.clarification", "Follow-up questions on an application", 1, payer="platform"),
        AIAction("application.speech", "Application questions read aloud", 1, has_fallback=False, payer="platform"),
    )
}


# Which classes of model each plan's own AI features may be routed to (app/services/ai/router/registry.py gives
# every model a class). Every plan gets the standard class: a higher plan buys capacity, its AI credits above, not
# a different model. To give a plan the advanced class, add it here once that works and is priced. Applicant
# evidence (the application.* actions and screening.suggestions) never reads this table: its model is chosen the
# same way whatever anyone pays, so a plan can't buy an applicant a better or a worse reading.
AI_MODEL_CLASS_NAMES = ("standard", "advanced")
AI_MODEL_CLASSES: dict[str, tuple[str, ...]] = {code: ("standard",) for code in PLANS}
# An account with no plan resolved (a recruiting workspace before its first plan, a request nobody is billed for).
AI_DEFAULT_MODEL_CLASSES: tuple[str, ...] = ("standard",)


def model_classes(plan_code: str | None) -> frozenset[str]:
    """The model classes a plan permits. The code comes from the server's own entitlement check, never a request."""
    return frozenset(AI_MODEL_CLASSES.get(plan_code or "", AI_DEFAULT_MODEL_CLASSES))


def action_for(feature: str) -> AIAction:
    """The AI action a feature name from the AI layer belongs to ("copilot.draft.cover_letter" is copilot.drafts).

    A name the catalog doesn't know still costs a credit (no AI is free by accident) but needs no plan feature;
    tests/test_billing_catalog.py fails when app code uses one, so a new AI feature gets its own entry and price.
    """
    if feature in AI_ACTIONS:
        return AI_ACTIONS[feature]
    if feature.startswith("copilot.draft."):
        return AI_ACTIONS["copilot.drafts"]
    return AIAction(feature, "Other AI requests", 1)


def plan(code: str) -> Plan:
    try:
        return PLANS[code]
    except KeyError:
        raise KeyError(f"Unknown plan {code!r}") from None


def plans_for(category: Category) -> list[Plan]:
    return sorted((p for p in PLANS.values() if p.category == category), key=lambda p: p.rank)


def plan_for_lookup_key(lookup_key: str | None) -> tuple[Plan, Interval] | None:
    """The plan and interval a Stripe price's lookup_key names, or None for a price Hirvello didn't create."""
    for candidate in PLANS.values():
        for interval in Interval:
            if not candidate.free and candidate.lookup_key(interval) == lookup_key:
                return candidate, interval
    return None


def export() -> dict[str, Any]:
    """The catalog as the website and the API's GET /billing/catalog show it."""
    return {
        "version": CATALOG_VERSION,
        "currency": CURRENCY,
        "annual_months": ANNUAL_MONTHS,
        "categories": [category.value for category in Category],
        "features": {
            key: {"label": f.label, "availability": f.availability.value, "detail": f.detail}
            for key, f in FEATURES.items()
        },
        "plans": [
            {
                "code": p.code,
                "category": p.category.value,
                "tier": p.tier.value,
                "name": p.name,
                "monthly_cents": p.monthly_cents,
                "annual_cents": p.annual_cents,
                "limits": {
                    "ai_credits": p.limits.ai_credits,
                    "active_jobs": p.limits.active_jobs,
                    "seats": p.limits.seats,
                },
                "features": list(p.features),
            }
            for category in Category
            for p in plans_for(category)
        ],
        # What an account's credits buy. What Hirvello pays for itself (an application) has no price to show.
        "ai_actions": [
            {"key": a.key, "label": a.label, "credits": a.credits, "feature": a.feature}
            for a in AI_ACTIONS.values()
            if a.payer == "account"
        ],
    }


def export_json() -> str:
    return json.dumps(export(), indent=2, ensure_ascii=False) + "\n"


def _check() -> None:
    """The catalog's own rules, checked on import so a bad edit fails every test at once."""
    for p in PLANS.values():
        assert p.code.startswith(f"{p.category.value}_"), p.code
        assert p.code == f"{p.category.value}_{p.tier.value}", p.code
        assert p.monthly_cents >= 0, p.code
        for key in p.features:
            assert key in FEATURES, f"{p.code} lists unknown feature {key}"
    for category in Category:
        tiers = plans_for(category)
        assert [t.tier for t in tiers] == [Tier.BASIC, Tier.PLUS, Tier.PRO], category
        for lower, higher in pairwise(tiers):
            assert set(lower.features) <= set(higher.features), f"{higher.code} must include {lower.code}'s features"
            assert higher.monthly_cents > lower.monthly_cents, higher.code
            assert higher.limits.ai_credits >= lower.limits.ai_credits, higher.code
    for action in AI_ACTIONS.values():
        assert action.credits > 0, action.key
        assert action.feature is None or action.feature in FEATURES, action.key
        assert action.payer in ("account", "platform"), action.key
        # What Hirvello pays for is never behind a plan: nobody upgrades to apply for a job.
        assert action.payer == "account" or action.feature is None, action.key
    assert set(AI_MODEL_CLASSES) == set(PLANS), "every plan names its model classes"
    for category in Category:
        for lower, higher in pairwise(plans_for(category)):
            assert set(AI_MODEL_CLASSES[lower.code]) <= set(AI_MODEL_CLASSES[higher.code]), higher.code
    for code, classes in AI_MODEL_CLASSES.items():
        assert classes and set(classes) <= set(AI_MODEL_CLASS_NAMES), code


_check()
