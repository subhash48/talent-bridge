"""Domain enums shared by the models, the API schemas and the services.

Values match the Postgres enum types in supabase/migrations and the frontend's types/*.ts.
"""

from enum import StrEnum


class UserRole(StrEnum):
    RECRUITER = "recruiter"
    CANDIDATE = "candidate"
    ADMIN = "admin"


# Roles that may use the recruiter workspace.
STAFF_ROLES: frozenset[UserRole] = frozenset({UserRole.RECRUITER, UserRole.ADMIN})


class WorkspaceMode(StrEnum):
    """How an employer hires (migration 019). The same data and services either way; only the interface
    and its vocabulary change."""

    FULL = "full"  # a recruiting team: the whole workspace (Today, pipeline, SLA rules, analytics)
    SIMPLE = "simple"  # Simple Hire, for small businesses: post jobs, see applicants, contact them


class CompanyStatus(StrEnum):
    """Where a workspace stands with Hirvello (migration 029). Only an active one opens; the others keep their data
    and their people, and say why they're closed. Set by a Hirvello platform admin, never by the workspace."""

    PENDING = "pending"  # a recruiting organization Hirvello is still verifying
    ACTIVE = "active"
    SUSPENDED = "suspended"  # closed by Hirvello, e.g. for abuse or an unpaid account; can be reopened
    REJECTED = "rejected"  # Hirvello decided not to onboard this organization


class Weekday(StrEnum):
    """A day of the week, as a job's work days and an applicant's availability are stored (migration 020)."""

    MONDAY = "monday"
    TUESDAY = "tuesday"
    WEDNESDAY = "wednesday"
    THURSDAY = "thursday"
    FRIDAY = "friday"
    SATURDAY = "saturday"
    SUNDAY = "sunday"

    @property
    def label(self) -> str:
        return self.value.capitalize()


WEEKEND: tuple[Weekday, ...] = (Weekday.SATURDAY, Weekday.SUNDAY)


class JobStatus(StrEnum):
    DRAFT = "draft"
    OPEN = "open"
    CLOSED = "closed"


class JobSource(StrEnum):
    """Who posted a job, from the employer's workspace when it was posted (migration 022). Kept as it was
    even if the workspace later switches mode, so a job never moves between the job board's tabs."""

    RECRUITER = "recruiter"  # a full recruiting workspace
    SMALL_BUSINESS = "small_business"  # Simple Hire

    @classmethod
    def for_mode(cls, mode: WorkspaceMode) -> "JobSource":
        return cls.SMALL_BUSINESS if mode == WorkspaceMode.SIMPLE else cls.RECRUITER


class WorkArrangement(StrEnum):
    """Where the work happens (migration 022). The careers pages show the label."""

    ONSITE = "onsite"
    HYBRID = "hybrid"
    REMOTE = "remote"

    @property
    def label(self) -> str:
        return {"onsite": "On-site", "hybrid": "Hybrid", "remote": "Remote"}[self.value]

    @classmethod
    def from_label(cls, label: str | None) -> "WorkArrangement | None":
        """The arrangement for a label ("On-site"), or None."""
        return next((member for member in cls if member.label == label), None)

    @classmethod
    def mentioned_in(cls, location: str | None) -> "WorkArrangement | None":
        """The arrangement a free-text location names ("London, UK · Hybrid"), as migration 022 read the
        jobs that existed before the column did. Remote wins over hybrid, and hybrid over on-site."""
        text = (location or "").lower()
        if "remote" in text:
            return cls.REMOTE
        if "hybrid" in text:
            return cls.HYBRID
        if any(word in text for word in ("on-site", "onsite", "in office")):
            return cls.ONSITE
        return None


class SalaryPeriod(StrEnum):
    """What a job's salary numbers are per (migration 022)."""

    YEAR = "year"
    MONTH = "month"
    HOUR = "hour"

    @property
    def per_year(self) -> int:
        """How many of these make a year, to compare pay given per hour, month or year (40 hours a week)."""
        return {"year": 1, "month": 12, "hour": 2080}[self.value]


