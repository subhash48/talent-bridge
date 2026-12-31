"""Every table, imported here so Base.metadata is complete wherever models are used."""

from app.models.activity import CandidateActivity
from app.models.ai_analysis import AIAnalysis
from app.models.ai_router import AIBudgetPeriod, AIModelEvaluation, AIProviderStatus, AIReservation
from app.models.application import Application, CandidateStageHistory
from app.models.assistant import AssistantAction
from app.models.audit import AIGeneration, AuditEvent
from app.models.base import Base
from app.models.billing import (
    AICreditPeriod,
    AICreditTransaction,
    BillingAccount,
    BillingEvent,
    BillingGrant,
    BillingHistory,
    BillingSubscription,
)
from app.models.candidate import Candidate
from app.models.career import CareerProject, CopilotDocument, JobAlert, JobView, SavedJob, TrackedApplication
from app.models.communication import CommunicationDraft, CommunicationRule, MessageDelivery
from app.models.company import Company
from app.models.contact import ContactRequest
from app.models.demo import DemoApplication, DemoJobPosting, DemoResume
from app.models.demographics import CandidateDemographics, DemoApplicationDemographics
from app.models.engagement import CandidateEngagementEvent, PortalSession
from app.models.evidence import ApplicationEvidence, EvidenceVerification, MediaAccessGrant
from app.models.gig import Gig, GigBlock, GigMessage, GigReport, GigResponse, SavedGig
from app.models.intake import ApplicationDraft, ApplicationMedia, ApplicationSubmission, CandidateCareerProfile
from app.models.integration import AshbySyncState, AshbyWebhookEvent
from app.models.interview import Interview
from app.models.invitation import WorkspaceInvitation
from app.models.job import Job
from app.models.job_source import ExternalJob, JobSource
from app.models.message import Message
from app.models.questions import JobQuestionSet
from app.models.resume import CandidateResume
from app.models.screening import (
    ClarificationRequest,
    EvidenceSubmission,
    ScreeningCriteriaVersion,
    ScreeningReview,
    ScreeningRun,
)
from app.models.user import User

__all__ = [
    "AIAnalysis",
    "AIBudgetPeriod",
    "AICreditPeriod",
    "AICreditTransaction",
    "AIGeneration",
    "AIModelEvaluation",
    "AIProviderStatus",
    "AIReservation",
    "Application",
    "ApplicationDraft",
    "ApplicationEvidence",
    "ApplicationMedia",
    "ApplicationSubmission",
    "AshbySyncState",
    "AshbyWebhookEvent",
    "AssistantAction",
    "AuditEvent",
    "Base",
    "BillingAccount",
    "BillingEvent",
    "BillingGrant",
    "BillingHistory",
    "BillingSubscription",
    "Candidate",
    "CandidateActivity",
    "CandidateCareerProfile",
    "CandidateDemographics",
    "CandidateEngagementEvent",
    "CandidateResume",
    "CandidateStageHistory",
    "CareerProject",
    "ClarificationRequest",
    "CommunicationDraft",
    "CommunicationRule",
    "Company",
    "ContactRequest",
    "CopilotDocument",
    "DemoApplication",
    "DemoApplicationDemographics",
    "DemoJobPosting",
    "DemoResume",
    "EvidenceSubmission",
    "EvidenceVerification",
    "ExternalJob",
    "Gig",
    "GigBlock",
    "GigMessage",
    "GigReport",
    "GigResponse",
    "Interview",
    "Job",
    "JobAlert",
    "JobQuestionSet",
    "JobSource",
    "JobView",
    "MediaAccessGrant",
    "Message",
    "MessageDelivery",
    "PortalSession",
    "SavedGig",
    "SavedJob",
    "ScreeningCriteriaVersion",
    "ScreeningReview",
    "ScreeningRun",
    "TrackedApplication",
    "User",
    "WorkspaceInvitation",
]
