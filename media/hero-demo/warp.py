"""Fits the demo's flat frames to the laptop's display and encodes the home page hero's video and picture.

    node render.mjs frames | python warp.py
    python warp.py --encode        # only the two videos again, from out/master.mkv
    python warp.py --picture       # only the picture again, from out/master.mkv's first frame

Reads the frames render.mjs writes (616 x 400 CSS pixels at four device pixels each, as length-prefixed PNGs on
stdin), warps each onto the display of laptop/laptop.png (corners in laptop/geometry.json) and writes, in out/:

    hero-demo.webm, hero-demo.mp4   the video: the display's bounding box in the picture, 30 fps, silent
    hero-laptop.png                 the laptop with frame 0 on its display: the page's picture and the video's poster.
                                    Lossless, with transparency: next/image serves it as WebP, and as PNG to the few
                                    browsers without WebP (a WebP source would reach them as a JPEG on black)
    video-box.json                  the picture's size and where the video sits in it, for the page's CSS
    check-fit.png                   frame 0 in the picture with the display's outline, to check the fit by eye
    master.mkv                      the lossless frames the two videos are encoded from

Needs Python 3 with numpy and opencv-python-headless, and ffmpeg with libvpx-vp9 and libx264 on PATH.
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
FPS = 30
SOURCE = (616, 400)  # the flat screen, CSS pixels (composition/styles.css)
SCALE_IN = 4  # device pixels per CSS pixel in the frames render.mjs writes
SUPERSAMPLE = 2  # warp at twice the video's size, then halve it: clean edges and text
CORNER_RADIUS = (5.0, 1.5)  # the display's corners, top and bottom, in CSS pixels
VISIBLE = 4  # the picture is cropped to pixels more opaque than this (of 255), the matte's faint noise left out
MARGIN = 8  # pixels kept around them, so the softest shadow fades out before the edge


def hex_bgr(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    r, g, b = (int(value[i : i + 2], 16) for i in (0, 2, 4))
    return b, g, r


def video_box(display: np.ndarray) -> tuple[int, int, int, int]:
    """The display's bounding box with a pixel to spare, even-sized for the encoders: x, y, width, height."""
    x0 = int(np.floor(display[:, 0].min())) - 1
    y0 = int(np.floor(display[:, 1].min())) - 1
    width = int(np.ceil(display[:, 0].max())) + 1 - x0
    height = int(np.ceil(display[:, 1].max())) + 1 - y0
    return x0, y0, width + width % 2, height + height % 2


def screen_mask(width: int, height: int, top: float, bottom: float) -> np.ndarray:
    """1 on the lit display, 0 outside its rounded corners."""
    mask = np.zeros((height, width), np.uint8)
    cv2.rectangle(mask, (0, 0), (width - 1, height - 1), 255, -1)
    for radius, cy in ((top, top), (bottom, height - bottom)):
        r = round(radius)
        if r < 1:
            continue
        for cx in (r, width - r):
            corner_x = 0 if cx == r else width - r
            corner_y = 0 if cy == r else height - r
            mask[corner_y : corner_y + r, corner_x : corner_x + r] = 0
            cv2.circle(mask, (cx, round(cy)), r, 255, -1, cv2.LINE_AA)
    return mask.astype(np.float32) / 255.0


@dataclass
class Layout:
    """The laptop, its display and the video's box in it, with the warp from a flat frame to the display."""

    geometry: dict
    laptop: np.ndarray  # BGRA
    display: np.ndarray  # the display's corners in the laptop picture: top left, top right, bottom right, bottom left
    box: tuple[int, int, int, int]  # the video in the laptop picture: x, y, width, height
    homography: np.ndarray  # a flat frame to the display, at SUPERSAMPLE times the video's size
    mask_big: np.ndarray  # the lit display at SUPERSAMPLE times the video's size
    mask: np.ndarray  # the lit display at the video's size