class JobVisibility(StrEnum):
    """Whether an open job is on the Hirvello job board (migration 022). A private job is never listed and
    takes no applications from the board; the employer still works with its candidates in their workspace."""

    PUBLIC = "public"
    PRIVATE = "private"


class FeedProvider(StrEnum):
    """Public job feeds Hirvello can collect from (migration 024), each as documented by its provider."""

    GREENHOUSE = "greenhouse"  # Job Board API: boards-api.greenhouse.io/v1/boards/{board}/jobs
    LEVER = "lever"  # Postings API: api.lever.co/v0/postings/{site}
    ASHBY = "ashby"  # Job Posting API: api.ashbyhq.com/posting-api/job-board/{board}

    @property
    def label(self) -> str:
        return {"greenhouse": "Greenhouse", "lever": "Lever", "ashby": "Ashby"}[self.value]


class FeedRegion(StrEnum):
    GLOBAL = "global"
    EU = "eu"  # Lever's EU instance (api.eu.lever.co)


class PermissionBasis(StrEnum):
    """Why Hirvello may list a feed's jobs. Public access alone is never a basis."""

    EMPLOYER_AUTHORIZED = "employer_authorized"  # the employer agreed in writing; permission_note says who and when
    OWN_COMPANY = "own_company"  # the feed is the deployment's own company's


class ApplicationStage(StrEnum):
    SOURCED = "sourced"
    SCREENING = "screening"
    INTERVIEW = "interview"
    OFFER = "offer"
    HIRED = "hired"
    REJECTED = "rejected"

    @property
    def label(self) -> str:
        return self.value.capitalize()


class InterviewType(StrEnum):
    VIDEO = "video"
    PHONE = "phone"
    ONSITE = "onsite"


class InterviewStatus(StrEnum):
    SCHEDULED = "scheduled"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class SenderType(StrEnum):
    CANDIDATE = "candidate"
    RECRUITER = "recruiter"
    SYSTEM = "system"
    AI = "ai"


class ActivityType(StrEnum):
    """What happened on an application. Stored as text, so new types need no migration."""

    APPLICATION_CREATED = "application_created"
    STAGE_CHANGED = "stage_changed"
    APPLICATION_ARCHIVED = "application_archived"
    APPLICATION_RESTORED = "application_restored"
    ONBOARDING_STARTED = "onboarding_started"
    INTERVIEW_SCHEDULED = "interview_scheduled"
    INTERVIEW_CONFIRMED = "interview_confirmed"
    INTERVIEW_RESCHEDULE_REQUESTED = "interview_reschedule_requested"
    INTERVIEW_COMPLETED = "interview_completed"
    INTERVIEW_CANCELLED = "interview_cancelled"
    MESSAGE_SENT = "message_sent"  # recruiter to candidate
    MESSAGE_RECEIVED = "message_received"  # candidate to recruiter
    RESUME_VIEWED = "resume_viewed"
    DOCUMENT_SHARED = "document_shared"
    PREP_VIEWED = "prep_viewed"
    QUESTION_ASKED = "question_asked"
    ASSESSMENT_SENT = "assessment_sent"
    ASSESSMENT_COMPLETED = "assessment_completed"
    OFFER_SENT = "offer_sent"
    OFFER_VIEWED = "offer_viewed"
    OFFER_ACCEPTED = "offer_accepted"
    PROFILE_UPDATED = "profile_updated"  # the candidate edited their contact details
    AI_ANALYSIS_GENERATED = "ai_analysis_generated"
    # Ashby archived the application for a reason other than rejection (withdrawn, other). Rejections
    # are a stage change to rejected instead.
    APPLICATION_CLOSED = "application_closed"
    PORTAL_INVITED = "portal_invited"  # internal: the candidate portal invitation went out
    # Internal: a recruiter let the candidate write to the hiring team about the application, or stopped it.
    MESSAGING_ENABLED = "candidate_messaging_enabled"
    MESSAGING_DISABLED = "candidate_messaging_disabled"
    # Internal: someone in the hiring team looked at the contact details the applicant gave.
    CONTACT_DETAILS_VIEWED = "contact_details_viewed"


