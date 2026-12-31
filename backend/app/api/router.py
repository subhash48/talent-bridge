"""Every versioned route, mounted under /api/v1 by main.py, with the role each one requires.

Access is enforced here and in the backend only: hiding a page in the frontend protects nothing.
"""

from fastapi import APIRouter, Depends

from app.api import (
    accounts,
    activities,
    admin,
    admin_ai,
    ai,
    application_questions,
    applications,
    assistant,
    auth,
    billing,
    candidate,
    candidate_intake,
    candidate_screening,
    candidates,
    career,
    careers,
    communication,
    contact,
    copilot,
    dashboard,
    demo_careers,
    demo_jobs,
    demo_resumes,
    evidence,
    gigs,
    integrations,
    interviews,
    invitations,
    jobs,
    messages,
    portal_access,
    resumes,
    screening,
    video_apply,
    workspace,
)
from app.core.dependencies import require_candidate, require_demo_enabled, require_platform_admin, require_workspace

api_router = APIRouter()
# The recruiter workspace: recruiters and admins, each scoped to their own company's workspace.
for module in (
    candidates,
    portal_access,
    applications,
    communication,
    activities,
    interviews,
    jobs,
    messages,
    ai,
    dashboard,
    assistant,
    resumes,
    screening,
    evidence,
    application_questions,
    workspace,
):
    api_router.include_router(module.router, dependencies=[Depends(require_workspace)])
# The candidate portal: the signed-in candidate, scoped to their own record.
for module in (candidate, candidate_intake, candidate_screening, career, copilot, gigs):
    api_router.include_router(module.router, dependencies=[Depends(require_candidate)])
# Applying on video to an employer's questions: the signed-in candidate's routes, and the same for a guest (public,
# each draft opened by its own token; app/api/video_apply.py).
api_router.include_router(video_apply.candidate_router, dependencies=[Depends(require_candidate)])
api_router.include_router(video_apply.guest_router)
# Guarded route by route: /me is for anyone signed in; the Ashby webhook checks Ashby's signature
# and the other Ashby routes require staff of the company Ashby is connected for.
api_router.include_router(auth.router)
# Setting up an account: a valid sign-in, not yet linked to anything in Hirvello.
api_router.include_router(accounts.router)
# Invitation links: what one is for (public, by its secret token), and accepting it (a verified sign-in).
api_router.include_router(invitations.router)
# Hirvello's admin portal: platform admins only (users.is_platform_admin), never a workspace's own admin.
api_router.include_router(admin.router, dependencies=[Depends(require_platform_admin)])
# The model router's status page, connection test and dry-run simulator: platform admins only, and never a key.
api_router.include_router(admin_ai.router, dependencies=[Depends(require_platform_admin)])
# Plans and billing (app/billing): the candidate's own plan, the workspace's plan (every member sees it, its admins
# change it), Hirvello's billing administration, and, public, the plan catalog and Stripe's signed webhook.
api_router.include_router(billing.candidate, dependencies=[Depends(require_candidate)])
api_router.include_router(billing.workspace, dependencies=[Depends(require_workspace)])
api_router.include_router(billing.admin, dependencies=[Depends(require_platform_admin)])
api_router.include_router(billing.public)
# Hirvello's careers site and its website's contact form: public, no sign-in.
api_router.include_router(careers.router)
# Hirvello Gigs' public discovery; everything else about gigs is a signed-in candidate's (gigs.router above).
api_router.include_router(gigs.public)
api_router.include_router(contact.router)
api_router.include_router(integrations.router)
# Development only (ENABLE_ASHBY_DEMO=true, never in production). The flag is checked first, so
# elsewhere these answer 404 to everyone: demo jobs and résumés for recruiters, and the public demo
# careers site.
for module in (demo_jobs, demo_resumes):
    api_router.include_router(module.router, dependencies=[Depends(require_demo_enabled), Depends(require_workspace)])
api_router.include_router(demo_careers.router, dependencies=[Depends(require_demo_enabled)])
