"""Learning resources the Career Copilot may suggest: official documentation and free official courses only, chosen
by hand. The AI never supplies a link (any URL in its answers is removed), so a candidate is never sent to a page
that doesn't exist or to a paid course dressed up as advice. A skill without an entry here gets no link, and the
Copilot says to look for the official documentation instead.
"""

from app.schemas.copilot import Resource
from app.services.evidence import skills

_RESOURCES: dict[str, tuple[tuple[str, str, str], ...]] = {
    "Python": (("The Python Tutorial", "https://docs.python.org/3/tutorial/", "documentation"),),
    "JavaScript": (
        ("MDN JavaScript Guide", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide", "documentation"),
    ),
    "TypeScript": (
        ("The TypeScript Handbook", "https://www.typescriptlang.org/docs/handbook/intro.html", "documentation"),
    ),
    "Go": (("A Tour of Go", "https://go.dev/tour/", "course"),),
    "Rust": (("The Rust Programming Language", "https://doc.rust-lang.org/book/", "documentation"),),
    "Java": (("Dev.java Learn", "https://dev.java/learn/", "documentation"),),
    "SQL": (
        (
            "PostgreSQL Tutorial (official docs)",
            "https://www.postgresql.org/docs/current/tutorial.html",
            "documentation",
        ),
    ),
    "FastAPI": (("FastAPI Tutorial - User Guide", "https://fastapi.tiangolo.com/tutorial/", "documentation"),),
    "Django": (
        (
            "Writing your first Django app",
            "https://docs.djangoproject.com/en/stable/intro/tutorial01/",
            "documentation",
        ),
    ),
    "Flask": (("Flask Tutorial", "https://flask.palletsprojects.com/en/stable/tutorial/", "documentation"),),
    "React": (("Learn React", "https://react.dev/learn", "documentation"),),
    "Next.js": (("Learn Next.js", "https://nextjs.org/learn", "course"),),
    "Vue": (("Vue.js Guide", "https://vuejs.org/guide/introduction.html", "documentation"),),
    "Node.js": (("Node.js Learn", "https://nodejs.org/en/learn", "documentation"),),
    "PostgreSQL": (
        (
            "PostgreSQL Tutorial (official docs)",
            "https://www.postgresql.org/docs/current/tutorial.html",
            "documentation",
        ),
    ),
    "MySQL": (
        ("MySQL Tutorial (official docs)", "https://dev.mysql.com/doc/refman/8.0/en/tutorial.html", "documentation"),
    ),
    "MongoDB": (("MongoDB Manual", "https://www.mongodb.com/docs/manual/", "documentation"),),
    "Redis": (("Redis documentation", "https://redis.io/docs/latest/", "documentation"),),
    "GraphQL": (("Learn GraphQL", "https://graphql.org/learn/", "documentation"),),
    "REST APIs": (
        ("MDN: HTTP overview", "https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview", "documentation"),
    ),
    "Docker": (("Docker: Get started", "https://docs.docker.com/get-started/", "documentation"),),
    "Kubernetes": (
        ("Kubernetes Basics tutorial", "https://kubernetes.io/docs/tutorials/kubernetes-basics/", "course"),
    ),
    "Terraform": (("Terraform tutorials", "https://developer.hashicorp.com/terraform/tutorials", "course"),),
    "AWS": (("AWS Skill Builder", "https://skillbuilder.aws/", "course"),),
    "Google Cloud": (("Google Cloud documentation", "https://cloud.google.com/docs", "documentation"),),
    "Azure": (("Microsoft Learn: Azure", "https://learn.microsoft.com/en-us/training/azure/", "course"),),
    "GitHub Actions": (("GitHub Actions documentation", "https://docs.github.com/en/actions", "documentation"),),
    "CI/CD": (("GitHub Actions documentation", "https://docs.github.com/en/actions", "documentation"),),
    "Git": (("Pro Git book", "https://git-scm.com/book/en/v2", "documentation"),),
    "Kafka": (("Apache Kafka quickstart", "https://kafka.apache.org/quickstart", "documentation"),),
    "Spark": (("Spark quick start", "https://spark.apache.org/docs/latest/quick-start.html", "documentation"),),
    "Airflow": (
        (
            "Airflow tutorials",
            "https://airflow.apache.org/docs/apache-airflow/stable/tutorial/index.html",
            "documentation",
        ),
    ),
    "pandas": (
        ("Getting started with pandas", "https://pandas.pydata.org/docs/getting_started/index.html", "documentation"),
    ),
    "PyTorch": (("PyTorch tutorials", "https://pytorch.org/tutorials/", "course"),),
    "TensorFlow": (("TensorFlow tutorials", "https://www.tensorflow.org/tutorials", "course"),),
    "scikit-learn": (("scikit-learn user guide", "https://scikit-learn.org/stable/user_guide.html", "documentation"),),
    "Machine learning": (
        (
            "Google Machine Learning Crash Course",
            "https://developers.google.com/machine-learning/crash-course",
            "course",
        ),
    ),
    "Figma": (("Figma Learn", "https://help.figma.com/hc/en-us", "guide"),),
    "HTML": (("MDN: HTML basics", "https://developer.mozilla.org/en-US/docs/Learn/HTML", "documentation"),),
    "CSS": (("MDN: CSS first steps", "https://developer.mozilla.org/en-US/docs/Learn/CSS", "documentation"),),
    "Linux": (
        (
            "The Linux command line (Ubuntu tutorial)",
            "https://ubuntu.com/tutorials/command-line-for-beginners",
            "guide",
        ),
    ),
}


def for_term(term: str) -> list[Resource]:
    skill = skills.lookup(term)
    entries = _RESOURCES.get(skill.name if skill else term, ())
    return [Resource(title=title, url=url, kind=kind) for title, url, kind in entries]  # type: ignore[arg-type]
