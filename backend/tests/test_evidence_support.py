"""How well a criterion is supported, and by exactly what (services/evidence/support.py), with no AI and no
database: naming a thing is not showing it, a caching example is not Redis, a link is not a verification, and
nothing found is unknown.
"""

import uuid
from typing import Any

import pytest

from app.services.evidence import support
from app.services.evidence.criteria import Criterion
from app.services.evidence.matcher import Assessment
from app.services.intake import extraction, statements, text
from app.services.intake.extraction import Extracted, ExtractedStatement

CACHE = "I added a write-through cache in front of the ledger service so repeat reads stopped hitting the database."
ANSWER = f"I worked at Northwind Pay as a backend engineer. {CACHE} I also know Terraform."


def criterion(label: str, *terms: str) -> Criterion:
    return Criterion.from_dict({"id": label.lower(), "label": label, "terms": list(terms) or [label]})


def resume_line(quote: str, *, context: str = "professional", match: str = "exact", **more: Any) -> dict[str, Any]:
    """One piece of résumé evidence, as a screening run records it."""
    return {
        "quote": quote, "start": 0, "end": len(quote), "source": "resume", "section": "experience",
        "context": context, "term": "Redis", "match": match, "entry": "Backend Engineer, Northwind Pay",
        "dates": "2021 – 2024", **more,
    }  # fmt: skip


def submission(answer: str = ANSWER, *examples: dict[str, Any], skills: tuple[str, ...] = ()) -> dict[str, Any]:
    """What a submission's snapshot holds of the answer and the examples the candidate confirmed."""
    return {
        "source": {"kind": "typed_answer", "text": answer, "segments": []},
        "statements": list(examples),
        "skills": list(skills),
        "clarifications": [],
    }


def example(answer: str = ANSWER, **fields: Any) -> dict[str, Any]:
    kept = extraction.check(answer, Extracted(statements=[ExtractedStatement(**fields)]))
    assert len(kept.statements) == 1
    return kept.statements[0]


def levels(found: list[support.Found]) -> list[str]:
    return [item.level for item in found]


# --- naming is not showing ------------------------------------------------------------------------------------


def test_a_resume_that_names_redis_again_and_again_has_still_only_named_it() -> None:
    redis = criterion("Redis")
    named = [
        resume_line("Redis, Kafka, PostgreSQL, Python", context="listed", section="skills"),
        resume_line("Backend engineer with Redis, Redis Cluster and Redis Streams experience", context="summary"),
        resume_line("Redis, Redis, Redis"),
        resume_line("Expert in Redis"),
        resume_line("Highly experienced with Redis in high-traffic production environments", context="production"),
        resume_line("Coursework: Redis and distributed caches for a databases module", context="academic"),
    ]
    found = support.find(redis, named, snapshot=None)
    assert len(found) == support.MAX_ROWS and set(levels(found)) == {support.MENTIONED_ONLY}
    assert support.level_of(found) == support.MENTIONED_ONLY
    assert all(item.source_type == "resume" and item.excerpt == item.statement for item in found)
    repeated = next(item for item in found if item.excerpt == "Redis, Redis, Redis")
    assert repeated.document_location == "Experience · Backend Engineer, Northwind Pay · 2021 – 2024"

    # One line that says what was done with it is an example, and is put first.
    did = resume_line("Built a Redis-backed rate limiter for the public API, cutting abuse traffic")
    found = support.find(redis, [*named, did], snapshot=None)
    assert found[0].level == support.DESCRIBED and found[0].excerpt == did["quote"]
    assert support.level_of(found) == support.DESCRIBED


@pytest.mark.parametrize(
    ("passage", "is_example"),
    [
        ("I added a write-through cache in front of the ledger service.", True),
        ("We moved the nightly reconciliation job onto a queue so it could be retried.", True),
        ("I am an expert in Redis, Python, Terraform and everything else you need.", False),
        ("I have nine years of experience with PostgreSQL in production systems.", False),
        ("Redis, Kafka, PostgreSQL, Python, Terraform, Kubernetes, Docker and Linux", False),
        ("Redis and caching", False),
        ("I know Redis very well indeed, better than most people I have met.", False),
    ],
)
def test_a_passage_is_an_example_only_if_it_says_something_that_was_done(passage: str, is_example: bool) -> None:
    assert support.reads_as_example(passage) is is_example


