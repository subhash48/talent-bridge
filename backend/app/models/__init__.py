"""Every table, imported here so Base.metadata is complete wherever models are used."""

from app.models.activity import CandidateActivity
from app.models.ai_analysis import AIAnalysis
from app.models.application import Application, CandidateStageHistory
from app.models.assistant import AssistantAction
from app.models.audit import AIGeneration, AuditEvent
from app.models.base import Base
from app.models.candidate import Candidate
from app.models.communication import CommunicationDraft, CommunicationRule, MessageDelivery
from app.models.company import Company
from app.models.contact import ContactRequest
from app.models.demo import DemoApplication, DemoJobPosting, DemoResume
from app.models.demographics import CandidateDemographics, DemoApplicationDemographics
from app.models.engagement import CandidateEngagementEvent, PortalSession
from app.models.integration import AshbySyncState, AshbyWebhookEvent
from app.models.interview import Interview
from app.models.job import Job
from app.models.job_source import ExternalJob, JobSource
from app.models.message import Message
from app.models.resume import CandidateResume
from app.models.user import User

__all__ = [
    "AIAnalysis",
    "AIGeneration",
    "Application",
    "AshbySyncState",
    "AshbyWebhookEvent",
    "AssistantAction",
    "AuditEvent",
    "Base",
    "Candidate",
    "CandidateActivity",
    "CandidateDemographics",
    "CandidateEngagementEvent",
    "CandidateResume",
    "CandidateStageHistory",
    "CommunicationDraft",
    "CommunicationRule",
    "Company",
    "ContactRequest",
    "DemoApplication",
    "DemoApplicationDemographics",
    "DemoJobPosting",
    "DemoResume",
    "ExternalJob",
    "Interview",
    "Job",
    "JobSource",
    "Message",
    "MessageDelivery",
    "PortalSession",
    "User",
]
