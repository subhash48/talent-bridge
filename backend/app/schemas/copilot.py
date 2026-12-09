"""The Career Copilot (/candidate/copilot/*): résumé evidence against a job, verified contact channels, drafts,
skills gaps, portfolio projects and interview preparation. Mirrors frontend/types/copilot.ts.

Everything a candidate sees here is grounded in two texts: the job as posted and their own résumé. Evidence is
quoted; nothing is scored; nothing is sent anywhere.
"""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from app.core.enums import CopilotDocumentKind, ProjectStatus
from app.schemas.career import JobOrigin, JobRef
from app.schemas.common import APIModel, Timestamp

Status = Literal["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"]
Generator = Literal["ai", "rules"]


class CopilotRequest(APIModel):
    job_id: UUID
    origin: JobOrigin = "hirvello"
    resume_id: UUID | None = None  # default: the candidate's newest readable résumé

    @property
    def ref(self) -> JobRef:
        return JobRef(job_id=self.job_id, origin=self.origin)


class EvidenceItem(APIModel):
    quote: str
    section: str
    context: str
    context_label: str
    term: str
    match: Literal["exact", "related", "alternative"]
    entry: str | None = None
    dates: str | None = None
    related_to: str | None = None


class CriterionResult(APIModel):
    id: str
    label: str
    importance: Literal["required", "preferred"]
    category: str
    status: Status
    explanation: str
    years_shown: float | None = None
    strongest_context: str | None = None
    evidence: list[EvidenceItem]


class ExperienceItem(APIModel):
    heading: str
    kind: str
    dates: str | None
    shows: list[str]  # the criteria labels this entry has evidence for


class ResumeImprovement(APIModel):
    criterion: str
    suggestion: str


class Clarification(APIModel):
    message: str
    question: str


class ResumeInfo(APIModel):
    id: UUID
    file_name: str
    label: str | None


class Analysis(APIModel):
    """Module A: what the résumé shows against this job's requirements, quoted. Counts are facts, not a score."""

    job_title: str
    company: str
    resume: ResumeInfo
    required_shown: int
    required_total: int
    preferred_shown: int
    preferred_total: int
    criteria: list[CriterionResult]
    relevant_experience: list[ExperienceItem]
    transferable: list[CriterionResult]
    projects: list[ExperienceItem]
    improvements: list[ResumeImprovement]
    clarifications: list[Clarification]
    experience_label: str  # "about 6 years of dated work, counted once"
    notes: list[str]


class ContactChannel(APIModel):
    kind: Literal["recruiter_named", "company_contact", "official_apply", "hirvello_messages"]
    label: str
    value: str  # a URL, an address, or a sentence for hirvello_messages
    source: str  # where it was published
    verified_at: Timestamp | None = None


class Contacts(APIModel):
    """Module B: only channels the employer published. Never a guessed address or an unrelated employee."""

    channels: list[ContactChannel]
    recruiter_found: bool
    note: str


class DraftRequest(CopilotRequest):
    kind: CopilotDocumentKind
    instructions: Annotated[str, Field(max_length=500)] | None = None
    recipient: Annotated[str, Field(max_length=100)] | None = None  # a name the candidate knows; never guessed


class Draft(APIModel):
    """Module C: a draft to edit, copy or save. Hirvello never sends it."""

    kind: CopilotDocumentKind
    title: str
    subject: str | None = None
    body: str
    grounded_on: list[str]  # the résumé passages it draws on
    generator: Generator
    notes: list[str] = []


class DocumentCreate(APIModel):
    kind: CopilotDocumentKind
    title: Annotated[str, Field(min_length=1, max_length=200)]
    body: Annotated[str, Field(min_length=1, max_length=8000)]
    job: JobRef | None = None


class DocumentUpdate(APIModel):
    title: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    body: Annotated[str, Field(min_length=1, max_length=8000)] | None = None


class DocumentItem(APIModel):
    id: UUID
    kind: CopilotDocumentKind
    title: str
    body: str
    job_id: UUID | None = None
    origin: JobOrigin | None = None
    created_at: Timestamp
    updated_at: Timestamp


class Resource(APIModel):
    title: str
    url: str
    kind: Literal["documentation", "course", "guide"]


class GapItem(APIModel):
    """Module D: one requirement the résumé doesn't (fully) show."""

    criterion: str
    importance: Literal["required", "preferred"]
    status: Status
    gap: Literal["documentation", "transferable", "not_shown"]
    gap_explanation: str
    what_it_means: str
    why_it_matters: str
    related_shown: list[str]
    resources: list[Resource]
    exercises: list[str]
    how_to_show: str


class Gaps(APIModel):
    items: list[GapItem]
    generator: Generator


class ProjectPlan(APIModel):
    title: str
    objective: str
    requirements: list[str]
    stack: list[str]
    difficulty: Literal["beginner", "intermediate", "advanced"]
    effort: str
    steps: list[str]
    deliverables: list[str]
    testing: list[str]
    github: list[str]
    interview: list[str]


class ProjectSuggestions(APIModel):
    """Module E: two or three plans. A plan is not an achievement until the candidate builds it."""

    projects: list[ProjectPlan]
    generator: Generator
    note: str


class ProjectCreate(APIModel):
    plan: ProjectPlan
    job: JobRef | None = None


class ProjectUpdate(APIModel):
    status: ProjectStatus | None = None
    steps_done: list[Annotated[int, Field(ge=0, le=50)]] | None = None
    notes: Annotated[str, Field(max_length=4000)] | None = None


class ProjectItem(APIModel):
    id: UUID
    title: str
    plan: ProjectPlan
    status: ProjectStatus
    steps_done: list[int]
    notes: str | None
    job_id: UUID | None = None
    origin: JobOrigin | None = None
    created_at: Timestamp
    updated_at: Timestamp


class InterviewRequest(CopilotRequest):
    stage: Literal["screening", "technical", "behavioral", "final"] | None = None


class InterviewPrep(APIModel):
    """Module F. Based on the role, the posting and the résumé; never on a company's private process."""

    technical: list[str]
    behavioral: list[str]
    project_discussion: list[str]
    questions_to_ask: list[str]
    generator: Generator
    note: str


class PracticeAnswer(CopilotRequest):
    question: Annotated[str, Field(min_length=3, max_length=500)]
    answer: Annotated[str, Field(min_length=1, max_length=4000)]


class PracticeFeedback(APIModel):
    points: list[str]
    generator: Generator