def test_what_is_said_in_the_application_is_cited_where_it_is_said() -> None:
    snapshot = submission()
    (found,) = support.find(criterion("Terraform"), [], snapshot=snapshot)
    assert found.level == support.MENTIONED_ONLY and found.excerpt == "I also know Terraform."
    assert ANSWER[found.span_start : found.span_end] == found.excerpt and found.source_type == "typed_answer"
    # A skill the candidate only listed is theirs to have listed, and is a mention.
    (listed,) = support.find(criterion("Kafka"), [], snapshot=submission(skills=("Kafka",)))
    assert (listed.level, listed.source_type, listed.excerpt) == (support.MENTIONED_ONLY, "candidate_entry", "Kafka")
    assert listed.document_location == "Listed by the candidate as a skill"
    assert support.find(criterion("Python"), [], snapshot=snapshot) == []


# --- a caching example is not Redis ---------------------------------------------------------------------------


def test_a_caching_example_supports_caching_and_cannot_establish_redis() -> None:
    snapshot = submission(
        ANSWER, example(quote=CACHE, action="Added a write-through cache in front of the ledger service")
    )
    (caching,) = support.find(criterion("Caching"), [], snapshot=snapshot)
    assert caching.level == support.DESCRIBED and caching.excerpt == CACHE
    assert ANSWER[caching.span_start : caching.span_end] == caching.excerpt
    assert caching.individual_action == "Added a write-through cache in front of the ledger service"
    assert caching.mapped_by == "rules" and caching.match == "exact"

    redis = criterion("Redis")
    assert support.find(redis, [], snapshot=snapshot) == []
    # A model pointing at the caching passage for "Redis" changes nothing: the passage doesn't name it.
    pointed = {"section": "suggested", "quote": CACHE, "match": "exact", "source": "application_answer"}
    assert support.find(redis, [pointed], snapshot=snapshot) == []
    # A related technology in the résumé is shown to the reviewer as related, and is not support either.
    related = resume_line("Ran Memcached for session storage", match="related", related_to="Redis")
    assert support.find(redis, [related], snapshot=snapshot) == []
    # For the criterion the passage is about, the model's pointer is kept, and marked as a model's.
    (suggested,) = support.find(criterion("Caching", "caching strategy"), [pointed], snapshot=submission(ANSWER))[:1]
    assert suggested.excerpt == CACHE and suggested.level == support.DESCRIBED


def test_a_passage_a_model_points_to_counts_only_if_the_material_has_it_word_for_word() -> None:
    snapshot = submission(ANSWER)
    reliability = criterion("Reliability engineering", "reliability engineering")
    real = {"section": "suggested", "quote": CACHE, "match": "exact"}
    (found,) = support.find(reliability, [real], snapshot=snapshot)
    assert (found.mapped_by, found.match, found.source_type) == ("ai", "suggested", "typed_answer")
    assert found.excerpt == CACHE and ANSWER[found.span_start : found.span_end] == found.excerpt
    invented = {
        "section": "suggested",
        "quote": "I designed the reliability programme for the whole company",
        "match": "exact",
    }
    assert support.find(reliability, [invented], snapshot=snapshot) == []
    assert support.find(reliability, [invented], snapshot=None, resume_text="Kept the ledger service reliable.") == []


# --- who did it, and what is still unknown ---------------------------------------------------------------------


def test_a_team_result_is_shown_as_the_teams_with_what_is_missing_left_unknown() -> None:
    answer = "Our team reduced payment latency by 40%."
    statement = example(answer, quote=answer, outcome="Reduced payment latency by 40%")
    (found,) = support.find(criterion("Latency", "payment latency"), [], snapshot=submission(answer, statement))
    assert found.level == support.DESCRIBED and found.outcome == "Reduced payment latency by 40%"
    assert found.individual_action is None and found.metric is None  # never filled in for them
    assert found.unresolved_gaps == [statements.PERSONAL_CONTRIBUTION, statements.MEASUREMENT]
    assert found.excerpt == answer and statements.ownership(statement) == "team"