class ApplicationBucket(StrEnum):
    """Where an application sits in the candidate portal. Derived from the stage, never stored."""

    ACTIVE = "active"
    INACTIVE = "inactive"  # withdrawn, hired, or the role closed
    NO_LONGER_CONSIDERED = "no_longer_considered"  # rejected or another non-selection


class PortalAccountStatus(StrEnum):
    """The candidate's portal sign-in. Stored as text (migration 011)."""

    NOT_REQUIRED = "not_required"  # added in Hirvello; nobody asked for portal access
    PENDING_INVITATION = "pending_invitation"  # should be invited; not sent yet (or invites aren't configured)
    INVITED = "invited"  # an account exists or an invitation went out; not signed in yet
    ACTIVE = "active"  # signed in to the portal at least once
    INVITE_FAILED = "invite_failed"  # the last attempt failed; retryable


class MessageKind(StrEnum):
    """What the candidate said their message is, chosen in the portal. Never inferred from content."""

    MESSAGE = "message"
    THANK_YOU = "thank_you"
    FOLLOW_UP = "follow_up"
    QUESTION = "question"


class DemoPostingStatus(StrEnum):
    """A demo job's posting on the development-only careers site (migration 013). Separate from the
    job's own status (JobStatus), which is the ATS's: unpublishing takes a posting off the site but
    leaves the job open for the candidates who already applied."""

    DRAFT = "draft"  # not on the careers site: never published, or unpublished
    PUBLISHED = "published"  # listed on /demo/careers and taking applications
    CLOSED = "closed"  # the job closed: not listed and no new applications; existing ones stay


class DemoApplicationStatus(StrEnum):
    """An application made on the demo careers site (migration 013). Recruiters see it only once it
    is submitted, which needs the applicant to prove they own the email."""

    AWAITING_ACTIVATION = "awaiting_activation"  # invited to the portal; submitted when they accept
    AWAITING_SIGN_IN = "awaiting_sign_in"  # they already have an account; submitted when they sign in
    SUBMITTED = "submitted"  # delivered through the Ashby simulator: the candidate and application exist


# Voluntary demographic information (migration 014). Every question is optional: unanswered is null,
# and each has its own "prefer not to say". Stored apart from the candidate record and only ever
# reported in aggregate (services/demographics.py); never used in any hiring decision.


class Region(StrEnum):
    UNITED_STATES = "united_states"
    INDIA = "india"
    UNITED_KINGDOM = "united_kingdom"
    CANADA = "canada"
    GERMANY = "germany"
    OTHER = "other"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class RaceEthnicity(StrEnum):
    AMERICAN_INDIAN_ALASKA_NATIVE = "american_indian_alaska_native"  # migration 034
    ASIAN = "asian"
    BLACK = "black"
    HISPANIC_LATINO = "hispanic_latino"
    MIDDLE_EASTERN_NORTH_AFRICAN = "middle_eastern_north_african"
    NATIVE_HAWAIIAN_PACIFIC_ISLANDER = "native_hawaiian_pacific_islander"  # migration 034
    WHITE = "white"
    MULTIRACIAL = "multiracial"
    ANOTHER_IDENTITY = "another_identity"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class DisabilityStatus(StrEnum):
    YES = "yes"
    NO = "no"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class Gender(StrEnum):
    """Voluntary self-identification on a video application (migration 034)."""

    FEMALE = "female"
    MALE = "male"
    NON_BINARY = "non_binary"
    ANOTHER_IDENTITY = "another_identity"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class VeteranStatus(StrEnum):
    """Voluntary self-identification on a video application (migration 034)."""

    PROTECTED_VETERAN = "protected_veteran"
    NOT_PROTECTED_VETERAN = "not_protected_veteran"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class SexualOrientation(StrEnum):
    STRAIGHT = "straight"
    GAY = "gay"
    LESBIAN = "lesbian"
    BISEXUAL = "bisexual"
    ASEXUAL = "asexual"
    QUEER = "queer"
    ANOTHER_IDENTITY = "another_identity"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class ContactTopic(StrEnum):
    """What a message sent with the website's contact form is about (migration 021)."""

    PRODUCT = "product"
    PILOT = "pilot"  # a pilot or design partnership
    SUPPORT = "support"
    PARTNERSHIPS = "partnerships"
    GENERAL = "general"


