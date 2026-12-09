"""What the Career Copilot knows for one job and one résumé, and nothing else.

The job is one on the board (Hirvello's own or from an employer's careers site); the résumé is one of the signed-in
candidate's own. Nothing about other candidates, the employer's pipeline or any application reaches the Copilot,
so no prompt can leak it. Both texts are untrusted: they're fenced in every prompt (services/ai/untrusted.py), and
an attempt to instruct the AI inside them is noted, never obeyed.
"""

import uuid
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import Candidate, CandidateResume
from app.models.base import utcnow
from app.schemas.career import JobRef
from app.services import career, careers, job_feeds
from app.services.ai.context import parse_requirements
from app.services.ai.untrusted import suspicious
from app.services.evidence import conflicts, criteria, job_text, matcher, resume, timeline
from app.services.evidence.criteria import Criterion

NO_RESUME = "Add a résumé to your library (PDF or DOCX) to use the Career Copilot."


@dataclass
class CopilotJob:
    ref: JobRef
    title: str
    company: str
    description: str
    requirements: list[str]
    preferred: list[str]
    skills: list[str]
    location: str | None = None
    posting_url: str | None = None
    apply_url: str | None = None
    company_website: str | None = None
    source_provider: str | None = None
    recruiter_name: str | None = None
    recruiter_contact: str | None = None
    last_verified_at: object = None


@dataclass
class CopilotContext:
    job: CopilotJob
    resume_row: CandidateResume
    resume: resume.ParsedResume
    criteria: list[Criterion]
    assessments: list[matcher.Assessment]
    timeline: timeline.Timeline
    conflicts: list[conflicts.Conflict]
    injection_noticed: bool = False
    refused_criteria: list[tuple[str, str]] = field(default_factory=list)

    @property
    def resume_text(self) -> str:
        return self.resume.text

    def by_status(self, *statuses: str) -> list[matcher.Assessment]:
        return [item for item in self.assessments if item.status in statuses]


async def load_job(session: AsyncSession, ref: JobRef) -> CopilotJob:
    """The job, while it's on the board. 404 job_not_found otherwise."""
    if ref.origin == "career_site":
        external = await job_feeds.listed_job(session, ref.job_id)
        if external is None:
            raise NotFoundError(career.NOT_ON_BOARD, code="job_not_found")
        parts = job_text.sections(external.description)
        return CopilotJob(
            ref=ref,
            title=external.title,
            company=external.company_name,
            description=external.description or "",
            requirements=parts.requirements,
            preferred=parts.preferred,
            skills=parts.skills,
            location=external.location,
            posting_url=external.posting_url,
            apply_url=external.apply_url,
            company_website=external.source.company_website,
            source_provider=external.source.provider.label,
            recruiter_name=external.recruiter_name,
            recruiter_contact=external.recruiter_contact,
            last_verified_at=external.last_verified_at,
        )
    job = await careers.public_job(session, ref.job_id)
    if job is None:
        raise NotFoundError(career.NOT_ON_BOARD, code="job_not_found")
    parts = job_text.sections(job.description)
    requirements = list(dict.fromkeys([*parse_requirements(job.description), *parts.requirements]))
    return CopilotJob(
        ref=ref,
        title=job.title,
        company=job.company.name,
        description=job.description or "",
        requirements=requirements,
        preferred=parts.preferred,
        skills=parts.skills,
        location=job.location,
        company_website=job.company.website,
    )


def job_criteria(job: CopilotJob) -> tuple[list[Criterion], list[tuple[str, str]]]:
    """The job's requirements and preferred qualifications as criteria; without any, the skills it names."""
    draft = criteria.from_job(job.requirements, job.preferred)
    if not draft.criteria and job.skills:
        draft = criteria.from_job(job.skills, [])
    return draft.criteria, draft.refused


async def build(
    session: AsyncSession, candidate: Candidate, ref: JobRef, resume_id: uuid.UUID | None
) -> CopilotContext:
    job = await load_job(session, ref)
    row = await career.resume_for_copilot(session, candidate, resume_id)
    if row is None or not row.text:
        raise NotFoundError(NO_RESUME, code="resume_needed")
    parsed = resume.parse(row.text, utcnow().date())
    built = timeline.build(parsed)
    found, refused = job_criteria(job)
    years = round(built.months / 12, 1)
    assessments = [matcher.assess(parsed, item, total_work_years=years) for item in found]
    return CopilotContext(
        job=job,
        resume_row=row,
        resume=parsed,
        criteria=found,
        assessments=assessments,
        timeline=built,
        conflicts=conflicts.find(parsed, built),
        injection_noticed=suspicious(row.text) or suspicious(job.description),
        refused_criteria=refused,
    )
