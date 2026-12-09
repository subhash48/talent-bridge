"""A hosted-model stand-in for the structured-output features: it answers from a script, and records the prompts
it was sent, so tests can check what reached the model and what happens with each kind of answer."""

import asyncio
from collections.abc import Callable

from app.services.ai.client import AIProviderError
from app.services.ai.llm import LLMProvider

Answer = str | Exception | Callable[[str, str], str]


class ScriptedProvider(LLMProvider):
    name = "scripted"

    def __init__(self, *answers: Answer, delay: float = 0.0) -> None:
        super().__init__(api_key="test", model="scripted-1")
        self.answers = list(answers)
        self.calls: list[tuple[str, str]] = []
        self.delay = delay

    async def _generate(self, system: str, prompt: str) -> str:
        self.calls.append((system, prompt))
        if self.delay:
            await asyncio.sleep(self.delay)
        if not self.answers:
            raise AIProviderError("scripted provider has no more answers")
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer(system, prompt) if callable(answer) else answer
