"""What every job-feed collector returns, and the small, careful pieces they share.

A collector reads one employer's public feed and returns FeedPosting objects. It never invents anything: a field
the feed doesn't give is None, a salary without a stated period has no period, and a posting the feed marks as
unlisted is left out. URLs are kept only when they are https and on the provider's or the employer's own site.
"""

import html
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.core.enums import SalaryPeriod, WorkArrangement

MAX_FEED_BYTES = 8_000_000  # a large board is a few MB; more than this isn't a job feed
MAX_DESCRIPTION = 20_000
USER_AGENT = "HirvelloJobFeeds/1.0 (+https://hirvello.com)"


class FeedError(Exception):
    """The feed couldn't be read. The message is a short, safe summary (never the response body)."""


@dataclass(frozen=True)
class FeedPosting:
    external_ref: str
    title: str
    posting_url: str
    apply_url: str
    department: str | None = None
    location: str | None = None
    work_arrangement: WorkArrangement | None = None
    employment_type: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    salary_currency: str | None = None
    salary_period: SalaryPeriod | None = None
    description: str | None = None
    posted_at: datetime | None = None
    updated_at: datetime | None = None
    application_deadline: datetime | None = None
    recruiter_name: str | None = None
    recruiter_contact: str | None = None


async def fetch_json(client: httpx.AsyncClient, url: str, params: dict[str, str] | None = None) -> Any:
    """GET a feed as JSON. Any failure is a FeedError with a short reason."""
    try:
        response = await client.get(
            url, params=params, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
        )
    except httpx.HTTPError as exc:
        raise FeedError(f"request failed ({exc.__class__.__name__})") from exc
    if response.status_code == 404:
        raise FeedError("board not found (404)")
    if response.status_code >= 400:
        raise FeedError(f"HTTP {response.status_code}")
    if len(response.content) > MAX_FEED_BYTES:
        raise FeedError("feed too large")
    try:
        return response.json()
    except ValueError as exc:
        raise FeedError("not JSON") from exc


class _Text(HTMLParser):
    BLOCKS = frozenset({"p", "div", "br", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "tr", "section"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style"):
            self.skip += 1
        elif tag == "li":
            self.parts.append("\n- ")
        elif tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCKS:  # a list item ends where the next one (or the list) starts
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.parts.append(data)


def html_to_text(markup: str | None, *, escaped: bool = False) -> str | None:
    """Readable plain text from a posting's HTML: paragraphs and list items on their own lines, no tags or
    scripts. escaped: the HTML itself arrives entity-escaped (Greenhouse's content)."""
    if not markup:
        return None
    if escaped:
        markup = html.unescape(markup)
    parser = _Text()
    parser.feed(markup)
    parser.close()
    text = "".join(parser.parts).replace("\xa0", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:MAX_DESCRIPTION] or None


def clean(value: Any, limit: int = 300) -> str | None:
    """A string field, whitespace collapsed, or None when it's missing or blank."""
    if not isinstance(value, str):
        return None
    text = " ".join(value.split())
    return text[:limit] or None


def parse_time(value: Any) -> datetime | None:
    """An ISO 8601 string, or epoch milliseconds (Lever), as an aware UTC datetime."""
    if isinstance(value, (int, float)) and value > 0:
        return datetime.fromtimestamp(value / 1000, UTC)
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip())
        except ValueError:
            return None
        return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)
    return None


EMPLOYMENT_TYPES = {
    "fulltime": "Full-time",
    "parttime": "Part-time",
    "contract": "Contract",
    "contractor": "Contract",
    "intern": "Internship",
    "internship": "Internship",
    "temporary": "Temporary",
    "temp": "Temporary",
}


def employment_type(value: Any) -> str | None:
    """The feed's employment type in the board's words ("FullTime", "Full-time", "full time" are Full-time)."""
    text = clean(value)
    if text is None:
        return None
    key = re.sub(r"[\s_-]", "", text.lower())
    return EMPLOYMENT_TYPES.get(key, text)


def arrangement(value: Any, location: str | None = None) -> WorkArrangement | None:
    """Remote, hybrid or on-site from the feed's own field, else from words in the location."""
    text = re.sub(r"[\s_-]", "", str(value or "").lower())
    if text == "remote":
        return WorkArrangement.REMOTE
    if text == "hybrid":
        return WorkArrangement.HYBRID
    if text in ("onsite", "inoffice", "office"):
        return WorkArrangement.ONSITE
    return WorkArrangement.mentioned_in(location)


def period(interval: Any) -> SalaryPeriod | None:
    """A salary period from the feed's words: "1 YEAR", "per-hour-wage", "per-month-salary". None if unclear."""
    text = str(interval or "").lower()
    if "hour" in text:
        return SalaryPeriod.HOUR
    if "month" in text:
        return SalaryPeriod.MONTH
    if "year" in text or "annual" in text:
        return SalaryPeriod.YEAR
    return None


def whole(value: Any) -> int | None:
    """A non-negative amount in whole units, or None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
        return None
    return round(value)


def currency(value: Any) -> str | None:
    text = clean(value, 3)
    return text.upper() if text and re.fullmatch(r"[A-Za-z]{3}", text) else None


def safe_url(value: Any, allowed_hosts: tuple[str, ...]) -> str | None:
    """The URL if it's https and its host is one of allowed_hosts or a subdomain of one, else None."""
    if not isinstance(value, str):
        return None
    url = value.strip()
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password:
        return None
    if any(host == allowed or host.endswith(f".{allowed}") for allowed in allowed_hosts):
        return url
    return None


def site_host(website: str | None) -> tuple[str, ...]:
    """The employer's own host (www. removed), when the source records its website."""
    if not website:
        return ()
    host = (urlsplit(website).hostname or "").lower().removeprefix("www.")
    return (host,) if host else ()
