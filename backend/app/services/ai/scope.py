"""What the model router knows about an AI request made through the provider interface (client.AIProvider).

The existing features call a provider method (provider.complete_json(...), provider.draft_message(...)) and name
only a system prompt and a prompt. Billing's metering wrapper knows the rest: the feature, who asked, the session.
It binds a CallScope before the provider runs, a ContextVar carries it (as services/ai/usage.py does for token
counts), and the routed provider reads it to classify, budget and record the request. The route that answered is
written back, so ai_generations names the provider and model that did the work.

The scope holds no prompt, answer or key: ids, names and the expected schema's type only.
"""

import uuid
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass
class CallScope:
    feature: str
    user_id: uuid.UUID | None = None
    account_id: uuid.UUID | None = None
    session: AsyncSession | None = None
    # The plan's code as the server resolved it (None: not resolved, which permits only the standard model class).
    plan_code: str | None = None
    # The answer's schema when the caller knows it (services/ai/structured.py): the model is held to it.
    schema: type[BaseModel] | None = None
    # Written by the router: what answered, and what it cost in millionths of a US dollar.
    provider: str | None = None
    model: str | None = None
    cost_micros: int | None = None
    extra: dict[str, Any] | None = None


_current: ContextVar[CallScope | None] = ContextVar("ai_call_scope", default=None)


def bind(scope: CallScope | None) -> None:
    """Make scope the current task's AI request. Tasks started afterwards inherit it."""
    _current.set(scope)


def current() -> CallScope | None:
    return _current.get()
