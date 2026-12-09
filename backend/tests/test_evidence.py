"""The evidence engine against a realistic résumé, rule by rule (services/evidence)."""

from datetime import date

import pytest

from app.services.evidence import conflicts, criteria, matcher, resume, timeline, verify
from app.services.evidence.criteria import Criterion

TODAY = date(2026, 12, 8)

RESUME = """Priya Shah
priya@example.com | +1 415 555 0100 | 12 Elm Street, Springfield

Summary
Backend engineer with 9 years of experience building APIs.

Experience
Senior Backend Engineer, Acme Corp
Jan 2022 - Present
- Led the migration of billing services to FastAPI and PostgreSQL
- Maintained Kubernetes deployments in production with 99.9% uptime

Backend Engineer, Beta Inc
Mar 2019 - Jun 2022
- Built REST APIs in Python with Flask
- Wrote data pipelines with Airflow

Software Engineering Intern, Gamma Labs
Jun 2018 - Aug 2018
- Prototyped dashboards in React

Projects
Open-source contributor, httpx
2023 - Present
- Contributed retry logic in Python

Education
B.S. Computer Science, State University, 2018

Certifications
AWS Certified Solutions Architect (in progress)

Skills
Python, Go, Docker, Terraform, GraphQL
"""


@pytest.fixture
def parsed() -> resume.ParsedResume:
    return resume.parse(RESUME, TODAY)


def _criterion(label: str, importance: str = "required", **changes: object) -> Criterion:
    base = criteria.from_requirement(label, importance)  # type: ignore[arg-type]
    return Criterion(**{**base.__dict__, **changes})


def test_the_resume_is_split_into_sections_and_dated_entries(parsed: resume.ParsedResume) -> None:
    headings = [(entry.heading, entry.kind, entry.dates.label() if entry.dates else None) for entry in parsed.entries]
    assert headings[:3] == [
        ("Senior Backend Engineer, Acme Corp", "job", "Jan 2022 – present"),
        ("Backend Engineer, Beta Inc", "job", "Mar 2019 – Jun 2022"),
        ("Software Engineering Intern, Gamma Labs", "internship", "Jun 2018 – Aug 2018"),
    ]
    assert ("Open-source contributor, httpx", "open_source") in [
        (entry.heading, entry.kind) for entry in parsed.entries
    ]
    for line in parsed.lines:  # every line's position is exact, so any finding can be quoted
        assert RESUME[line.start : line.end] == line.text


def test_rule_1_every_piece_of_evidence_is_an_exact_passage(parsed: resume.ParsedResume) -> None:
    for label in ("Experience with FastAPI", "PostgreSQL", "Kubernetes", "Python"):
        result = matcher.assess(parsed, _criterion(label))
        assert result.evidence
        for item in result.evidence:
            assert RESUME[item.start : item.end] == item.quote


def test_rule_2_equivalent_skills_are_suggested_never_treated_as_the_same(parsed: resume.ParsedResume) -> None:
    django = matcher.assess(parsed, _criterion("Django"))
    assert django.status == "related"
    assert {item.term for item in django.evidence} >= {"FastAPI", "Flask"} and all(
        item.match == "related" for item in django.evidence
    )
    assert "A person decides" in django.explanation
    off = matcher.assess(parsed, _criterion("Django"), settings=matcher.Settings(equivalents=False))
    assert off.status == "not_evidenced"


def test_rule_3_project_and_internship_experience_counts_with_its_context(parsed: resume.ParsedResume) -> None:
    react = matcher.assess(parsed, _criterion("React"))
    assert react.status == "evidenced" and react.strongest == "internship"
    python = matcher.assess(parsed, _criterion("Python"))
    assert {"professional", "open_source", "listed"} <= {item.context for item in python.evidence}
    without = matcher.assess(parsed, _criterion("React"), settings=matcher.Settings(projects=False))
    assert without.status == "not_evidenced"


def test_rule_4_a_missing_keyword_is_not_evidenced_never_a_rejection(parsed: resume.ParsedResume) -> None:
    result = matcher.assess(parsed, _criterion("Experience with Snowflake"))
    assert result.status == "not_evidenced" and result.evidence == []
    assert "reject" not in result.explanation.lower() and "worth asking" in result.explanation


def test_rule_5_listing_using_maintaining_and_leading_are_told_apart(parsed: resume.ParsedResume) -> None:
    assert matcher.assess(parsed, _criterion("Terraform")).status == "partially_evidenced"  # only listed
    assert matcher.assess(parsed, _criterion("Terraform")).explanation == "Listed as a skill, but not described in use."
    assert matcher.assess(parsed, _criterion("Kubernetes")).strongest == "production"
    assert matcher.assess(parsed, _criterion("FastAPI")).strongest == "leadership"
    assert matcher.assess(parsed, _criterion("Airflow")).strongest == "professional"
    strict = matcher.Settings(listed_counts=False)
    assert matcher.assess(parsed, _criterion("Terraform"), settings=strict).status == "not_evidenced"


def test_rule_6_overlapping_periods_are_counted_once(parsed: resume.ParsedResume) -> None:
    built = timeline.build(parsed)
    # Jun 2018–Aug 2018, Mar 2019–Jun 2022 and Jan 2022–Dec 2026 overlap Jan–Jun 2022: counted once.
    assert built.months == 3 + (3 * 12 + 4) + (4 * 12 + 12) - 6
    assert [(o.first, o.second, o.months) for o in built.overlaps] == [
        ("Senior Backend Engineer, Acme Corp", "Backend Engineer, Beta Inc", 6)
    ]
    # Python is dated only at Beta (Mar 2019 – Jun 2022); the open-source project isn't counted as years.
    python = matcher.assess(parsed, _criterion("5+ years of Python"))
    assert python.status == "partially_evidenced" and python.years_shown == pytest.approx(3.3, abs=0.05)
    assert "the job asks for 5+" in python.explanation
    # Kubernetes at Acme (Jan 2022 – present, about 5 years) meets a 3-year minimum.
    kubernetes = matcher.assess(parsed, _criterion("3+ years of Kubernetes"))
    assert kubernetes.status == "evidenced" and kubernetes.years_shown == pytest.approx(5.0, abs=0.05)


