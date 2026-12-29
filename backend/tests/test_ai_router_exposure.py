"""scripts/ci/check_env_exposure.py and the AI providers: every provider's key and address is a server-only setting
with a canary in the build, none of them can be given a public name, and a key that reached a build is found by its
shape. The key-shaped samples are put together here, so no file in the repository holds anything that looks like one.
"""

import importlib.util
from pathlib import Path
from types import ModuleType

import pytest

from app.services.ai.router import registry

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "ci" / "check_env_exposure.py"
RUN = "a1B2c3D4"  # eight characters no real key is made of


@pytest.fixture(scope="module")
def exposure() -> ModuleType:
    spec = importlib.util.spec_from_file_location("check_env_exposure", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build(folder: Path, text: str) -> Path:
    folder.mkdir()
    (folder / "chunk.js").write_text(text, encoding="utf-8")
    return folder


def test_every_providers_key_and_address_has_a_canary_in_the_build(exposure: ModuleType) -> None:
    for name, described in registry.PROVIDERS.items():
        assert described.key_setting in exposure.SERVER_ONLY_NAMES, name
        assert f"{name.upper()}_BASE_URL" in exposure.SERVER_ONLY_SETTINGS, name
    assert not set(exposure.SERVER_ONLY_NAMES) & set(exposure.SERVER_ONLY_SETTINGS)


def test_a_canary_that_reached_the_build_names_the_setting(exposure: ModuleType, tmp_path: Path) -> None:
    for setting in ("DEEPGRAM_API_KEY", "OPENAI_BASE_URL"):
        problems = exposure.check_bundle(build(tmp_path / setting, f'fetch("{exposure.CANARY}{setting}")'))
        assert problems == [f"chunk.js: the server secret {setting} is in what browsers download."]


@pytest.mark.parametrize(
    "variable",
    [
        "NEXT_PUBLIC_OPENAI_API_KEY",
        "NEXT_PUBLIC_ELEVENLABS_API_KEY",
        "SANITY_STUDIO_ANTHROPIC_API_KEY",
        "NEXT_PUBLIC_DEEPGRAM_BASE_URL",
        "NEXT_PUBLIC_XAI_MODEL",
        "NEXT_PUBLIC_GROQ_TRANSCRIPTION_MODEL",
        "NEXT_PUBLIC_AI_PROVIDER",
    ],
)
def test_a_public_variable_may_not_hold_a_key_or_name_a_provider(exposure: ModuleType, variable: str) -> None:
    assert exposure.public_name_problem(variable)


def test_the_public_variables_the_apps_use_are_still_allowed(exposure: ModuleType) -> None:
    for variable in (
        "NEXT_PUBLIC_API_URL",
        "NEXT_PUBLIC_SITE_URL",
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
        "NEXT_PUBLIC_PAYMENTS_LIVE",
        "SANITY_STUDIO_API_HOST",
    ):
        assert exposure.public_name_problem(variable) is None, variable


def test_a_providers_key_or_address_setting_named_in_the_website_is_found(exposure: ModuleType) -> None:
    names = [f"{name.upper()}_{kind}" for name in registry.PROVIDERS for kind in ("API_KEY", "BASE_URL")]
    source = " ".join(f"process.env.{name}" for name in names)
    assert sorted(set(exposure.AI_SERVER_SETTING.findall(source))) == sorted(names)
    # What the admin page says, and the website's own settings, are not a provider's key or address.
    assert exposure.AI_SERVER_SETTING.findall("AI_PROVIDER NEXT_PUBLIC_API_URL SANITY_API_READ_TOKEN") == []


def test_a_key_that_reached_a_build_is_found_by_its_shape(exposure: ModuleType, tmp_path: Path) -> None:
    samples = {
        "an OpenAI or Anthropic API key": ["sk-" + "proj-" + RUN * 5, "sk-" + "ant-" + "api03-" + RUN * 5],
        "an OpenAI API key": ["sk-" + RUN * 6],
        "an xAI API key": ["xai-" + RUN * 6],
        "an ElevenLabs API key": ["sk_" + "0a1b2c3d" * 6],
        "a Google API key": ["AIza" + (RUN * 5)[:35]],
        "a Groq API key": ["gsk_" + RUN * 6],
    }
    count = 0
    for label, values in samples.items():
        for value in values:
            count += 1
            problems = exposure.check_bundle(build(tmp_path / f"leak-{count}", f'const key = "{value}";'))
            assert f"chunk.js: contains {label}." in problems, value


def test_ordinary_code_is_not_taken_for_a_key(exposure: ModuleType, tmp_path: Path) -> None:
    ordinary = (
        'const classes = "mask-image-linear-gradient disk-usage-indicator task-list-item-checkbox-container-wide";'
        'const locale = "sk-SK"; const flag = "xai-enabled"; const path = "/admin/ai"; const name = "sk_live";'
    )
    assert exposure.check_bundle(build(tmp_path / "ordinary", ordinary)) == []
