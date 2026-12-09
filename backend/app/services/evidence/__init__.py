"""Evidence: what a résumé shows, where, and how strongly, against job-related requirements.

    skills.py     the skills Hirvello recognises by name and alias, and their families (for equivalents)
    job_text.py   a job description's requirements, preferred qualifications and skills
    resume.py     a résumé's sections, entries, date ranges and lines, with their positions
    matcher.py    evidence for each criterion, with the context it was used in
    timeline.py   experience periods without double counting, and date uncertainty
    conflicts.py  inconsistencies worth a clarifying question (never an accusation)
    verify.py     claim-by-claim checks of AI findings against the source text

Everything here is deterministic and works without an AI provider. Nothing here scores, ranks or decides.
"""