def test_rule_6_year_only_dates_are_uncertain() -> None:
    parsed = resume.parse("Experience\nAnalyst, Delta\n2019 - 2021\n- Reported in Excel\n", TODAY)
    built = timeline.build(parsed)
    assert built.uncertain and built.years_label == "about 3 years"


def test_rule_7_a_career_gap_changes_nothing(parsed: resume.ParsedResume) -> None:
    gap = RESUME.replace("Mar 2019 - Jun 2022", "Mar 2014 - Jun 2016")
    with_gap = resume.parse(gap, TODAY)
    for label in ("Flask", "Airflow", "Kubernetes"):
        assert matcher.assess(with_gap, _criterion(label)).status == matcher.assess(parsed, _criterion(label)).status
    assert not hasattr(timeline.build(with_gap), "gaps")


def test_rule_8_education_alternatives_only_when_the_employer_allows_them() -> None:
    no_degree = resume.parse(
        "Experience\nData Engineer, Acme\nJan 2018 - Jan 2024\n- Built pipelines in Python\n\nEducation\nData engineering bootcamp, 2017\n",
        TODAY,
    )
    strict = criteria.from_requirement("Bachelor's degree in Computer Science")
    flexible = criteria.from_requirement("Bachelor's degree in Computer Science or equivalent experience")
    assert flexible.alternatives and not strict.alternatives
    assert matcher.assess(no_degree, strict).status == "not_evidenced"
    result = matcher.assess(no_degree, flexible, total_work_years=6.0)
    assert result.status == "related" and "a person decides" in result.explanation
    licence = criteria.from_requirement("Licensed registered nurse or equivalent experience")
    assert licence.legal and not licence.alternatives
    assert matcher.assess(no_degree, licence).status == "not_evidenced"


def test_rule_8_a_degree_shown_is_evidenced(parsed: resume.ParsedResume) -> None:
    result = matcher.assess(parsed, criteria.from_requirement("Bachelor's degree or equivalent"))
    assert result.status == "evidenced" and "B.S. Computer Science" in result.evidence[0].quote


def test_rule_10_inconsistencies_are_questions_never_accusations(parsed: resume.ParsedResume) -> None:
    messy = RESUME.replace("Jun 2018 - Aug 2018", "Aug 2018 - Jun 2018")
    found = conflicts.find(resume.parse(messy, TODAY), timeline.build(resume.parse(messy, TODAY)))
    kinds = {item.kind for item in found}
    assert {"dates_inverted", "certification_status"} <= kinds
    for item in found:
        assert item.question.endswith("?")
        for word in ("lie", "false", "dishonest", "fake", "fraud"):
            assert word not in (item.message + item.question).lower()
    # The summary's 9 years vs about 8 dated years is within two years: not raised.
    assert "summary_years_differ" not in kinds


def test_rule_13_ai_claims_are_kept_only_when_the_source_says_so(parsed: resume.ParsedResume) -> None:
    fastapi, snowflake = _criterion("FastAPI"), _criterion("Snowflake")
    by_id = {fastapi.id: fastapi, snowflake.id: snowflake}
    claims = [
        verify.Claim(fastapi.id, "Led the migration of billing services to FastAPI and  PostgreSQL"),  # spacing differs
        verify.Claim(snowflake.id, "Built a Snowflake warehouse for finance"),  # invented
        verify.Claim(snowflake.id, "Wrote data pipelines with Airflow"),  # real, but not about Snowflake
        verify.Claim("unknown", "Built REST APIs in Python with Flask"),
    ]
    kept, dropped = verify.verify(claims, by_id, {"resume": RESUME})
    assert [item.claim.criterion_id for item in kept] == [fastapi.id]
    assert [item.reason for item in dropped] == [
        "the passage isn't in the candidate's material",
        "the passage doesn't mention the criterion",
        "not one of the job's criteria",
    ]


def test_criteria_are_read_from_requirements_without_invention() -> None:
    item = criteria.from_requirement("5+ years of experience with Python and PostgreSQL")
    assert (item.terms, item.min_years, item.category) == (("Python", "PostgreSQL"), 5, "skill")
    other = criteria.from_requirement("Strong experience with distributed systems")
    assert other.terms == ("distributed systems",) and other.min_years is None


@pytest.mark.parametrize(
    "text",
    ["Young and energetic team player", "Native English speaker", "Male candidates preferred", "Under 35 years old",
     "Must be a good culture fit", "Married applicants", "No disabilities"],
)  # fmt: skip
def test_protected_or_irrelevant_traits_are_never_criteria(text: str) -> None:
    assert criteria.policy_problem(text) is not None
    draft = criteria.from_job([text, "Python"], [])
    assert [item.label for item in draft.criteria] == ["Python"] and draft.refused[0][0] == text


@pytest.mark.parametrize(
    "text",
    ["Debugging race conditions in Go", "Health informatics background", "Single-page applications in React",
     "Tuning model weights in PyTorch", "Mental health counselling licence"],
)  # fmt: skip
def test_job_skills_that_sound_like_traits_are_allowed(text: str) -> None:
    assert criteria.policy_problem(text) is None
