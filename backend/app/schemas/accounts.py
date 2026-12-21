"""Accounts people make for themselves (POST /accounts/*). Mirrors frontend/types/accounts.ts.

Passwords never come here: Supabase Auth keeps them, and verifies the email address. These only say
what the verified sign-in is in Hirvello.
"""

from typing import Annotated, Literal

from pydantic import Field

from app.core.enums import WorkspaceMode
from app.schemas.common import APIModel

Name = Annotated[str, Field(min_length=1, max_length=100)]


class AccountStatus(APIModel):
    """What a signed-in Supabase account is in Hirvello, so the frontend knows what to set up.

    account   candidate (a candidate portal), staff (an employer's workspace), or none yet
    """

    email: str | None
    email_verified: bool
    account: Literal["candidate", "staff", "none"]
    workspace_mode: WorkspaceMode | None = None  # staff with a workspace


class CandidateSignup(APIModel):
    """A candidate's own account, made on the Hirvello website before or after applying anywhere."""

    first_name: Name
    last_name: Name


class WorkspaceSetup(APIModel):
    """A small business's own Simple Hire workspace. They become its admin.

    Recruiting teams don't set themselves up: Hirvello approves the organization and invites its people. mode is kept
    for older clients and may only be simple (full is refused with 403 recruiters_by_invitation). Where the business
    is and agreeing to the posting rules are part of setting up, before anything can be posted."""

    full_name: Name
    company_name: Annotated[str, Field(min_length=1, max_length=120)]
    mode: WorkspaceMode = WorkspaceMode.SIMPLE
    # Where the business is; Simple Hire's jobs start there.
    location: Annotated[str, Field(min_length=2, max_length=200)]
    accepted_terms: bool = False  # the Terms and the job posting rules; must be true
