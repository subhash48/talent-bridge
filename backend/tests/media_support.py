"""Synthetic recordings for tests: the smallest files that are really WebM or MP4, with a known length and no
picture or sound of anyone. Never a real person's recording."""

import struct


def _size(length: int) -> bytes:
    return bytes([0x80 | length]) if length < 127 else b"\x01" + length.to_bytes(7, "big")


def element(ident: bytes, body: bytes) -> bytes:
    return ident + _size(len(body)) + body


def webm(milliseconds: int, *, stated: bool = False, doctype: bytes = b"webm", filler: int = 8) -> bytes:
    """A WebM file that runs for `milliseconds`: a header, then clusters of empty blocks the way a browser writes
    a live recording (no stated duration unless asked, a segment of unknown size)."""
    header = element(b"\x1a\x45\xdf\xa3", element(b"\x42\x82", doctype))
    info = element(b"\x2a\xd7\xb1", (1_000_000).to_bytes(3, "big"))
    if stated:
        info += element(b"\x44\x89", struct.pack(">d", float(milliseconds)))
    times = [*range(0, milliseconds, 500), milliseconds]
    clusters = b""
    for start in range(0, milliseconds + 1, 30_000):
        blocks = b"".join(
            element(b"\xa3", b"\x81" + (time - start).to_bytes(2, "big", signed=True) + b"\x80" + b"\x00" * filler)
            for time in times
            if start <= time < start + 30_000
        )
        clusters += element(b"\x1f\x43\xb6\x75", element(b"\xe7", start.to_bytes(4, "big")) + blocks)
    segment = b"\x18\x53\x80\x67" + b"\x01\xff\xff\xff\xff\xff\xff\xff" + element(b"\x15\x49\xa9\x66", info) + clusters
    return header + segment


def _box(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(body), kind) + body


def mp4(milliseconds: int, *, fragmented: bool = False) -> bytes:
    """An MP4 whose movie header states its length (or 0, as a browser's fragmented recording does)."""
    duration = 0 if fragmented else milliseconds
    mvhd = _box(b"mvhd", struct.pack(">IIIII", 0, 0, 0, 1000, duration) + b"\x00" * 80)
    return _box(b"ftyp", b"isom\x00\x00\x02\x00isomiso2mp41") + _box(b"moov", mvhd) + _box(b"mdat", b"\x00" * 64)


def parts(data: bytes, size: int) -> list[bytes]:
    """The file cut into upload parts of `size` bytes."""
    return [data[at : at + size] for at in range(0, len(data), size)]
