"""The local fixture provider: deterministic answers with no provider, no key and no network.

For working on the application flow on a laptop. It is explicit (AI_FIXTURE_PROVIDER=true), it says what it is
(every answer's source is "fixture", never "ai"), and it cannot run in production: the setting is ignored there
(Settings.ai_fixtures_enabled) and this class refuses to be built there, so even a mistake in the router can't
return a made-up answer to a real applicant.

Structured answers come from canned_answers/<feature>.json when there is one, otherwise from the smallest value with
the schema's shape. The transcript is the same three synthetic sentences for any recording; the speech is a quarter of
a second of silence.
"""

import io
import json
import wave
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.core.config import Settings
from app.services.ai.router import schema as schemas
from app.services.ai.router.contract import Segment, Speech, Transcript, Word

NAME = "fixture"
MODEL = "fixture-1"
CANNED = Path(__file__).resolve().parents[1] / "canned_answers"
SENTENCES = (
    "This is a local fixture transcript, not a real recording.",
    "I led a small team that shipped a scheduling tool.",
    "We cut the time to book an interview from three days to one.",
)
WORD_MS, GAP_MS = 320, 400


class FixtureProvider:
    def __init__(self, config: Settings) -> None:
        if config.hosted_production:
            raise RuntimeError("The fixture provider can't run in production.")

    def structured(self, feature: str, model: type[BaseModel]) -> Any:
        """The raw answer for this feature: the caller validates it like any provider's."""
        path = CANNED / f"{feature}.json"
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
        return schemas.minimal(model)

    def transcript(self) -> Transcript:
        segments, clock = [], 0
        for sentence in SENTENCES:
            words = []
            for text in sentence.split():
                words.append(Word(text=text, start_ms=clock, end_ms=clock + WORD_MS))
                clock += WORD_MS
            segments.append(
                Segment(text=sentence, start_ms=words[0].start_ms, end_ms=words[-1].end_ms, words=tuple(words))
            )
            clock += GAP_MS
        return Transcript(
            text=" ".join(segment.text for segment in segments),
            segments=tuple(segments),
            duration_ms=clock - GAP_MS,
            language="en",
        )

    def speech(self, text: str) -> Speech:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(8000)
            out.writeframes(b"\x00\x00" * 2000)
        return Speech(audio=buffer.getvalue(), content_type="audio/wav", characters=len(text))