def layout() -> Layout:
    geometry = json.loads((HERE / "laptop" / "geometry.json").read_text())
    laptop = cv2.imread(str(HERE / "laptop" / "laptop.png"), cv2.IMREAD_UNCHANGED)
    display = np.array(geometry["display"], np.float32)
    x0, y0, width, height = video_box(display)

    # The flat frame's corners go to the display's corners, at SUPERSAMPLE times the video's size.
    w_in, h_in = SOURCE[0] * SCALE_IN, SOURCE[1] * SCALE_IN
    flat = np.array([[0, 0], [w_in, 0], [w_in, h_in], [0, h_in]], np.float32)
    target = (display - np.array([x0, y0], np.float32)) * SUPERSAMPLE
    homography = cv2.getPerspectiveTransform(flat, target)
    big = (width * SUPERSAMPLE, height * SUPERSAMPLE)
    mask_flat = screen_mask(w_in, h_in, CORNER_RADIUS[0] * SCALE_IN, CORNER_RADIUS[1] * SCALE_IN)
    mask_big = cv2.warpPerspective(mask_flat, homography, big, flags=cv2.INTER_LINEAR, borderValue=0)[..., None]
    mask = cv2.resize(mask_big, (width, height), interpolation=cv2.INTER_AREA)[..., None]
    return Layout(geometry, laptop, display, (x0, y0, width, height), homography, mask_big, mask)


def read_frames(stream):
    while header := stream.read(4):
        (length,) = struct.unpack(">I", header)
        data = stream.read(length)
        frame = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        if frame is None or frame.shape[1::-1] != (SOURCE[0] * SCALE_IN, SOURCE[1] * SCALE_IN):
            raise SystemExit(f"unexpected frame from render.mjs: {None if frame is None else frame.shape}")
        yield frame


def run(command: list[str]) -> None:
    print("  " + " ".join(command), file=sys.stderr)
    subprocess.run(command, check=True)


def main() -> None:
    lay = layout()
    x0, y0, width, height = lay.box
    bezel = np.array(hex_bgr(lay.geometry["bezel"]), np.float32)
    big = (width * SUPERSAMPLE, height * SUPERSAMPLE)
    OUT.mkdir(exist_ok=True)

    master = OUT / "master.mkv"
    raw = ["-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}", "-r", str(FPS), "-i", "-"]
    lossless = ["-c:v", "libx264rgb", "-qp", "0", "-preset", "veryfast"]
    encoder = subprocess.Popen(["ffmpeg", "-v", "error", "-y", *raw, *lossless, str(master)], stdin=subprocess.PIPE)
    first = None
    count = 0
    for frame in read_frames(sys.stdin.buffer):
        warped = cv2.warpPerspective(frame, lay.homography, big, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        composed = warped.astype(np.float32) * lay.mask_big + bezel * (1 - lay.mask_big)
        small = cv2.resize(composed, (width, height), interpolation=cv2.INTER_AREA)
        small = np.clip(small + 0.5, 0, 255).astype(np.uint8)
        if first is None:
            first = small
        encoder.stdin.write(small.tobytes())
        count += 1
    encoder.stdin.close()
    if encoder.wait() != 0 or first is None:
        raise SystemExit("no frames were encoded")
    print(f"warped {count} frames to {width}x{height} at ({x0}, {y0}) in the laptop picture", file=sys.stderr)
    write_picture(lay, first)
    encode(master)


def first_frame(master: Path) -> np.ndarray:
    """Frame 0 of the lossless master, exactly as warped (BGR)."""
    command = ["ffmpeg", "-v", "error", "-i", str(master), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]
    png = subprocess.run(command, capture_output=True, check=True).stdout
    return cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)


