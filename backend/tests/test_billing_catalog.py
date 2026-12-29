"""The plan catalog (app/billing/catalog.py): the nine plans, their prices and limits as the owner set them, what is
still planned, AI action prices, and the frontend's copy of it."""

import json
import re
from pathlib import Path

import pytest

from app.billing.catalog import (
    AI_ACTIONS,
    ANNUAL_MONTHS,
    FEATURES,
    PLANS,
    RECRUITER_UNSUBSCRIBED,
    Availability,
    Category,
    Interval,
    Tier,
    action_for,
    export,
    export_json,
    plan_for_lookup_key,
    plans_for,
)

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "backend" / "app"

# (monthly cents, AI credits, active jobs, seats); None where the plan has no such limit
EXPECTED = {
    "candidate_basic": (0, 5, None, None),
    "candidate_plus": (999, 100, None, None),
    "candidate_pro": (1999, 300, None, None),
    "small_business_basic": (0, 20, 1, 1),
    "small_business_plus": (2900, 300, 5, 3),
    "small_business_pro": (7900, 1000, 20, 10),
    "recruiter_basic": (4900, 500, 5, 2),
    "recruiter_plus": (14900, 2500, 25, 5),
    "recruiter_pro": (29900, 10000, 100, 15),
}


@pytest.mark.parametrize("code", sorted(EXPECTED))
def test_every_plan_has_the_owners_price_and_limits(code: str) -> None:
    plan = PLANS[code]
    monthly, credits, jobs, seats = EXPECTED[code]
    assert plan.monthly_cents == monthly
    assert plan.annual_cents == monthly * 10  # a year is ten months' payments
    assert (plan.limits.ai_credits, plan.limits.active_jobs, plan.limits.seats) == (credits, jobs, seats)
    assert plan.price_cents(Interval.MONTH) == monthly and plan.price_cents(Interval.YEAR) == monthly * 10


def test_three_categories_of_three_tiers_and_who_pays() -> None:
    assert set(PLANS) == set(EXPECTED)
    for category in Category:
        assert [p.tier for p in plans_for(category)] == [Tier.BASIC, Tier.PLUS, Tier.PRO]
    assert ANNUAL_MONTHS == 10
    assert round(1 - ANNUAL_MONTHS / 12, 3) == 0.167  # the annual saving the pricing page shows
    # Candidates and small businesses start free; every recruiting plan is paid (and bought after approval).
    assert PLANS["candidate_basic"].free and PLANS["small_business_basic"].free
    assert not any(p.free for p in plans_for(Category.RECRUITER))
    assert RECRUITER_UNSUBSCRIBED.ai_credits == 0 and RECRUITER_UNSUBSCRIBED.active_jobs == 0


def test_higher_tiers_include_everything_below_them() -> None:
    for category in Category:
        basic, plus, pro = plans_for(category)
        assert set(basic.features) <= set(plus.features) <= set(pro.features)
        for lower, higher in ((basic, plus), (plus, pro)):
            assert higher.limits.ai_credits > lower.limits.ai_credits
            for name in ("active_jobs", "seats"):
                low, high = getattr(lower.limits, name), getattr(higher.limits, name)
                assert (low is None and high is None) or high > low


def test_every_feature_a_plan_names_exists_and_belongs_to_its_category() -> None:
    prefixes = {
        Category.CANDIDATE: "candidate.",
        Category.SMALL_BUSINESS: "business.",
        Category.RECRUITER: "recruiter.",
    }
    for plan in PLANS.values():
        for feature in plan.features:
            assert feature in FEATURES, f"{plan.code} names unknown feature {feature}"
            assert feature.startswith((prefixes[plan.category], "support.")), (plan.code, feature)


def test_candidates_always_discover_and_apply_for_free() -> None:
    basic = PLANS["candidate_basic"]
    for feature in ("candidate.profile", "candidate.job_discovery", "candidate.applications", "candidate.tracking"):
        assert feature in basic.features and FEATURES[feature].availability == Availability.AVAILABLE


