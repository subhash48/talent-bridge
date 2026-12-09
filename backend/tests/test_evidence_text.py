"""Recognising skills by name and alias, their families, and a job description's sections."""

import pytest

from app.services.evidence import job_text, skills


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Built services in Python with FastAPI on Postgres", ["Python", "FastAPI", "PostgreSQL"]),
        ("Deployed to k8s (EKS) with Terraform", ["Kubernetes", "Terraform"]),
        ("C++ and C# experience; some .NET", ["C++", "C#", ".NET"]),
        ("Wrote dashboards in R and Tableau", ["R", "Tableau"]),
        ("Worked in R&D on PostgreSQL tuning", ["PostgreSQL"]),  # R&D isn't R, and SQL inside PostgreSQL isn't SQL
        ("Go microservices; happy to go to conferences", ["Go"]),
        ("We go through a review", []),
        ("Node.js and Next.js front ends with React", ["Node.js", "Next.js", "React"]),
    ],
)
def test_skills_are_found_by_name_and_alias_without_false_matches(text: str, expected: list[str]) -> None:
    assert sorted(found.skill.name for found in skills.find(text)) == sorted(expected)


def test_each_match_has_its_position_for_quoting() -> None:
    text = "Experienced with postgres and k8s."
    found = {item.skill.name: text[item.start : item.end] for item in skills.find(text)}
    assert found == {"PostgreSQL": "postgres", "Kubernetes": "k8s"}


def test_families_suggest_related_skills_but_never_the_same_one() -> None:
    assert {skill.name for skill in skills.family_of("FastAPI")} == {"Django", "Flask"}
    assert "Kubernetes" not in {skill.name for skill in skills.family_of("k8s")}
    assert skills.family_of("Teaching") == []
    assert skills.lookup("postgres") is skills.lookup("PostgreSQL")


def test_a_free_text_description_is_split_into_its_sections() -> None:
    description = """We build data tools.

What you'll do:
- Design APIs
- Run experiments

Requirements
- 3+ years of Python
- Experience with PostgreSQL or MySQL
Nice to have:
- Kubernetes

Benefits
- Free lunch
"""
    parts = job_text.sections(description)
    assert parts.about == ["We build data tools."]
    assert parts.responsibilities == ["Design APIs", "Run experiments"]
    assert parts.requirements == ["3+ years of Python", "Experience with PostgreSQL or MySQL"]
    assert parts.preferred == ["Kubernetes"]
    assert parts.skills == ["Python", "PostgreSQL", "MySQL", "Kubernetes"]
    assert "Free lunch" not in parts.about + parts.requirements


def test_an_inline_requirements_line_is_split_on_commas() -> None:
    parts = job_text.sections("Join us.\n\nRequirements: Figma, design systems; user research.")
    assert parts.requirements == ["Figma", "design systems", "user research"]


def test_a_paragraph_after_a_bulleted_list_is_not_one_of_its_items() -> None:
    parts = job_text.sections("Requirements:\n- SQL\n- Python\n\nWe sponsor learning budgets.")
    assert parts.requirements == ["SQL", "Python"]
    assert parts.about == ["We sponsor learning budgets."]
