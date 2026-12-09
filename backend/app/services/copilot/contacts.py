"""Career Copilot, module B: who to contact about a job, from what the employer published and nothing else.

In order: a recruiter the posting itself names; the company's own published website; the official application
page. For a job posted on Hirvello, the way to reach the hiring team is applying, then the messages in the
candidate portal once the team opens them. Nothing is ever guessed: no email patterns, no searching for
employees, no "this person is probably the hiring manager". When nothing is published, it says so.
"""

from app.schemas.copilot import ContactChannel, Contacts
from app.services.copilot.context import CopilotJob


def _https(url: str | None) -> str | None:
    return url if url and url.startswith("https://") else None


def contacts(job: CopilotJob) -> Contacts:
    channels: list[ContactChannel] = []
    verified = job.last_verified_at if job.ref.origin == "career_site" else None
    source = (
        f"{job.company}'s {job.source_provider} job posting"
        if job.source_provider
        else f"{job.company}'s job posting on Hirvello"
    )
    if job.recruiter_name:
        channels.append(
            ContactChannel(
                kind="recruiter_named",
                label=f"Named in the posting: {job.recruiter_name}",
                value=job.recruiter_contact or "The posting names them without a contact address.",
                source=source,
                verified_at=verified,  # type: ignore[arg-type]
            )
        )
    if website := _https(job.company_website):
        channels.append(
            ContactChannel(
                kind="company_contact",
                label=f"{job.company}'s website",
                value=website,
                source="Registered by the employer with Hirvello",
                verified_at=None,
            )
        )
    if job.ref.origin == "career_site":
        if apply := _https(job.apply_url):
            channels.append(
                ContactChannel(
                    kind="official_apply",
                    label="Official application page",
                    value=apply,
                    source=source,
                    verified_at=verified,  # type: ignore[arg-type]
                )
            )
    else:
        channels.append(
            ContactChannel(
                kind="hirvello_messages",
                label="Apply on Hirvello, then message the hiring team",
                value="After you apply, your candidate portal shows updates from the hiring team, and you can write to them once they open messaging for your application.",
                source=source,
            )
        )
    found = bool(job.recruiter_name)
    note = (
        "The posting names a recruiter. Use only the contact details shown here."
        if found
        else "This posting doesn't name a recruiter or a recruiting contact, so Hirvello doesn't suggest one. "
        "Use the official channels below; never guess anyone's email address."
    )
    return Contacts(channels=channels, recruiter_found=found, note=note)
