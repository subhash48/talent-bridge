"""The candidate portal's bell (GET /candidate/notices). Mirrors frontend/types/notices.ts."""

from typing import Literal
from uuid import UUID

from app.schemas.common import APIModel


class Notice(APIModel):
    id: str  # changes when there's something new to say, so a dismissed badge comes back
    kind: Literal["question", "gig", "alert"]
    title: str
    description: str | None = None
    href: str  # a page of the portal
    attention: bool = True  # someone is waiting for the candidate
    application_id: UUID | None = None  # the application it's about, when it's about one
