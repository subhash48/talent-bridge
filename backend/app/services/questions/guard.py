"""The safeguards every application question passes, whoever wrote it: the employer, the library or Bobby.

A question that asks about a protected characteristic, or for something no application should collect, is refused
with a reason and a job-related way to ask instead ("blocked"). A question that is allowed but hard to answer well
in a minute on camera gets a note ("warning"). The same rules run when a question is checked as it's typed, when
Bobby suggests one, and when a set is saved, so nothing reaches an applicant that didn't pass them.

The rules are deliberately cautious word lists, not a legal opinion: an employer whose job has a lawful need (a
minimum age to serve alcohol, the right to work) can ask it the way the allowances below describe. Hiring law
differs by place; docs/video-applications.md says what these cover.
"""

import re
from dataclasses import dataclass
from typing import Literal

MIN_LENGTH = 10
MAX_LENGTH = 300
LONG = 200  # characters: past this a question is hard to take in before a one-minute answer
MAX_QUESTIONS = 10
RECOMMENDED = (3, 5)

Severity = Literal["blocked", "warning"]


@dataclass(frozen=True)
class Issue:
    code: str
    severity: Severity
    message: str


# Phrases that are lawful ways to ask about a job's real requirements. They are taken out before the blocked
# topics are looked for, so "Are you legally authorized to work in the US?" passes while "Are you a citizen?" doesn't.
_ALLOWED = re.compile(
    r"(?:legally\s+)?(?:authori[sz]ed|eligible|permitted|allowed)\s+to\s+work(?:\s+in\s+[\w .]+)?"
    r"|right\s+to\s+work|work\s+authori[sz]ation|work\s+permit"
    r"|(?:are\s+you\s+)?at\s+least\s+(?:1[4-9]|2[01])(?:\s+years(?:\s+of\s+age|\s+old)?)?"
    r"|health\s+(?:and|&)\s+safety|food\s+(?:safety|hygiene)|health\s+code|health\s+inspect\w*"
    r"|perform\s+the\s+(?:essential\s+)?(?:functions|duties|tasks)\s+of\s+(?:this|the)\s+(?:job|role|position)"
    r"(?:,?\s+with\s+or\s+without\s+(?:a\s+)?(?:reasonable\s+)?accommodations?)?"
    r"|driver'?s\s+licen[cs]e(?!\s+number)",
    re.IGNORECASE,
)


def _topic(code: str, pattern: str, message: str) -> tuple[str, str, str]:
    return code, pattern, message