def test_applying_costs_a_candidate_nothing_whatever_their_plan() -> None:
    """The AI behind an application (its recording to text, its details, a follow-up question) is Hirvello's to pay
    for: no plan feature gates it, and it has no credit price on the pricing page."""
    applying = [action for key, action in AI_ACTIONS.items() if key.startswith("application.")]
    assert {a.key for a in applying} >= {"application.transcription", "application.extraction"}
    for action in applying:
        assert action.payer == "platform" and action.feature is None, action.key
    listed = {entry["key"] for entry in export()["ai_actions"]}
    assert not any(key.startswith("application.") for key in listed)
    assert all(AI_ACTIONS[key].payer == "account" for key in listed)


def test_no_plan_buys_preferential_treatment_in_hiring() -> None:
    """Paying candidates get tools for themselves, never a better place in a recruiter's view."""
    unfair = re.compile(r"rank|boost|priorit|featured|visibility|highlight|top of|promot", re.IGNORECASE)
    for plan in plans_for(Category.CANDIDATE):
        for key in plan.features:
            feature = FEATURES[key]
            assert not unfair.search(f"{key} {feature.label} {feature.detail}"), key


def test_unbuilt_features_are_marked_planned_not_sold_as_available() -> None:
    """Features that don't exist in the product yet (audited 2026-12-20) are shown as planned."""
    planned = {key for key, f in FEATURES.items() if f.availability == Availability.PLANNED}
    assert {
        "candidate.resume_tailoring",
        "candidate.match_insights",
        "candidate.copilot_advanced",
        "business.applicant_summaries",
        "business.locations",
        "recruiter.custom_workflows",
        "recruiter.reporting_advanced",
        "recruiter.permissions_advanced",
        "support.priority",
    } <= planned
    # The product never scores or ranks candidates: the recruiter feature is screening evidence, decided by people.
    assert "evaluat" not in FEATURES["recruiter.ai_screening"].label.lower()


def test_lookup_keys_are_unique_and_map_back_to_their_plan() -> None:
    keys = [p.lookup_key(i) for p in PLANS.values() for i in Interval]
    assert len(keys) == len(set(keys))
    for plan in PLANS.values():
        for interval in Interval:
            # A free plan has no Stripe price: a subscription to one would grant nothing.
            assert plan_for_lookup_key(plan.lookup_key(interval)) == (None if plan.free else (plan, interval))
    assert plan_for_lookup_key("hirvello_candidate_plus_weekly") is None
    assert plan_for_lookup_key(None) is None


def test_every_ai_action_costs_credits_and_names_a_real_feature() -> None:
    for action in AI_ACTIONS.values():
        assert action.credits >= 1
        assert action.feature is None or action.feature in FEATURES
    assert action_for("copilot.draft.cover_letter") is AI_ACTIONS["copilot.drafts"]
    assert action_for("something.new").credits == 1  # an unlisted action still costs a credit


def _ai_names_in_app() -> set[str]:
    names: set[str] = set()
    for path in APP.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        if "metering." not in text and "structured.generate" not in text:
            continue
        names |= set(re.findall(r'\baction="([a-z_]+\.[a-z_.]+)"', text))
        names |= set(re.findall(r'\bfeature="([a-z_]+\.[a-z_.]+)"', text))
    return names


def test_every_ai_feature_in_the_app_has_a_price_in_the_catalog() -> None:
    names = _ai_names_in_app()
    assert {"candidate.prep", "copilot.gaps", "screening.suggestions", "assistant.transcribe"} <= names
    unlisted = sorted(n for n in names if n not in AI_ACTIONS and not n.startswith("copilot.draft"))
    assert unlisted == [], f"add these to AI_ACTIONS in app/billing/catalog.py: {unlisted}"


def test_the_frontend_shows_the_catalog_checkout_charges() -> None:
    """frontend/lib/billing/catalog.json is the pricing page's copy: regenerate it with
    `python -m app.db.billing catalog --out ../frontend/lib/billing/catalog.json` when the catalog changes."""
    snapshot = ROOT / "frontend" / "lib" / "billing" / "catalog.json"
    assert json.loads(snapshot.read_text(encoding="utf-8")) == json.loads(export_json())
    assert export()["currency"] == "usd"
