"""Plain, deterministic reading of what a candidate said: where a quoted passage sits in its source, whether a
value is really supported by the source, who a sentence says did the work, and whether it claims a measured result.

Nothing here judges anyone or infers anything about a person. It answers four narrow questions about text, the same
way every time, so that what a model returns can be checked against the words it claims to rest on.
"""

import re
from dataclasses import dataclass

_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", " ": " "})
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
_WORD = re.compile(r"[a-z0-9][a-z0-9+#.'-]*", re.IGNORECASE)
_STOP = frozenset(
    re.findall(
        r"\w+",
        "a an and are as at be been but by for from had has have he her his i if in into is it its me my of on or our "
        "she so that the their them then there these they this to was we were which who will with you your",
    )
)
# "We", "our team": the sentence credits a group. Never read as a finding about the person: it only means the
# candidate's own part isn't stated yet.
_TEAM = re.compile(r"\b(?:we|we've|we'd|our|ours|us|the team|my team|the squad|the group)\b", re.IGNORECASE)
_FIRST_PERSON = re.compile(r"\bI\b(?!\s*(?:think|thought|believe|guess|suppose|mean|was\s+part|was\s+on)\b)")
_UNIT = (
    r"%|percent(?:age)?(?:\s+points?)?|x\b|ms\b|milliseconds?|s\b|secs?\b|seconds?|mins?\b|minutes?|hours?|hrs?\b|days?|weeks?|"
    r"months?|k\b|m\b|bn\b|million|billion|thousand|users?|customers?|requests?|rps\b|qps\b|tickets?|orders?|errors?|"
    r"incidents?|bugs?|pages?|points?|gb\b|mb\b|tb\b"
)
_FIGURE = r"\b(?!(?:19|20)\d{2}\b)\d"  # a number that isn't a year
_FROM_TO = rf"\bfrom\s+[^.;]{{0,40}}?{_FIGURE}[^.;]{{0,40}}?\bto\s+[^.;]{{0,20}}?{_FIGURE}"
_MULTIPLIED = r"\b(?:doubled|tripled|halved|quadrupled)\b"
_QUANTITY = rf"(?:[$€£]\s?\d)|(?:\d+(?:[.,]\d+)*\s?(?:{_UNIT}))"
_MEASURED = re.compile(rf"{_QUANTITY}|(?:{_FROM_TO})|(?:{_MULTIPLIED})", re.IGNORECASE)
# A result's size that needs no verb to be a result: a share, a multiple, a before and after.
_RESULT_SIZE = re.compile(rf"(?:\d\s?(?:%|percent|x\b))|(?:{_FROM_TO})|(?:{_MULTIPLIED})", re.IGNORECASE)
_CHANGE = re.compile(
    r"\b(?:reduc\w*|cut|cuts|cutting|lower\w*|decreas\w*|increas\w*|improv\w*|grew|grow\w*|rais\w*|rose|boost\w*|"
    r"sav\w*|drop\w*|fell|fall\w*|sped|speed\w*|faster|slower|shorten\w*|shrank|shrunk|gain\w*|lift\w*|"
    r"accelerat\w*|optimi[sz]\w*|generat\w*|earn\w*|eliminat\w*|went\s+(?:up|down))\b",
    re.IGNORECASE,
)
# A named way of measuring: what makes a sentence say how a result was measured and not only how big it was.
_METHOD = re.compile(
    r"\b(?:measur\w*|track\w*|benchmark\w*|monitor\w*|dashboards?|compar\w*|survey\w*|experiments?|a/b)\b",
    re.IGNORECASE,
)
_SENTENCE_END = re.compile(r"[.!?;](?=\s)\s*|\n+")
# "I am an expert in...", "I have 5 years of experience with...", "my strengths include...": what someone says they
# are or have. The shortest stretch from the opening to the word that makes the claim.
_SELF_DESCRIPTION = re.compile(
    r"\b(?:i\s+am|i'm|i\s+was|i\s+have\s+been|i've\s+been|i\s+consider\s+myself|i\s+see\s+myself|i\s+have|i've|i\s+had"
    r"|i\s+possess|i\s+bring|i\s+offer"
    r"|my\s+(?:skills?|strengths?|expertise|experience|background|knowledge))\b"
    # ...then, close by and before the clause turns ("who built", "and I led"), the word that makes the claim.
    r"(?:(?!\b(?:who|that|which|when|where|while|and|but|because|so)\b)[^.!?\n]){0,30}?"
    r"\b(?:experts?|expertise|specialists?|skilled|skills?|experienced|experience|proficien\w+|familiar\w*"
    r"|knowledge\w*|fluent|strong|strengths?|good|great|excellent|passionate|background|comfortable|well[- ]versed"
    r"|capable|competent|adept|master\w*|includes?|years?)\b"
    r"|\bi\s+(?:also\s+)?(?:know|understand)\b"  # "I know Kubernetes": knowing is the whole claim
    # The same with no subject, as someone might type it into a field: "Expert in Redis", "5 years of experience".
    r"|^\W*(?:(?:an?|the|very|highly|deeply|really)\s+)*(?:experts?|specialists?|skilled|experienced|proficient"
    r"|familiar|knowledgeable|fluent|strong|good|great|excellent|passionate|comfortable|well[- ]versed|capable"
    r"|competent|adept)\b"
    r"|^\W*\d+\+?\s+years?\b[^.!?\n]*?\bexperience\b",
    re.IGNORECASE,
)
# After "I": words for what someone is, has, knows or would like. Anything else after "I" is something they did.
_STATE = (
    r"am|have|had|know|knew|understand|understood|love|loved|like|liked|enjoy|enjoyed|can|could|would|will|want"
    r"|wanted|feel|felt|consider|possess|bring|offer|met|need|hope|wish|think|thought|believe|guess|suppose|mean"
)
_PARTICIPLE = (
    r"(?:\w+ed|\w+en|built|rebuilt|led|run|made|done|set|cut|kept|taught|won|sold|begun|brought|held|put|sent"
    r"|spent|got)"
)
_DID = re.compile(
    rf"\bI(?:'ve|\s+have|\s+had)\s+(?:\w+ly\s+)?{_PARTICIPLE}\b"  # "I have rebuilt", "I've recently shipped"
    rf"|\bI\s+(?:(?:also|then|personally|later|first|still|really|actually|just|even)\s+)*(?!(?:{_STATE})\b)[a-z]",
    re.IGNORECASE,
)
# A group as the one doing: "we shipped", "our team reduced", "the platform team built".
_GROUP_DID = re.compile(
    r"\b(?:we|we've|we'd|we're)\b|\b(?:the|my|our)\s+(?:[\w-]+\s+)?(?:team|squad|group|crew)\b", re.IGNORECASE
)
_SPLITS = re.compile(r"\s*(?:;|\.(?=\s)|,?\s+and\s+|,\s+(?:so|which|then)\s+)\s*", re.IGNORECASE)
_FINE_SPLITS = re.compile(
    r"\s*(?:;|\.(?=\s)|,?\s+and\s+|,\s+(?:(?:so|which|then)\s+)?|:\s+|\s+[-–—]\s+)\s*", re.IGNORECASE
)


def normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text.translate(_QUOTES)).strip().lower()


def _mapped(text: str) -> tuple[str, list[int]]:
    """The normalised text and, for each of its characters, where that character is in the original."""
    out: list[str] = []
    index: list[int] = []
    space = True  # swallow leading whitespace
    for position, character in enumerate(text.translate(_QUOTES)):
        if character.isspace():
            if not space:
                out.append(" ")
                index.append(position)
                space = True
            continue
        out.append(character.lower())
        index.append(position)
        space = False
    if out and out[-1] == " ":
        out.pop()
        index.pop()
    return "".join(out), index


@dataclass(frozen=True)
class Span:
    start: int
    end: int

    def of(self, text: str) -> str:
        return text[self.start : self.end]


def locate(quote: str, source: str, *, minimum: int = 8) -> Span | None:
    """Where `quote` sits in `source`, compared without regard to case, spacing or curly quotes, in the source's
    own offsets. None when it isn't there or is too short to mean anything. A final full stop a model added or
    dropped doesn't matter; a changed word does."""
    wanted = normalise(quote)
    if len(wanted) < minimum:
        return None
    haystack, index = _mapped(source)
    for candidate in (wanted, wanted.rstrip(".!?,;: ")):
        if len(candidate) < minimum:
            continue
        at = haystack.find(candidate)
        if at >= 0:
            return Span(index[at], index[at + len(candidate) - 1] + 1)
    return None


def numbers(text: str) -> list[str]:
    return [match.group(0).replace(",", "") for match in _NUMBER.finditer(text)]


def _stem(word: str) -> str:
    word = word.lower().strip("'.-")
    for ending in ("ing", "ed", "es", "s", "e"):
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            return word[: -len(ending)]
    return word


def content_words(text: str) -> list[str]:
    return [_stem(word) for word in _WORD.findall(text) if len(word) >= 3 and word.lower() not in _STOP]