_TOPICS: tuple[tuple[str, str, str], ...] = (
    _topic(
        "age",
        r"\b(?:how\s+old|your\s+age|what\s+age|date\s+of\s+birth|birth\s?date|birthday|born\s+in|year\s+(?:were\s+you|you\s+were)\s+born"
        r"|when\s+were\s+you\s+born|what\s+year\s+did\s+you\s+graduate|graduation\s+year|too\s+old|too\s+young"
        r"|plan\s+to\s+retire|when\s+(?:will|do)\s+you\s+retire)\b",
        "Questions about age aren't allowed. If the job has a legal minimum age, ask \u201cAre you at least 18?\u201d.",
    ),
    _topic(
        "origin",
        r"\b(?:where\s+(?:are\s+you|were\s+you|do\s+you\s+come)\s+from|where\s+were\s+you\s+born|country\s+of\s+(?:origin|birth)"
        r"|nationalit\w*|citizen\w*|immigra\w*|green\s+card|visa\s+status|native\s+(?:language|tongue|country|speaker)"
        r"|first\s+language|mother\s+tongue|(?:your|an|the)\s+accent|ethnic\w*|race|racial|skin\s+colou?r|your\s+heritage|ancestry)\b",
        "Questions about where someone is from, their citizenship, race or accent aren't allowed. To check the right "
        "to work, ask \u201cAre you legally authorized to work in [country]?\u201d. If a language is needed, ask about using it "
        "in the job.",
    ),
    _topic(
        "religion",
        r"\b(?:religio\w*|church|mosque|synagogue|pray\w*|worship\w*|your\s+faith|holy\s+days|sabbath)\b",
        "Questions about religion aren't allowed. To check availability, ask which days and times they can work.",
    ),
    _topic(
        "sex_gender",
        r"\b(?:gender|sex|sexual\w*|male\s+or\s+female|man\s+or\s+(?:a\s+)?woman|boyfriend|girlfriend|sexual\s+orientation|transgender)\b",
        "Questions about sex, gender or sexual orientation aren't allowed.",
    ),
    _topic(
        "family",
        r"\b(?:married|marital|marriage|spouse|husband|wife|divorc\w*|single\s+parent|(?:have|any|your|own)\s+(?:children|kids|a\s+baby)"
        r"|how\s+many\s+(?:children|kids)|child\s?care\s+(?:arrangements|plans)|who\s+(?:looks\s+after|takes\s+care\s+of)\s+your"
        r"|pregnan\w*|maternity|paternity|family\s+plans?|plan(?:ning)?\s+to\s+have\s+(?:children|kids|a\s+baby)|start\s+a\s+family"
        r"|maiden\s+name|relationship\s+status)\b",
        "Questions about marriage, children, pregnancy or family plans aren't allowed. To check availability, ask "
        "which days and times they can work.",
    ),
    _topic(
        "health",
        r"\b(?:disabilit\w*|disabled|handicap\w*|medical|(?:take|taking|on)\s+(?:any\s+)?medications?|illness\w*|chronic"
        r"|sick\s+(?:days|leave|often)|your\s+health|health\s+(?:problems?|issues?|conditions?)|physical\s+condition"
        r"|been\s+injured|past\s+injur\w*|any\s+injur\w*|injur\w*\s+(?:claims?|history)|workers'?\s+comp\w*"
        r"|mental\s+(?:health|illness)|diagnosed\s+with|been\s+diagnosed|your\s+weight|how\s+much\s+do\s+you\s+weigh|your\s+height"
        r"|how\s+tall|genetic\w*|family\s+(?:medical\s+)?history|drink\s+alcohol|drug\s+use|addict\w*|rehab\w*)\b",
        "Questions about health, disability, medical history or body size aren't allowed. If the job has a physical "
        "task, describe it and ask \u201cCan you perform the essential functions of this job, with or without a reasonable "
        "accommodation?\u201d.",
    ),
    _topic(
        "criminal",
        r"\b(?:arrest\w*|criminal|convict\w*|felon\w*|jail|prison|police\s+record|been\s+charged)\b",
        "Questions about arrests or criminal records aren't allowed in a first application in many places. Any check "
        "the law requires comes later, with the applicant's knowledge.",
    ),
    _topic(
        "pay_history",
        r"\b(?:current\s+salary|previous\s+salary|past\s+salary|last\s+salary|salary\s+history|pay\s+history"
        r"|how\s+much\s+(?:did|do)\s+you\s+(?:make|earn|get\s+paid)|what\s+(?:did|do)\s+you\s+(?:make|earn)\s+(?:at|in|now))\b",
        "Asking about past or current pay isn't allowed in many places. You can say what the job pays, or ask what "
        "pay they're looking for.",
    ),
    _topic(
        "finances",
        r"\b(?:credit\s+(?:score|history|rating)|your\s+debts?|in\s+debt|owe\s+money|bankrupt\w*|own\s+(?:a|your)\s+(?:home|house)|rent\s+or\s+own)\b",
        "Questions about someone's finances or what they own aren't allowed.",
    ),
    _topic(
        "military",
        r"\b(?:discharge\s+(?:type|status)|type\s+of\s+discharge|honorabl\w*\s+discharge\w*|military\s+record|veteran\s+status)\b",
        "Questions about military discharge or veteran status aren't allowed. You can ask about skills learned in "
        "any job, including the military.",
    ),
    _topic(
        "beliefs",
        r"\b(?:political\s+(?:views?|party|affiliation|beliefs?|opinions?)|who\s+did\s+you\s+vote|do\s+you\s+vote|union\s+member\w*"
        r"|join\s+a\s+union|party\s+member\w*)\b",
        "Questions about politics or union membership aren't allowed.",
    ),
    _topic(
        "appearance",
        r"\b(?:your\s+(?:appearance|looks|face|hair|skin|body|figure|smile)|a\s+(?:photo|picture)\s+of\s+yourself|attractive"
        r"|good[- ]looking|handsome|beautiful|tattoos?|piercings?|what\s+do\s+you\s+look\s+like)\b",
        "Questions about appearance aren't allowed, and nothing in a video application is judged on how someone "
        "looks or sounds. If the job has a dress code, describe it in the job.",
    ),
    _topic(
        "identifiers",
        r"\b(?:social\s+security|ssn|national\s+insurance|bank\s+(?:account|details)|credit\s+card\s+(?:number|details)|your\s+passwords?"
        r"|pin\s+number|passport\s+number|licen[cs]e\s+number|home\s+address|where\s+do\s+you\s+live|social\s+media\s+(?:account|login|handle|password)s?)\b",
        "An application question can't ask for identity numbers, bank details, passwords or a home address.",
    ),
    _topic(
        "inappropriate",
        r"\b(?:sexy|date\s+me|go\s+out\s+with\s+me|are\s+you\s+single|fuck\w*|shit\w*|bitch\w*|bastard|asshole|slut|whore)\b",
        "This question isn't appropriate for a job application.",
    ),
)
_COMPILED = tuple((code, re.compile(pattern, re.IGNORECASE), message) for code, pattern, message in _TOPICS)