def test_a_reply_to_a_follow_up_question_is_cited_as_their_reply() -> None:
    answer = "Our team reduced payment latency by 40%."
    reply = "I added Redis caching and median latency went from 500 ms to 300 ms"
    statement = example(answer, quote=answer, outcome="Reduced payment latency by 40%")
    statement["fields"]["action"] = statements.field(
        "I added Redis caching", "clarification", {"clarification_id": "q1", "start": 0, "end": 21}
    )
    statement["fields"]["metric"] = statements.field(
        "median latency went from 500 ms to 300 ms", "clarification", {"clarification_id": "q1", "start": 26, "end": 67}
    )
    snapshot = submission(answer, statement)
    snapshot["clarifications"] = [{"id": "q1", "question": "Which part did you personally build?", "answer": reply}]
    (found,) = support.find(criterion("Redis"), [], snapshot=snapshot)
    assert found.source_type == "clarification" and found.excerpt == "I added Redis caching"
    assert reply[found.span_start : found.span_end] == found.excerpt
    assert found.document_location == 'Their reply to "Which part did you personally build?"'
    assert (found.individual_action, found.outcome) == ("I added Redis caching", "Reduced payment latency by 40%")
    assert found.metric == "median latency went from 500 ms to 300 ms" and found.unresolved_gaps == []
    assert found.level == support.DESCRIBED  # self-reported: described, and nothing more


def test_what_the_candidate_typed_in_is_told_apart_from_what_was_read() -> None:
    statement = example(quote=CACHE, action="Added a write-through cache in front of the ledger service")
    statements.set_field(
        statement, "context", "The ledger was the slowest dependency of checkout, backed by Redis", by_candidate=True
    )
    (found,) = support.find(criterion("Redis"), [], snapshot=submission(ANSWER, statement))
    assert found.source_type == "candidate_entry" and found.candidate_corrected is False  # added, not corrected
    assert found.excerpt == "The ledger was the slowest dependency of checkout, backed by Redis"
    assert found.document_location == "Entered by the candidate while reviewing: the situation"
    assert found.span_start is None  # it isn't in the answer, and isn't cited as if it were

    # Changing what was read is a correction, and the row says so.
    corrected = example(quote=CACHE, action="Added a write-through cache in front of the ledger service")
    statements.set_field(corrected, "action", "Designed and added a Redis write-through cache", by_candidate=True)
    (found,) = support.find(criterion("Redis"), [], snapshot=submission(ANSWER, corrected))
    assert found.source_type == "candidate_entry" and found.candidate_corrected is True
    assert found.excerpt == "Designed and added a Redis write-through cache"
    assert found.document_location == "Entered by the candidate while reviewing: what they did themselves"


def test_a_tool_only_listed_for_an_example_is_named_not_shown() -> None:
    # The example is a good one, and the candidate put Redis in its list of tools. Nothing in it describes using
    # Redis, so every skill a job asks for can't be typed into one list and come out as shown.
    action = "Added a write-through cache in front of the ledger service"
    statement = example(quote=CACHE, action=action)
    statements.set_tools(statement, ["Python", "Redis"], by_candidate=True)
    (found,) = support.find(criterion("Redis"), [], snapshot=submission(ANSWER, statement))
    assert (found.level, found.source_type, found.excerpt) == (
        support.MENTIONED_ONLY, "candidate_entry", "Python, Redis"
    )  # fmt: skip
    assert found.document_location == "Entered by the candidate while reviewing: tools"
    assert found.individual_action is None and found.outcome is None  # the example's details aren't lent to it
    # The same example still supports what it does describe.
    (caching,) = support.find(criterion("Caching"), [], snapshot=submission(ANSWER, statement))
    assert caching.level == support.DESCRIBED and caching.individual_action == action

    # A tool read from the answer: the answer's own sentence about it decides.
    brief = f"{CACHE} We used Redis."
    (named,) = support.find(
        criterion("Redis"), [], snapshot=submission(brief, example(brief, quote=CACHE, action=action, tools=["Redis"]))
    )
    assert named.level == support.MENTIONED_ONLY and named.excerpt == "We used Redis."
    assert brief[named.span_start : named.span_end] == named.excerpt
    fuller = f"{CACHE} The cache itself ran on a three-node Redis cluster that I sized and deployed."
    (shown,) = support.find(
        criterion("Redis"),
        [],
        snapshot=submission(fuller, example(fuller, quote=CACHE, action=action, tools=["Redis"])),
    )
    assert shown.level == support.DESCRIBED and shown.excerpt.startswith("The cache itself ran on")


