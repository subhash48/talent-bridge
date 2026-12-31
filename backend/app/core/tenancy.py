"""Workspaces: one employer's hiring data is never another's.

A company is a workspace (migration 019). Recruiters and admins hire for one company (users.company_id),
and every request to the recruiter API is scoped to it: core/dependencies.require_workspace calls
scope_to() on the request's database session before the route runs. From then on, every ORM query in
that session sees only the workspace's own rows, however it's written:

    jobs           the company's own
    applications   to those jobs
    candidates     people with an application to one of them (one person can apply to several
                   employers; each sees only its own applications and what the candidate shared there)
    everything kept per application: messages and their delivery, interviews, timeline, stage history,
    drafts, résumés sent with an application, portal sessions, submitted answers, their evidence,
    verifications and requests to open a recording
    companies      only its own; SLA rules, its own; invitations to join it, its own
    billing        its own billing account, subscription, grants, history, Stripe events and AI credits

A row of another workspace isn't there: a list leaves it out and an id answers 404, exactly as if it
didn't exist, so nothing says it does. The filter is added to the statement itself (with_loader_criteria),
including the relationship loads it starts, so code written without workspaces in mind is scoped too.

Bulk writes are filtered the same way: an UPDATE or DELETE statement reaches only the workspace's rows,
whatever its WHERE says. Other writes go through rows the scoped session loaded, and the routes that take
an id check it first (core/dependencies own_*). A lookup that must see across workspaces says so in the
statement: .execution_options(all_workspaces=True). That is for checks that reveal nothing about another
employer, such as whether an email already has a candidate account.

The candidate portal and the public careers site are never scoped: a candidate sees their own record,
across every employer they applied to, and nothing of anyone else's.
"""

import uuid

from sqlalchemy import and_, event, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria
from sqlalchemy.sql.base import ExecutableOption

from app.core.enums import ResumePurpose
from app.models import (
    AIAnalysis,
    AICreditPeriod,
    AICreditTransaction,
    Application,
    ApplicationDraft,
    ApplicationEvidence,
    ApplicationMedia,
    ApplicationSubmission,
    AssistantAction,
    AuditEvent,
    BillingAccount,
    BillingEvent,
    BillingGrant,
    BillingHistory,
    BillingSubscription,
    Candidate,
    CandidateActivity,
    CandidateCareerProfile,
    CandidateDemographics,
    CandidateEngagementEvent,
    CandidateResume,
    CandidateStageHistory,
    ClarificationRequest,
    CommunicationDraft,
    CommunicationRule,
    Company,
    DemoApplication,
    DemoJobPosting,
    DemoResume,
    EvidenceSubmission,
    EvidenceVerification,
    Interview,
    Job,
    JobQuestionSet,
    MediaAccessGrant,
    Message,
    MessageDelivery,
    PortalSession,
    ScreeningCriteriaVersion,
    ScreeningReview,
    ScreeningRun,
    User,
    WorkspaceInvitation,
)

SCOPE = "workspace_company_id"
ALL_WORKSPACES = "all_workspaces"

# Plain tables, not the mapped classes: a filter written with the classes would be filtered again itself.
_jobs = Job.__table__
_applications = Application.__table__
_messages = Message.__table__
_demo_applications = DemoApplication.__table__
_users = User.__table__
_billing_accounts = BillingAccount.__table__
# Everything kept per billing account (an account_id column): the workspace's own account only.
PER_BILLING_ACCOUNT = (
    BillingSubscription,
    BillingGrant,
    BillingHistory,
    BillingEvent,
    AICreditPeriod,
    AICreditTransaction,
)
# Every table kept per application (an application_id column), filtered the same way.
PER_APPLICATION = (
    Message,
    Interview,
    CandidateActivity,
    CandidateStageHistory,
    CommunicationDraft,
    AIAnalysis,
    PortalSession,
    ScreeningRun,
    ScreeningReview,
    ClarificationRequest,
    EvidenceSubmission,
    # Guided applications (migration 032). A recording still on a draft has no application yet, so no workspace
    # can load it; once submitted it is that employer's row, and opening it is services/intake/access.py's decision.
    ApplicationSubmission,
    ApplicationEvidence,
    EvidenceVerification,
    MediaAccessGrant,
    ApplicationMedia,
)


def scope_to(session: AsyncSession | Session, company_id: uuid.UUID) -> None:
    """Show this session only one workspace's rows, for the rest of its life."""
    session.info[SCOPE] = company_id


def scoped_company(session: AsyncSession | Session) -> uuid.UUID | None:
    """The workspace a session is scoped to, or None for an unscoped one (the portal, the careers site)."""
    value = session.info.get(SCOPE)
    return value if isinstance(value, uuid.UUID) else None


