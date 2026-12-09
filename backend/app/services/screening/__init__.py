"""Evidence-first screening in the recruiter workspace (Hirvello ATS).

    criteria.py   each job's approved criteria, versioned with reasons (rule 12)
    runner.py     one screening of one application: evidence per criterion, AI suggestions verified claim by
                  claim, the versions and sources recorded (rules 1 to 8, 10, 13, 15)
    queue.py      the job's applicants, filtered and explained; sizes 5, 10 and 20; no ranking by default
    review.py     overrides, notes and decisions; questions to candidates; their corrections; assignment,
                  flags, blind review and audited reveals (rules 9, 11, 14, 15)
    redaction.py  identity-neutral review, enforced by the server (rule 11)
    candidate.py  what a candidate sees of it, and how they answer and correct (rules 9, 14)

The fifteen rules, and which are configurable, are listed for recruiters at GET /screening/rules.
"""