# --- a link is not a verification -----------------------------------------------------------------------------


def test_a_link_is_an_artifact_supplied_and_nothing_in_the_material_is_ever_verified() -> None:
    statement = example(quote=CACHE, action="Added a write-through cache in front of the ledger service")
    statements.set_field(statement, "artifact_url", "https://example.com/ledger-cache", by_candidate=True)
    (found,) = support.find(criterion("Caching"), [], snapshot=submission(ANSWER, statement))
    assert found.level == support.ARTIFACT and support.LABELS[found.level] == "Artifact supplied"
    assert support.RANK[support.ARTIFACT] < support.RANK[support.VERIFIED]

    # Whatever the material, the engine has no way to say "verified": only a reviewer's record does.
    everything = [
        *support.find(
            criterion("Caching"), [resume_line("Verified Redis expert, independently verified")], snapshot=None
        ),
        *support.find(
            criterion("Redis"), [resume_line("Verified Redis expert, independently verified")], snapshot=None
        ),
        found,
    ]
    assert support.VERIFIED not in levels(everything)
    assert support.level_of(everything) == support.ARTIFACT


# --- nothing found is unknown ---------------------------------------------------------------------------------


def test_nothing_found_is_one_row_that_says_nothing_about_the_person() -> None:
    ids = {"application_id": uuid.uuid4(), "run_id": uuid.uuid4(), "version_id": uuid.uuid4()}
    go = Assessment(criterion("Go"), "not_evidenced")
    caching = Assessment(criterion("Caching"), "not_evidenced")
    rows = support.rows(**ids, assessments=[go, caching], snapshot=submission(), resume_text="", resume_id=None)
    nothing, shown = rows
    assert (nothing.criterion_id, nothing.support_level, nothing.match, nothing.position) == (
        "go",
        "no_information",
        "none",
        0,
    )
    for name in ("statement", "excerpt", "source_type", "individual_action", "outcome", "metric", "span_start"):
        assert getattr(nothing, name) is None, name
    assert shown.support_level == support.DESCRIBED and shown.excerpt == CACHE
    assert support.level_of([]) == support.NO_INFORMATION and support.level_of(rows[:1]) == support.NO_INFORMATION


def test_a_run_made_before_evidence_rows_were_kept_is_read_by_the_same_rules() -> None:
    results = [
        {
            "criterion_id": "redis",
            "label": "Redis",
            "evidence": [resume_line("Redis, Kafka, PostgreSQL", context="listed")],
        },
        {"criterion_id": "go", "label": "Go", "evidence": []},
        {
            "criterion_id": "caching",
            "label": "Caching",
            "evidence": [
                {"section": "suggested", "quote": "Built the cache invalidation for product pages", "match": "exact"}
            ],
        },
    ]
    resume = "Northwind Pay\nBuilt the cache invalidation for product pages\nRedis, Kafka, PostgreSQL"
    derived = support.derive(results, resume, {"caching": criterion("Caching")})
    assert levels(derived["redis"]) == [support.MENTIONED_ONLY] and derived["go"] == []
    (caching,) = derived["caching"]
    assert (caching.level, caching.mapped_by, caching.source_type) == (support.DESCRIBED, "ai", "resume")
    assert resume[caching.span_start : caching.span_end] == caching.excerpt


# --- one reading, whoever looks at it --------------------------------------------------------------------------


def reading(crit: Criterion, status: str = "not_evidenced", evidence: tuple[Any, ...] = ()) -> Assessment:
    """A screening run's reading of a criterion before the application is taken into account."""
    return Assessment(crit, status, list(evidence), "As the résumé alone reads.")  # type: ignore[arg-type]


def said_in(crit: Criterion, snapshot: dict[str, Any]) -> list[support.Found]:
    return support.from_submission(crit, snapshot)


