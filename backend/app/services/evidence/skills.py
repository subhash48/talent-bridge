"""Job-related skills Hirvello recognises by name, with the other ways people write them, and the families of
skills that do similar work.

Families are for suggesting equivalents, never for treating skills as interchangeable: a résumé showing Flask
for a FastAPI requirement is "related experience: Flask (a Python web framework, like FastAPI)", for a person to
weigh. Every family is about the work, not the person.

find() returns each skill named in a text with where it was found, so every match can be quoted.
"""

import re
from dataclasses import dataclass
from functools import cache


@dataclass(frozen=True)
class Skill:
    name: str
    aliases: tuple[str, ...] = ()
    family: str | None = None


# name, other spellings, family
_SKILLS: tuple[tuple[str, tuple[str, ...], str | None], ...] = (
    # Languages
    ("Python", (), "programming language"),
    ("Java", (), "programming language"),
    ("JavaScript", ("js", "ecmascript"), "programming language"),
    ("TypeScript", ("ts",), "programming language"),
    ("Go", ("golang",), "programming language"),
    ("Rust", (), "programming language"),
    ("C++", ("cpp",), "programming language"),
    ("C#", ("csharp", "c sharp"), "programming language"),
    ("Kotlin", (), "programming language"),
    ("Swift", (), "programming language"),
    ("Ruby", (), "programming language"),
    ("PHP", (), "programming language"),
    ("Scala", (), "programming language"),
    ("R", ("r language", "rstudio"), "programming language"),
    ("SQL", (), None),
    # Web frameworks
    ("FastAPI", ("fast api",), "Python web framework"),
    ("Django", (), "Python web framework"),
    ("Flask", (), "Python web framework"),
    ("Spring", ("spring boot",), "backend web framework"),
    ("Express", ("express.js", "expressjs"), "backend web framework"),
    ("Node.js", ("nodejs",), "JavaScript runtime"),
    ("Ruby on Rails", ("rails",), "backend web framework"),
    (".NET", ("dotnet", "asp.net"), "backend web framework"),
    ("React", ("react.js", "reactjs"), "frontend framework"),
    ("Vue", ("vue.js", "vuejs"), "frontend framework"),
    ("Angular", ("angularjs",), "frontend framework"),
    ("Svelte", ("sveltekit",), "frontend framework"),
    ("Next.js", ("nextjs",), "React framework"),
    ("HTML", ("html5",), None),
    ("CSS", ("css3", "tailwind", "sass"), None),
    ("GraphQL", (), "API style"),
    ("REST APIs", ("rest api", "restful", "rest apis"), "API style"),
    # Data stores
    ("PostgreSQL", ("postgres", "psql"), "relational database"),
    ("MySQL", ("mariadb",), "relational database"),
    ("SQL Server", ("mssql",), "relational database"),
    ("Oracle", ("oracle db",), "relational database"),
    ("SQLite", (), "relational database"),
    ("MongoDB", ("mongo",), "document database"),
    ("DynamoDB", (), "document database"),
    ("Redis", (), "in-memory data store"),
    ("Elasticsearch", ("elastic search", "opensearch"), "search engine"),
    ("Snowflake", (), "data warehouse"),
    ("BigQuery", ("big query",), "data warehouse"),
    ("Redshift", (), "data warehouse"),
    # Cloud and infrastructure
    ("AWS", ("amazon web services", "ec2", "s3", "aws lambda"), "cloud platform"),
    ("Google Cloud", ("gcp", "google cloud platform"), "cloud platform"),
    ("Azure", ("microsoft azure",), "cloud platform"),
    ("Docker", ("containerization", "containerisation"), "containers"),
    ("Kubernetes", ("k8s", "eks", "gke", "aks"), "container orchestration"),
    ("Amazon ECS", ("ecs", "fargate"), "container orchestration"),
    ("Nomad", (), "container orchestration"),
    ("Terraform", (), "infrastructure as code"),
    ("CloudFormation", (), "infrastructure as code"),
    ("Pulumi", (), "infrastructure as code"),
    ("CI/CD", ("continuous integration", "continuous delivery", "continuous deployment"), "build and release"),
    ("GitHub Actions", (), "build and release"),
    ("Jenkins", (), "build and release"),
    ("GitLab CI", (), "build and release"),
    ("Linux", ("unix",), None),
    ("Git", ("github", "gitlab"), None),
    # Data and machine learning
    ("Kafka", ("apache kafka",), "event streaming"),
    ("RabbitMQ", (), "message queue"),
    ("Amazon SQS", ("sqs",), "message queue"),
    ("Spark", ("pyspark", "apache spark"), "distributed data processing"),
    ("Airflow", ("apache airflow",), "workflow orchestration"),
    ("dbt", (), "data transformation"),
    ("pandas", (), "data analysis library"),
    ("NumPy", (), "data analysis library"),
    ("PyTorch", (), "deep learning framework"),
    ("TensorFlow", ("keras",), "deep learning framework"),
    ("JAX", (), "deep learning framework"),
    ("scikit-learn", ("sklearn", "scikit learn"), "machine learning library"),
    ("Machine learning", ("ml",), None),
    ("Computer vision", (), None),
    ("NLP", ("natural language processing",), None),
    ("LLMs", ("large language models", "llm"), None),
    ("Tableau", (), "BI tool"),
    ("Power BI", ("powerbi",), "BI tool"),
    ("Looker", (), "BI tool"),
    ("Excel", ("spreadsheets", "google sheets"), "spreadsheet"),
    # Design and product
    ("Figma", (), "design tool"),
    ("Sketch", (), "design tool"),
    ("Adobe XD", (), "design tool"),
    ("Photoshop", ("adobe photoshop",), "image editor"),
    ("Illustrator", ("adobe illustrator",), "image editor"),
    ("Premiere Pro", ("adobe premiere",), "video editor"),
    ("Final Cut Pro", ("final cut",), "video editor"),
    ("DaVinci Resolve", (), "video editor"),
    ("Design systems", ("design system",), None),
    ("User research", ("ux research",), None),
    ("Prototyping", (), None),
    ("Jira", (), "project tracking"),
    ("Agile", ("scrum", "kanban"), None),
    # Work outside tech
    ("Customer service", ("customer support", "customer-facing", "client service"), None),
    ("Cash handling", ("cashier", "point of sale", "pos"), None),
    ("Food safety", ("food handling", "food hygiene", "servsafe"), None),
    ("Teaching", ("tutoring", "tutor"), None),
    ("Bookkeeping", ("accounting", "quickbooks"), None),
)