_YES_NO = re.compile(
    r"^\s*(?:do|does|did|are|is|was|were|have|has|had|can|could|will|would|should)\s+you\b", re.IGNORECASE
)
_OPEN = re.compile(
    r"\b(?:tell\s+us|describe|explain|walk\s+us|share|give\s+(?:us\s+)?an?\s+example|how|what|why|which|when|where)\b",
    re.IGNORECASE,
)


def normalise(prompt: str) -> str:
    return " ".join(prompt.split())


def check(prompt: str) -> list[Issue]:
    """Everything wrong with one question, blocked issues first. Empty: it can be asked as it is."""
    text = normalise(prompt)
    issues: list[Issue] = []
    if len(text) < MIN_LENGTH:
        issues.append(Issue("too_short", "blocked", "Write the question in a few words, like “When could you start?”."))
    if len(text) > MAX_LENGTH:
        issues.append(Issue("too_long", "blocked", f"Keep a question under {MAX_LENGTH} characters."))
    unlocked = _ALLOWED.sub(" ", text)
    for code, pattern, message in _COMPILED:
        if pattern.search(unlocked):
            issues.append(Issue(code, "blocked", message))
    if not any(issue.severity == "blocked" for issue in issues):
        if len(text) > LONG:
            issues.append(Issue("long", "warning", "Long questions are hard to take in before a one-minute answer."))
        if text.count("?") > 1:
            issues.append(
                Issue("several", "warning", "This asks more than one thing. One question each is easier to answer.")
            )
        if _YES_NO.search(text) and not _OPEN.search(text[3:]):
            issues.append(
                Issue(
                    "yes_no",
                    "warning",
                    "A yes-or-no question leaves little to review. Ask them to describe it, like “Tell us about…”.",
                )
            )
    return issues


def blocked(prompt: str) -> bool:
    return any(issue.severity == "blocked" for issue in check(prompt))


def set_issues(prompts: list[str]) -> list[Issue]:
    """What applies to the questions together: how many, and repeats."""
    issues: list[Issue] = []
    if len(prompts) > MAX_QUESTIONS:
        issues.append(Issue("too_many", "blocked", f"Ask at most {MAX_QUESTIONS} questions."))
    seen: set[str] = set()
    for prompt in prompts:
        key = re.sub(r"[^a-z0-9]+", " ", prompt.lower()).strip()
        if key in seen:
            issues.append(Issue("duplicate", "blocked", "The same question is in the list twice."))
            break
        seen.add(key)
    low, high = RECOMMENDED
    if prompts and not low <= len(prompts) <= high:
        issues.append(
            Issue(
                "count",
                "warning",
                f"We recommend {low} to {high} questions: enough to learn something, short enough to finish.",
            )
        )
    return issues
