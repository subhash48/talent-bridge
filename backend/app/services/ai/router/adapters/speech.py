"""Speech to text (Deepgram, Groq Whisper) and text to speech (ElevenLabs), over each provider's documented API.

The recording is sent once, in the request, and never stored by Hirvello. Every adapter returns the contract's
Transcript: segments with millisecond timings and, where the provider gives them, each word's timings, so an
evidence item can point at the moment it was said. Request and answer shapes were read on 2026-12-28
(docs/ai-router.md lists the pages).
"""

from typing import Any

from app.services.ai.router.adapters.base import (
    MALFORMED,
    Adapter,
    ProviderError,
    SpeechResult,
    TranscriptResult,
    Used,
)
from app.services.ai.router.contract import Segment, Transcript, Word

AUDIO_EXTENSIONS = {
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "mp4",
    "video/mp4": "mp4",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/flac": "flac",
}


def _ms(seconds: Any) -> int:
    return max(round(float(seconds) * 1000), 0)


def _clean(text: Any) -> str:
    return " ".join(str(text or "").split())


def _words(items: Any, text_keys: tuple[str, ...]) -> tuple[Word, ...]:
    words = []
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        text = next((_clean(item[key]) for key in text_keys if item.get(key)), "")
        try:
            start, end = _ms(item["start"]), _ms(item["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if text:
            words.append(Word(text=text, start_ms=start, end_ms=max(end, start)))
    return tuple(words)


def transcript_of(segments: list[Segment], *, duration_ms: int | None, language: str | None) -> Transcript:
    """The contract's Transcript: its text is exactly the segments' texts joined by single spaces."""
    kept = tuple(segment for segment in segments if segment.text)
    return Transcript(
        text=" ".join(segment.text for segment in kept), segments=kept, duration_ms=duration_ms, language=language
    )


class DeepgramAdapter(Adapter):
    """POST /listen with the recording as the body. developers.deepgram.com/reference/speech-to-text/listen-pre-recorded

    mip_opt_out=true on every request: without it Deepgram keeps the audio and the transcript to improve its
    models. With it they're kept only while the request is processed."""

    name = "deepgram"
    connection_path = "/projects"

    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Token {self.api_key}"}

    def params(self, model: str, language: str | None) -> dict[str, str]:
        params = {
            "model": model,
            "smart_format": "true",
            "punctuate": "true",
            "utterances": "true",
            "mip_opt_out": "true",
        }
        if language:
            params["language"] = language
        return params

    async def transcribe(
        self, *, model: str, audio: bytes, content_type: str, language: str | None, timeout: float
    ) -> TranscriptResult:
        data = await self.http.json(
            "POST",
            f"{self.base_url}/listen",
            headers={**self.headers(), "Content-Type": content_type or "application/octet-stream"},
            timeout=timeout,
            params=self.params(model, language),
            content=audio,
        )
        try:
            results = data["results"]
            alternative = results["channels"][0]["alternatives"][0]
            duration = float(data["metadata"]["duration"])
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise ProviderError(self.name, MALFORMED, detail="returned no transcript") from exc
        used = Used(audio_seconds=duration)
        segments = []
        for utterance in results.get("utterances") or []:
            if not isinstance(utterance, dict):
                continue
            words = _words(utterance.get("words"), ("punctuated_word", "word"))
            try:
                start, end = _ms(utterance["start"]), _ms(utterance["end"])
            except (KeyError, TypeError, ValueError):
                continue
            segments.append(
                Segment(text=_clean(utterance.get("transcript")), start_ms=start, end_ms=max(end, start), words=words)
            )
        if not segments:  # no utterances in the answer: one segment from the words
            words = _words(alternative.get("words"), ("punctuated_word", "word"))
            text = _clean(alternative.get("transcript"))
            if text:
                start = words[0].start_ms if words else 0
                end = words[-1].end_ms if words else _ms(duration)
                segments.append(Segment(text=text, start_ms=start, end_ms=end, words=words))
        transcript = transcript_of(segments, duration_ms=_ms(duration), language=language)
        return TranscriptResult(transcript, used)


class GroqWhisperAdapter(Adapter):
    """POST /audio/transcriptions, multipart, verbose_json with word and segment timings.
    console.groq.com/docs/speech-to-text"""

    name = "groq"

    async def transcribe(
        self, *, model: str, audio: bytes, content_type: str, language: str | None, timeout: float
    ) -> TranscriptResult:
        kind = content_type.split(";")[0].strip().lower()
        fields: dict[str, Any] = {
            "model": model,
            "response_format": "verbose_json",
            "timestamp_granularities[]": ["word", "segment"],
            "temperature": "0",
        }
        if language:
            fields["language"] = language
        data = await self.http.json(
            "POST",
            f"{self.base_url}/audio/transcriptions",
            headers=self.headers(),
            timeout=timeout,
            data=fields,
            files={"file": (f"speech.{AUDIO_EXTENSIONS.get(kind, 'webm')}", audio, kind or "audio/webm")},
        )
        if not isinstance(data.get("text"), str):
            raise ProviderError(self.name, MALFORMED, detail="returned no transcript")
        try:
            duration = float(data["duration"])
        except (KeyError, TypeError, ValueError) as exc:
            # Without the duration the cost isn't known, and a guess is never recorded as what was spent.
            raise ProviderError(self.name, MALFORMED, detail="returned no duration") from exc
        words = _words(data.get("words"), ("word",))
        segments = []
        for item in data.get("segments") or []:
            if not isinstance(item, dict):
                continue
            try:
                start, end = _ms(item["start"]), _ms(item["end"])
            except (KeyError, TypeError, ValueError):
                continue
            inside = tuple(word for word in words if start <= word.start_ms < max(end, start + 1))
            segments.append(
                Segment(text=_clean(item.get("text")), start_ms=start, end_ms=max(end, start), words=inside)
            )
        if not segments and _clean(data["text"]):
            segments.append(Segment(text=_clean(data["text"]), start_ms=0, end_ms=_ms(duration), words=words))
        reported = data.get("language") if isinstance(data.get("language"), str) else language
        return TranscriptResult(
            transcript_of(segments, duration_ms=_ms(duration), language=reported), Used(audio_seconds=duration)
        )


class ElevenLabsAdapter(Adapter):
    """POST /text-to-speech/{voice_id}. elevenlabs.io/docs/api-reference/text-to-speech/convert"""

    name = "elevenlabs"
    output_format = "mp3_44100_128"  # the documented default

    def headers(self) -> dict[str, str]:
        return {"xi-api-key": self.api_key}

    async def speak(self, *, model: str, text: str, voice: str, timeout: float) -> SpeechResult:
        response = await self.http.send(
            "POST",
            f"{self.base_url}/text-to-speech/{voice}",
            headers=self.headers(),
            timeout=timeout,
            params={"output_format": self.output_format},
            json={"text": text, "model_id": model},
        )
        content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
        if not response.content or not content_type.startswith("audio/"):
            raise ProviderError(self.name, MALFORMED, detail="returned no audio")
        return SpeechResult(audio=response.content, content_type=content_type, used=Used(characters=len(text)))