@cache
def skills() -> tuple[Skill, ...]:
    return tuple(Skill(name, aliases, family) for name, aliases, family in _SKILLS)


@cache
def by_name() -> dict[str, Skill]:
    return {skill.name.lower(): skill for skill in skills()}


def lookup(name: str) -> Skill | None:
    """The skill a name or alias refers to ("postgres" is PostgreSQL), or None."""
    text = name.strip().lower()
    if text in by_name():
        return by_name()[text]
    return next((skill for skill in skills() if text in skill.aliases), None)


def family_of(name: str) -> list[Skill]:
    """The other skills in the same family as name (never including it)."""
    skill = lookup(name)
    if skill is None or skill.family is None:
        return []
    return [other for other in skills() if other.family == skill.family and other.name != skill.name]


def _pattern(term: str) -> str:
    """A whole-word pattern for a term, including ones with symbols (C++, C#, .NET, Node.js, CI/CD)."""
    escaped = re.escape(term)
    return rf"(?<![\w.+#/-]){escaped}(?![\w+#]|\.\w)"


@cache
def _compiled(skill: Skill) -> re.Pattern[str]:
    terms = sorted({skill.name, *skill.aliases}, key=len, reverse=True)
    # One-letter names (R) and two-letter aliases are matched case-sensitively, as written in capitals, so "a"
    # or "go to" never count. Longer terms ignore case.
    short = [term for term in terms if len(term) <= 2]
    long = [term for term in terms if len(term) > 2]
    # A short capital is a skill only on its own: "R" but not "R&D", "ML" but not "ML's".
    parts = [f"(?i:{_pattern(term)})" for term in long] + [rf"{_pattern(term.upper())}(?![&'’])" for term in short]
    return re.compile("|".join(parts))


@dataclass(frozen=True)
class Found:
    skill: Skill
    start: int
    end: int


def term_pattern(name: str) -> re.Pattern[str]:
    """The pattern for one skill (by name or alias), or for the words themselves when it isn't a known skill."""
    skill = lookup(name)
    if skill is not None:
        return _compiled(skill)
    return re.compile(_pattern(name.strip()), re.IGNORECASE)


def find(text: str) -> list[Found]:
    """Every known skill named in the text, each once, at its first mention, in order of appearance."""
    found = []
    for skill in skills():
        if skill.name == "Go":
            match = re.search(
                r"(?<![\w.])(?:Go|Golang|golang)(?![\w])(?!\s+(?:to|through|over|beyond|live|out)\b)", text
            )
        else:
            match = _compiled(skill).search(text)
        if match:
            found.append(Found(skill, match.start(), match.end()))
    return sorted(found, key=lambda item: item.start)
