"""Applying on video to an employer's own questions (migration 033): one short recording per question, each turned
into text, read into a structured answer the candidate checks, corrects and sends, then read as evidence by the
hiring team without watching anything.

It is built on the guided applications of migration 032 (services/intake): the same drafts (one per candidate and
job, `details["mode"] == "questions"`), private recordings uploaded in parts, model router, frozen submissions,
retention, and the gate on who may open a recording. Signed-in candidates and guests take the same path; a guest's
draft is opened by a token only their browser holds (guests.py).

    flow.py        the draft: starting, what the candidate sees, their edits, what's still missing
    guests.py      applying without an account
    recordings.py  one recording per question: announcing, completing, deleting, playing back
    reading.py     each answer to text, then to a structured answer, checked against what was said
    submit.py      freezing and sending
    evidence.py    what the hiring team reads: a status per question and per requirement, never a score
"""
