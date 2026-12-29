"""docs/ai-router.md against the code it documents: the registry table in it is the command's own output, so a
model, a price, a source or a date can't change in one place and not the other."""

from pathlib import Path

from app.db import ai_router as cli
from app.services.ai.router import registry
from tests.ai_router_support import config

DOCUMENT = Path(__file__).resolve().parents[2] / "docs" / "ai-router.md"


def test_the_documented_registry_is_the_registry_the_code_routes_by() -> None:
    printed: list[str] = []
    cli.print_registry(config(), printed.append)
    documented = DOCUMENT.read_text(encoding="utf-8")

    missing = [line for line in printed if line not in documented]
    assert missing == [], "docs/ai-router.md is out of date: python -m app.db.ai_router registry"
    assert f"Registry version `{registry.REGISTRY_VERSION}`" in documented
