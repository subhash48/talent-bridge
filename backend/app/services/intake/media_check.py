"""Checking an uploaded recording before anything else reads it: what it really is, and how long it runs.

The type comes from the file's own first bytes, never from its name or the type the browser declared, and the two
must agree. The length is read from the container where the container says it (WebM, the format Chrome, Edge and
Firefox record; MP4's movie header), and otherwise the declared length stands, marked as declared: the size cap
still bounds it, and the transcript's own length is checked again later.

Nothing here decodes sound or picture, so a file can't run code or exhaust memory by being read: it is a bounded
walk over element headers.
"""

import struct
from dataclasses import dataclass

VIDEO_TYPES = {"video/webm", "video/mp4"}
AUDIO_TYPES = {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav"}
# The container each declared type must turn out to be.
CONTAINER_OF = {
    "video/webm": "webm",
    "audio/webm": "webm",
    "video/mp4": "mp4",
    "audio/mp4": "mp4",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
}

_EBML = b"\x1a\x45\xdf\xa3"
_SEGMENT, _INFO, _CLUSTER, _BLOCK_GROUP = 0x18538067, 0x1549A966, 0x1F43B675, 0xA0
_TIMECODE_SCALE, _DURATION, _TIMECODE, _SIMPLE_BLOCK, _BLOCK = 0x2AD7B1, 0x4489, 0xE7, 0xA3, 0xA1
_MAX_ELEMENTS = 400_000


class InvalidMedia(Exception):
    """Why the recording can't be used, in words safe to show the candidate."""


def base_type(content_type: str) -> str:
    """ "video/webm;codecs=vp9,opus" is video/webm."""
    return content_type.split(";")[0].strip().lower()


def allowed_types(kind: str) -> set[str]:
    return VIDEO_TYPES if kind == "video" else AUDIO_TYPES


def sniff(head: bytes) -> str | None:
    """The container the first bytes belong to: webm, mp4, ogg or wav. None for anything else."""
    if head[:4] == _EBML:
        return "webm" if (b"webm" in head[:64] or b"matroska" in head[:64]) else None
    if len(head) >= 12 and head[4:8] == b"ftyp":
        return "mp4"
    if head[:4] == b"OggS":
        return "ogg"
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    return None


def check_start(kind: str, content_type: str, head: bytes) -> str:
    """The first part of an upload is what it claims to be, or InvalidMedia. Returns the container."""
    declared = base_type(content_type)
    if declared not in allowed_types(kind):
        raise InvalidMedia("That recording format isn't supported. Record again in this browser, or type your answer.")
    container = sniff(head)
    if container is None or container != CONTAINER_OF[declared]:
        raise InvalidMedia("That file isn't the recording it says it is. Record again, or type your answer.")
    return container


@dataclass(frozen=True)
class Length:
    milliseconds: int | None
    source: str | None  # "container" when the file says so itself


def _vint(data: bytes, at: int, *, keep_marker: bool) -> tuple[int, int, bool] | None:
    """An EBML variable-length integer at `at`: (value, bytes used, all value bits set). None past the end."""
    if at >= len(data):
        return None
    first = data[at]
    if first == 0:
        return None
    length = 8 - first.bit_length() + 1
    if at + length > len(data):
        return None
    raw = int.from_bytes(data[at : at + length], "big")
    if keep_marker:
        return raw, length, False
    mask = (1 << (7 * length)) - 1
    value = raw & mask
    return value, length, value == mask


def webm_milliseconds(data: bytes) -> int | None:
    """How long a WebM recording runs: the duration its header states, else the time of its last block. A
    recording made live usually has no stated duration, so the blocks are what is read."""
    if data[:4] != _EBML:
        return None
    scale = 1_000_000  # nanoseconds per tick
    stated: float | None = None
    cluster = 0
    last = -1
    at = 0
    for _ in range(_MAX_ELEMENTS):
        element = _vint(data, at, keep_marker=True)
        if element is None:
            break
        ident, id_length, _ = element
        size = _vint(data, at + id_length, keep_marker=False)
        if size is None:
            break
        length, size_length, unknown = size
        body = at + id_length + size_length
        if ident in (_SEGMENT, _CLUSTER, _BLOCK_GROUP, _INFO):
            at = body  # read what is inside it
            continue
        if unknown or body + length > len(data):
            break  # cut short, or not something this reads: stop with what is known
        if ident == _TIMECODE_SCALE and 0 < length <= 8:
            scale = int.from_bytes(data[body : body + length], "big") or scale
        elif ident == _DURATION and length in (4, 8):
            stated = struct.unpack(">f" if length == 4 else ">d", data[body : body + length])[0]
        elif ident == _TIMECODE and 0 < length <= 8:
            cluster = int.from_bytes(data[body : body + length], "big")
        elif ident in (_SIMPLE_BLOCK, _BLOCK) and length >= 4:
            track = _vint(data, body, keep_marker=False)
            if track is not None and body + track[1] + 2 <= len(data):
                offset = int.from_bytes(data[body + track[1] : body + track[1] + 2], "big", signed=True)
                last = max(last, cluster + offset)
        at = body + length
    if stated and stated > 0:
        return int(stated * scale / 1_000_000)
    if last >= 0:
        return int(last * scale / 1_000_000)
    return None


def mp4_milliseconds(data: bytes) -> int | None:
    """An MP4's length from its movie header. A fragmented file (what a browser records) states 0 there, so None."""
    at = 0
    for _ in range(64):
        if at + 8 > len(data):
            return None
        size, kind = struct.unpack(">I4s", data[at : at + 8])
        header = 8
        if size == 1:
            if at + 16 > len(data):
                return None
            size = struct.unpack(">Q", data[at + 8 : at + 16])[0]
            header = 16
        elif size == 0:
            size = len(data) - at
        if size < header:
            return None
        if kind == b"moov":
            return _mvhd(data[at + header : at + size])
        at += size
    return None


def _mvhd(moov: bytes) -> int | None:
    at = 0
    while at + 8 <= len(moov):
        size, kind = struct.unpack(">I4s", moov[at : at + 8])
        if size < 8:
            return None
        if kind == b"mvhd":
            body = moov[at + 8 : at + size]
            if not body:
                return None
            if body[0] == 1 and len(body) >= 32:
                timescale, duration = struct.unpack(">IQ", body[20:32])
            elif len(body) >= 20:
                timescale, duration = struct.unpack(">II", body[12:20])
            else:
                return None
            if not timescale or not duration or duration in (0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF):
                return None
            return int(duration * 1000 / timescale)
        at += size
    return None


def length_of(container: str, data: bytes) -> Length:
    if container == "webm":
        found = webm_milliseconds(data)
    elif container == "mp4":
        found = mp4_milliseconds(data)
    else:
        found = None
    return Length(found, "container" if found is not None else None)