def supported(value: str, source: str, *, threshold: float = 0.7) -> bool:
    """Whether a value a model produced is carried by the source: every number in it appears in the source, and
    at least `threshold` of its meaningful words do. A reworded sentence passes; an added fact doesn't."""
    if not value.strip():
        return False
    have = set(numbers(source))
    if any(number not in have for number in numbers(value)):
        return False
    words = content_words(value)
    if not words:
        return True
    known = set(content_words(source))
    return sum(1 for word in words if word in known) / len(words) >= threshold


def carried(
    value: str, source: str, *, threshold: float = 0.7, within: "Span | None" = None, reach: int = 2
) -> "Span | None":
    """Where the source carries a value a model produced: the first run of up to `reach` neighbouring sentences
    that has every number in the value and at least `threshold` of its meaningful words. None when no one place
    does: words picked from all over an answer don't add up to something the person said. `within`: only the
    sentences that touch that span."""
    if not value.strip():
        return None
    wanted, words = numbers(value), content_words(value)
    spans = sentences(source)
    if within is not None:
        spans = [span for span in spans if span.start < within.end and within.start < span.end]
    for size in range(1, reach + 1):
        for index in range(len(spans) - size + 1):
            window = Span(spans[index].start, spans[index + size - 1].end)
            passage = window.of(source)
            have = set(numbers(passage))
            if any(number not in have for number in wanted):
                continue
            known = set(content_words(passage))
            if not words or sum(1 for word in words if word in known) / len(words) >= threshold:
                return window
    return None


def self_description(passage: str) -> bool:
    """Whether a passage only says what someone is or has ("I am an expert in Redis", "I have five years of
    experience with SQL") and nothing they did. Said like that, a skill has been named, not shown."""
    rest, found = _SELF_DESCRIPTION.subn(" ", passage)
    # Whatever follows the claim is what the claim is about ("...in Redis, Python and Terraform"), however long.
    # Only something they did, said in the first person ("...when I rebuilt the billing system"), makes it
    # more; "...better than most people I have met" doesn't.
    return bool(found) and not _DID.search(rest)


def mentions(value: str, source: str) -> bool:
    """Whether a short value (an employer, a role, a tool, a date) is named in the source."""
    wanted = normalise(value)
    if not wanted:
        return False
    if any(number not in set(numbers(source)) for number in numbers(value)):
        return False
    haystack = normalise(source)
    if wanted in haystack:
        return True
    words = content_words(value)
    known = set(content_words(source))
    return bool(words) and all(word in known for word in words)


def team_language(text: str) -> bool:
    return bool(_TEAM.search(text))


def first_person(text: str) -> bool:
    return bool(_FIRST_PERSON.search(text))


def whose(passage: str) -> str:
    """Who a passage, taken as it stands, says did the work: "individual" (said in the first person: "I built"),
    "team" (a group is the one doing: "we shipped", "our team reduced"), "both", or "unknown" when it doesn't
    say. What someone is, has or knows ("I am an expert in Redis") isn't work they did, and a group's thing that
    was used ("with our load test") doesn't credit the group with the work."""
    own = bool(_DID.search(passage)) and not self_description(passage)
    group = bool(_GROUP_DID.search(passage))
    if own and group:
        return "both"
    return "individual" if own else "team" if group else "unknown"


def measured(text: str) -> bool:
    """Whether the text states a quantity: a number with a unit, an amount, a from-to change. A year isn't one."""
    return bool(_MEASURED.search(text))


def claims_result(text: str) -> bool:
    """Whether the text claims a result with a size: a share, a multiple or a before and after ("by 40%",
    "from 500 ms to 300 ms"), or a quantity in a sentence about a change ("saved 5 hours a week"). How long
    something took or how big it was ("for 3 months", "a team of 8") isn't a result."""
    return any(
        _RESULT_SIZE.search(part) or (_MEASURED.search(part) and _CHANGE.search(part))
        for part in (sentence.of(text) for sentence in sentences(text))
    )


def states_measurement(text: str) -> bool:
    """Whether the text says how a result was measured, and not only how big it was: a before and after, two or
    more quantities, or a named way of measuring. "Latency fell by 40%" doesn't; "median latency went from 500 ms
    to 300 ms" and "we compared p95 in Grafana" do."""
    if re.search(_FROM_TO, text, re.IGNORECASE) or _METHOD.search(text):
        return True
    return len(re.findall(_QUANTITY, text, re.IGNORECASE)) >= 2