def criteria(company_id: uuid.UUID) -> list[ExecutableOption]:
    """The filters for one workspace: what each table may show."""
    job_ids = select(_jobs.c.id).where(_jobs.c.company_id == company_id)
    application_ids = select(_applications.c.id).where(_applications.c.job_id.in_(job_ids))
    candidate_ids = select(_applications.c.candidate_id).where(_applications.c.job_id.in_(job_ids))
    message_ids = select(_messages.c.id).where(_messages.c.application_id.in_(application_ids))
    demo_application_ids = select(_demo_applications.c.id).where(_demo_applications.c.job_id.in_(job_ids))
    staff_ids = select(_users.c.id).where(_users.c.company_id == company_id)
    options: list[ExecutableOption] = [
        with_loader_criteria(Company, Company.id == company_id, include_aliases=True),
        with_loader_criteria(Job, Job.company_id == company_id, include_aliases=True),
        with_loader_criteria(Application, Application.job_id.in_(job_ids), include_aliases=True),
        with_loader_criteria(Candidate, Candidate.id.in_(candidate_ids), include_aliases=True),
        with_loader_criteria(MessageDelivery, MessageDelivery.message_id.in_(message_ids), include_aliases=True),
        # A résumé sent with an application is that employer's; one on the person alone (added by hand
        # before résumés were kept per application) goes with the candidate. A résumé in the candidate's own
        # library (the Career Copilot's, migration 025) is never any employer's.
        with_loader_criteria(
            CandidateResume,
            or_(
                CandidateResume.application_id.in_(application_ids),
                and_(
                    CandidateResume.application_id.is_(None),
                    CandidateResume.purpose == ResumePurpose.APPLICATION,
                    CandidateResume.candidate_id.in_(candidate_ids),
                ),
            ),
            include_aliases=True,
        ),
        with_loader_criteria(
            CandidateEngagementEvent,
            or_(
                CandidateEngagementEvent.application_id.in_(application_ids),
                and_(
                    CandidateEngagementEvent.application_id.is_(None),
                    CandidateEngagementEvent.candidate_id.in_(candidate_ids),
                ),
            ),
            include_aliases=True,
        ),
        with_loader_criteria(CandidateDemographics, CandidateDemographics.candidate_id.in_(candidate_ids)),
        with_loader_criteria(CommunicationRule, CommunicationRule.company_id == company_id),
        # Invitations to join it: an admin who may invite their team sees and revokes only their own workspace's.
        with_loader_criteria(WorkspaceInvitation, WorkspaceInvitation.company_id == company_id),
        with_loader_criteria(AssistantAction, AssistantAction.recruiter_id.in_(staff_ids)),
        # The audit trail: this workspace's own events only, never a candidate's private ones (company_id null).
        with_loader_criteria(AuditEvent, AuditEvent.company_id == company_id),
        with_loader_criteria(DemoJobPosting, DemoJobPosting.job_id.in_(job_ids)),
        with_loader_criteria(ScreeningCriteriaVersion, ScreeningCriteriaVersion.job_id.in_(job_ids)),
        # The questions a job's applicants answer on video (migration 033): that job's employer's own.
        with_loader_criteria(JobQuestionSet, JobQuestionSet.job_id.in_(job_ids)),
        with_loader_criteria(DemoApplication, DemoApplication.job_id.in_(job_ids)),
        with_loader_criteria(DemoResume, DemoResume.demo_application_id.in_(demo_application_ids)),
        # An application in progress and a candidate's career profile are the candidate's alone: no workspace
        # session can load either, whatever the query says.
        with_loader_criteria(ApplicationDraft, false()),
        with_loader_criteria(CandidateCareerProfile, false()),
    ]
    options += [
        with_loader_criteria(model, model.application_id.in_(application_ids), include_aliases=True)
        for model in PER_APPLICATION
    ]
    # Billing (migration 030): the workspace's own account and what hangs off it. A candidate's account, or another
    # workspace's, isn't there.
    account_ids = select(_billing_accounts.c.id).where(_billing_accounts.c.company_id == company_id)
    options.append(with_loader_criteria(BillingAccount, BillingAccount.company_id == company_id))
    options += [with_loader_criteria(model, model.account_id.in_(account_ids)) for model in PER_BILLING_ACCOUNT]
    return options


@event.listens_for(Session, "do_orm_execute")
def _only_this_workspace(state: ORMExecuteState) -> None:
    company_id = scoped_company(state.session)
    if company_id is None or state.execution_options.get(ALL_WORKSPACES):
        return
    # Relationship and column loads inherit the filters of the statement that loaded their parents.
    reads = state.is_select and not state.is_column_load and not state.is_relationship_load
    if reads or state.is_update or state.is_delete:
        state.statement = state.statement.options(*criteria(company_id))