def write_picture(lay: Layout, first: np.ndarray) -> None:
    """The page's picture: frame 0 on the laptop's display, so the picture is the video's first frame, cropped to the
    laptop, the cup and their shadow. video-box.json says where the video sits in it."""
    x0, y0, width, height = lay.box
    picture = lay.laptop.copy()
    region = picture[y0 : y0 + height, x0 : x0 + width]
    region[..., :3] = np.clip(region[..., :3] * (1 - lay.mask) + first * lay.mask + 0.5, 0, 255).astype(np.uint8)

    ys, xs = np.nonzero(picture[..., 3] > VISIBLE)
    left, top = max(int(xs.min()) - MARGIN, 0), max(int(ys.min()) - MARGIN, 0)
    right = min(int(xs.max()) + 1 + MARGIN, picture.shape[1])
    bottom = min(int(ys.max()) + 1 + MARGIN, picture.shape[0])
    if left > x0 or top > y0 or right < x0 + width or bottom < y0 + height:
        raise SystemExit("the crop would cut into the video's box")
    picture = np.ascontiguousarray(picture[top:bottom, left:right])
    cv2.imwrite(str(OUT / "hero-laptop.png"), picture, [cv2.IMWRITE_PNG_COMPRESSION, 9])

    alpha = picture[..., 3:4].astype(np.float32) / 255.0
    background = np.array(hex_bgr(lay.geometry["background"]), np.float32)
    check = (picture[..., :3] * alpha + background * (1 - alpha)).astype(np.uint8)
    outline = np.round((lay.display - np.array([left, top], np.float32)) * 4).astype(np.int32)
    cv2.polylines(check, [outline], True, (40, 40, 230), 1, cv2.LINE_AA, shift=2)
    cv2.imwrite(str(OUT / "check-fit.png"), check)

    box = {
        "picture": {"width": right - left, "height": bottom - top},
        "video": {"x": x0 - left, "y": y0 - top, "width": width, "height": height},
        "fps": FPS,
    }
    (OUT / "video-box.json").write_text(json.dumps(box, indent=2) + "\n")
    print(f"picture {right - left}x{bottom - top}, the video at ({x0 - left}, {y0 - top})", file=sys.stderr)


def encode(master: Path) -> None:
    """The two videos from the lossless frames, about 1.1 MB each.

    Tagged as sRGB (BT.709 primaries and matrix, the sRGB transfer) so browsers show them in the same colours as the
    picture underneath. ffmpeg takes the tags from the frames, so setparams puts them there: output options alone
    leave the primaries and transfer unknown. VP9 runs two passes, the only way libvpx uses alt-ref frames, which
    suit a mostly still screen: at the same size it keeps more detail than H.264 (SSIM 0.992 against 0.987 for
    these frames), so the page offers the WebM first.
    """
    tagging = "setparams=color_primaries=bt709:color_trc=iec61966-2-1,scale=out_color_matrix=bt709:out_range=tv"
    tags = ["-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv"]
    source = ["ffmpeg", "-v", "error", "-y", "-i", str(master), "-an", "-vf", f"{tagging},format=yuv420p"]
    vp9 = ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "40", "-deadline", "good", "-cpu-used", "1"]
    vp9 += ["-row-mt", "1", "-tile-columns", "1", "-g", "300", "-auto-alt-ref", "1", "-lag-in-frames", "25", *tags]
    h264 = ["-c:v", "libx264", "-profile:v", "high", "-preset", "veryslow", "-tune", "animation"]
    h264 += ["-crf", "26", "-g", "300", *tags]
    passlog = str(OUT / "vp9-pass")
    run([*source, *vp9, "-pass", "1", "-passlogfile", passlog, "-f", "webm", os.devnull])
    run([*source, *vp9, "-pass", "2", "-passlogfile", passlog, str(OUT / "hero-demo.webm")])
    run([*source, *h264, "-movflags", "+faststart", str(OUT / "hero-demo.mp4")])
    for name in ("hero-demo.webm", "hero-demo.mp4", "hero-laptop.png"):
        path = OUT / name
        if path.exists():
            print(f"{name}: {path.stat().st_size / 1024:.0f} KB", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["--encode"]:
        encode(OUT / "master.mkv")  # after changing the encoders' settings: no need to render the frames again
    elif sys.argv[1:] == ["--picture"]:
        write_picture(layout(), first_frame(OUT / "master.mkv"))
    else:
        main()