class AssistantInputType(StrEnum):
    TEXT = "text"
    VOICE = "voice"  # transcribed speech; the recording itself is never kept


class AssistantActionStatus(StrEnum):
    """One request to the recruiter assistant (migration 014)."""

    PROCESSING = "processing"  # being understood and planned
    ANSWERED = "answered"  # a question or a draft: nothing changed anywhere
    NEEDS_CLARIFICATION = "needs_clarification"  # e.g. two candidates matched the name
    PROPOSED = "proposed"  # an external action waiting for the recruiter's confirmation
    EXECUTING = "executing"  # confirmed, running
    COMPLETED = "completed"  # done: a message sent, a job drafted, edited or published
    FAILED = "failed"  # the action was attempted and failed; nothing pretends otherwise
    CANCELLED = "cancelled"  # a proposal the recruiter dismissed


class CommunicationRuleKey(StrEnum):
    """The communication SLA rules (services/communication/rules.py), in the order they're checked.
    Stored as text (migration 015)."""

    STAGE_UPDATE = "stage_update"  # the stage changed and the candidate hasn't been told
    UNANSWERED_QUESTION = "unanswered_question"  # the candidate's message has no reply
    POST_INTERVIEW = "post_interview"  # an interview happened and no follow-up was sent
    INTERVIEW_UNCONFIRMED = "interview_unconfirmed"  # an interview is close and the candidate hasn't confirmed
    NO_RECENT_UPDATE = "no_recent_update"  # an active application has had no update for a while


# Why a draft was written: a rule, or the recruiter asked.
MANUAL_DRAFT = "manual"


class CommunicationStatus(StrEnum):
    """Where one application stands on communication. Derived, never stored."""

    NEEDS_ATTENTION = "needs_attention"  # a rule's threshold has passed
    DUE_SOON = "due_soon"  # a rule will need attention within a day
    ON_TRACK = "on_track"
    CLOSED = "closed"  # hired, rejected or archived, with nothing outstanding


class DraftStatus(StrEnum):
    DRAFTED = "drafted"  # waiting for the recruiter: edit, then send or discard
    SENT = "sent"
    DISCARDED = "discarded"


class EmailStatus(StrEnum):
    """How a recruiter's message went out by email. The candidate portal always gets it."""

    PENDING = "pending"  # in the portal; the email is on its way
    SENT = "sent"  # the email provider accepted it
    FAILED = "failed"
    NOT_CONFIGURED = "not_configured"  # no email provider: portal only


class WebhookEventStatus(StrEnum):
    PROCESSING = "processing"
    PROCESSED = "processed"
    IGNORED = "ignored"  # an action we don't handle, or an update older than what we have
    FAILED = "failed"  # retried when Ashby redelivers it


class ResumePurpose(StrEnum):
    """Why a résumé is kept (migration 025)."""

    APPLICATION = "application"  # sent with an application: that employer may open it
    LIBRARY = "library"  # in the candidate's own library for the Career Copilot: no employer ever sees it


class CopilotDocumentKind(StrEnum):
    OUTREACH_EMAIL = "outreach_email"
    LINKEDIN_NOTE = "linkedin_note"
    FOLLOW_UP = "follow_up"
    COVER_LETTER = "cover_letter"
    INTRODUCTION = "introduction"

    @property
    def label(self) -> str:
        return {
            "outreach_email": "Recruiter outreach email",
            "linkedin_note": "LinkedIn connection note",
            "follow_up": "Follow-up email",
            "cover_letter": "Cover letter",
            "introduction": "Short introduction",
        }[self.value]


class ProjectStatus(StrEnum):
    SAVED = "saved"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"  # only ever set by the candidate


class TrackedStatus(StrEnum):
    """Where an application the candidate tracks themselves stands, in their own words."""

    PLANNING = "planning"
    APPLIED = "applied"
    INTERVIEWING = "interviewing"
    OFFER = "offer"
    CLOSED = "closed"
