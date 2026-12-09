"""The Career Copilot on every job page: a job seeker's assistant for one job and one of their own résumés.

    context.py    the job (on the board) and the résumé (the candidate's own), parsed and assessed
    analysis.py   A: what the résumé shows against each requirement, quoted
    contacts.py   B: only contact channels the employer published
    drafts.py     C: outreach, LinkedIn notes, follow-ups, cover letters, introductions; never sent by Hirvello
    gaps.py       D: requirements not (fully) shown, with curated official resources
    projects.py   E: portfolio project plans; never an achievement until built
    interview.py  F: practice questions and coaching; no scores, no claims about a company's process
    saved.py      the drafts and projects a candidate keeps

The tracker (G) is services/career.py. Nothing here reads another candidate's data or anything an employer keeps.
"""