def sentences(text: str) -> list[Span]:
    """The text cut at sentence ends and line breaks, as spans of the original."""
    spans: list[Span] = []
    start = 0
    for cut in _SENTENCE_END.finditer(text):
        if text[start : cut.start() + 1].strip():
            spans.append(Span(start, cut.start() + 1))
        start = cut.end()
    if text[start:].strip():
        spans.append(Span(start, len(text.rstrip())))
    return spans


def own_words(text: str) -> set[str]:
    """The meaningful words of the parts said in the first person. Within a sentence, "I" opens such a part and it
    runs until a clause credits a group instead: in "our team cut latency and I added caching", only "added
    caching" is the person's own; in "I designed and built it", all of it is."""
    words: set[str] = set()
    for sentence in sentences(text):
        own = False
        body = sentence.of(text)
        for clause in clauses(body):
            part = body[clause.start : clause.end]
            if first_person(part):
                own = True
            elif team_language(part):
                own = False
            if own:
                words.update(content_words(part))
    return words


def clauses(text: str, *, commas: bool = False) -> list[Span]:
    """The text cut at sentence ends, semicolons and joining words (and, when asked, at commas too), as spans of
    the original."""
    spans: list[Span] = []
    start = 0
    for cut in (_FINE_SPLITS if commas else _SPLITS).finditer(text):
        if cut.start() > start:
            spans.append(Span(start, cut.start()))
        start = cut.end()
    if start < len(text.rstrip(" .")):
        spans.append(Span(start, len(text.rstrip())))
    return [span for span in spans if span.of(text).strip(" .,;")]


def spoken_at(segments: list[dict[str, object]], start: int, end: int) -> tuple[int | None, int | None]:
    """When a character span of a transcript was said, in milliseconds from the start of the recording. The
    transcript's text is its segments joined by single spaces, so each segment's place in the text is known; with
    timed words ([text, start_ms, end_ms]), the answer is to the word."""
    first: int | None = None
    last: int | None = None
    offset = 0
    for segment in segments:
        said = str(segment.get("text", ""))
        words = segment.get("words") or []
        pieces = [(said, segment.get("start_ms"), segment.get("end_ms"))]
        if isinstance(words, list) and words and " ".join(str(word[0]) for word in words) == said:
            pieces = [(str(word[0]), word[1], word[2]) for word in words]
        at = offset
        for piece, began, ended in pieces:
            if at < end and at + len(piece) > start and began is not None and ended is not None:
                first = int(began) if first is None else min(first, int(began))  # type: ignore[call-overload]
                last = int(ended) if last is None else max(last, int(ended))  # type: ignore[call-overload]
            at += len(piece) + 1
        offset += len(said) + 1
    return first, last


def _says_something(span: Span, answer: str) -> bool:
    """Not a stray word left over by a cut ("before and after" isn't an action called "after")."""
    part = span.of(answer)
    return first_person(part) or len(content_words(part)) >= 2


def split_action_and_measure(answer: str) -> tuple[Span | None, Span | None]:
    """An answer to "what did you do yourself?" often carries the measurement too ("I added caching and latency
    went from 500 ms to 300 ms"). Returns (what they did, how it was measured) as spans of the answer; either may
    be None. The answer is only ever cut where it says both and one clean cut separates them: otherwise the whole
    answer is what they did, numbers and all."""
    whole = Span(0, len(answer.rstrip()))
    if not answer.strip():
        return None, None
    if not states_measurement(answer):
        return whole, None
    # Joining words first; commas only if those give no clean cut ("Built the cache, p95 went from 2 s to 600 ms").
    for parts in (clauses(answer), clauses(answer, commas=True)):

        def sides(cut: int, parts: list[Span] = parts) -> tuple[Span, Span]:
            return Span(parts[0].start, parts[cut - 1].end), Span(parts[cut].start, parts[-1].end)

        # What they did, then the measurement: the latest cut that leaves every number on the right.
        for cut in range(len(parts) - 1, 0, -1):
            left, right = sides(cut)
            if states_measurement(right.of(answer)) and not measured(left.of(answer)) and _says_something(left, answer):
                return left, right
        # The measurement, then what they did: the earliest cut that leaves every number on the left.
        for cut in range(1, len(parts)):
            left, right = sides(cut)
            if (
                states_measurement(left.of(answer))
                and not measured(right.of(answer))
                and _says_something(right, answer)
            ):
                return right, left
    if first_person(answer):
        return whole, None
    return None, whole  # only a measurement: "p95 went from 2 s to 600 ms", "we compared it before and after"