def test_a_runs_status_follows_what_the_application_supports() -> None:
    caching, terraform, redis = criterion("Caching"), criterion("Terraform"), criterion("Redis")
    snapshot = submission(ANSWER, example(quote=CACHE, action=CACHE, tools=[]))

    # An example described in the application is shown, and the run's record says where.
    shown = support.align(reading(caching), said_in(caching, snapshot))
    assert (shown.status, shown.explanation) == ("evidenced", "Described with an example in their application.")
    cited = shown.evidence[-1]
    assert (cited.quote, cited.entry, cited.context, cited.match) == (
        CACHE,
        "Their written answer",
        "application",
        "exact",
    )
    assert (cited.source, cited.section, cited.note) == (
        "candidate_submission",
        support.GUIDED_SECTION,
        support.GUIDED_NOTE,
    )
    assert ANSWER[cited.start : cited.end] == CACHE

    # Naming a thing is partly shown, exactly as a skill a résumé only lists; where the job doesn't count listing
    # alone it stays not shown, and the explanation says why.
    named = support.align(reading(terraform), said_in(terraform, snapshot))
    assert (named.status, named.explanation) == (
        "partially_evidenced",
        "Named in their application, with no example of using it.",
    )
    strict = support.align(reading(terraform), said_in(terraform, snapshot), listed_counts=False)
    assert strict.status == "not_evidenced" and "naming alone isn't counted" in strict.explanation
    assert [item.quote for item in strict.evidence] == ["I also know Terraform."]

    # Nothing in the application about it: the run's reading is left exactly as it was.
    untouched = reading(redis)
    assert support.align(untouched, said_in(redis, snapshot)) is untouched
    assert said_in(redis, None) == []


def test_years_come_only_from_dated_work_and_a_resumes_reading_is_never_lowered() -> None:
    snapshot = submission(ANSWER, example(quote=CACHE, action=CACHE, tools=[]))
    years = Criterion.from_dict({"id": "caching", "label": "3+ years of caching", "terms": ["Caching"], "min_years": 3})
    partly = support.align(reading(years), said_in(years, snapshot))
    assert partly.status == "partially_evidenced"
    assert partly.explanation == (
        "Described with an example in their application. The job asks for 3+ years, and years are counted only "
        "from dated work in a résumé."
    )
    # The résumé already showed the years: an application that only describes an example changes nothing but the
    # evidence it adds.
    dated = reading(years, "evidenced")
    kept = support.align(dated, said_in(years, snapshot))
    assert (kept.status, kept.explanation) == ("evidenced", dated.explanation) and len(kept.evidence) == 1

    # A résumé that shows Terraform in use isn't lowered because the application only names it.
    terraform = criterion("Terraform")
    used = reading(terraform, "evidenced")
    assert support.align(used, said_in(terraform, snapshot)).status == "evidenced"
    # Related experience in the résumé and the thing itself named in the application: partly shown.
    assert support.align(reading(terraform, "related"), said_in(terraform, snapshot)).status == "partially_evidenced"
    # A résumé that only lists it and an application that describes using it: shown.
    caching = criterion("Caching")
    assert support.align(reading(caching, "partially_evidenced"), said_in(caching, snapshot)).status == "evidenced"
    # A qualification marked as worth verifying stays so, whatever the application says.
    unsure = reading(caching, "needs_verification")
    assert support.align(unsure, said_in(caching, snapshot)).status == "needs_verification"


def test_self_description_is_recognised_however_it_is_phrased_and_never_swallows_real_work() -> None:
    only_claims = [
        "I am an expert in Redis, Python and Terraform.",
        "I have 9 years of experience with PostgreSQL.",
        "My strengths include caching and distributed systems.",
        "I also know Terraform.",
        "Expert in Redis",
        "5+ years of experience in payments",
        "I'm very comfortable with Kubernetes",
    ]
    more_than_a_claim = [
        "I am an engineer who rebuilt the billing system.",
        "I have five years of experience, and I led the migration to Postgres.",
        "I added a write-through cache in front of the ledger service.",
        "I know the cache was stale because I traced every read.",
        "We reduced latency by 40%.",
    ]
    assert [words for words in only_claims if not text.self_description(words)] == []
    assert [words for words in more_than_a_claim if text.self_description(words)] == []
