"""Cut the laptop and the coffee cup out of the approved reference, with real transparency.

1. Crop the laptop, cup and their shadows (everything right of the headline that differs from the flat background).
2. Upscale 2x with EDSR (OpenCV dnn_superres) so the picture stays sharp on 2x screens.
3. Matte: the laptop, cup and saucer are opaque (GrabCut seeded from colour distance), the shadow is a black layer
   whose alpha is how much it darkens the background, and the opaque edge is decontaminated (the old background's
   tint removed) so the picture sits on any page colour, dark theme included.
4. Black out the display (the screen's old picture) inside the measured quad: the product video goes there.

Writes laptop-rgba.png and laptop.json (crop, scale and the display quad in the new picture's pixels).
"""

import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np


def hex_colour(bgr: np.ndarray) -> str:
    """#RRGGBB from a BGR colour, each channel cut to its whole number (round it first to round it)."""
    b, g, r = (int(value) for value in bgr)
    return f"#{r:02X}{g:02X}{b:02X}"


ref_path, screen_json, model_path, out_dir = sys.argv[1:5]
out = Path(out_dir)
out.mkdir(parents=True, exist_ok=True)

ref = cv2.imread(ref_path, cv2.IMREAD_COLOR).astype(np.float32)  # BGR
H, W = ref.shape[:2]
quad_ref = np.array(json.loads(Path(screen_json).read_text())["display_quad"], dtype=np.float64)

# The background: the median of the right half's border band (it is flat: #E6F2F7 everywhere).
edges = (ref[5:40, 700 : W - 5], ref[H - 40 : H - 5, 700 : W - 5], ref[100 : H - 5, W - 40 : W - 5])
band = np.concatenate([edge.reshape(-1, 3) for edge in edges])
bg = np.median(band, axis=0)
print("background BGR", bg.round(1), "->", hex_colour(bg))

# 1. Crop: pixels right of the text column that differ from the background.
diff = np.abs(ref - bg).max(axis=2)
search = np.zeros_like(diff, dtype=bool)
search[120:H, 660:W] = True
ys, xs = np.nonzero((diff > 2.5) & search)
x0, x1 = max(xs.min() - 16, 660), min(xs.max() + 16, W)
y0, y1 = max(ys.min() - 16, 120), min(ys.max() + 16, H)
# Even sizes keep the 2x maths exact.
x1 -= (x1 - x0) % 2
y1 -= (y1 - y0) % 2
print("crop", (x0, y0, x1, y1), "size", (x1 - x0, y1 - y0))
crop = ref[y0:y1, x0:x1]

# 2. Upscale 2x.
cached = out / f"edsr-{x0}-{y0}-{x1}-{y1}.png"
if cached.exists():
    big = cv2.imread(str(cached), cv2.IMREAD_COLOR).astype(np.float32)
else:
    t = time.time()
    sr = cv2.dnn_superres.DnnSuperResImpl_create()
    sr.readModel(model_path)
    sr.setModel("edsr", 2)
    big = sr.upsample(np.clip(crop, 0, 255).astype(np.uint8))
    cv2.imwrite(str(cached), big)
    big = big.astype(np.float32)
    print("EDSR x2", big.shape, f"{time.time() - t:.1f}s")
S = 2.0
h2, w2 = big.shape[:2]

# 3. Matte.
d = np.abs(big - bg).max(axis=2)
lum_bg = float(bg @ np.array([0.114, 0.587, 0.299]))
lum = big @ np.array([0.114, 0.587, 0.299], dtype=np.float32)
# Chroma of each pixel relative to its own grey: the shadow keeps the background's blue cast, the aluminium is grey.
bgr_n = big / np.maximum(big.sum(axis=2, keepdims=True), 1)
bg_n = bg / bg.sum()
cast = np.abs(bgr_n - bg_n).sum(axis=2)

# Pixels the background explains (a darker copy of it: the table, a shadow) and that reach the outer background
# through such pixels are background, however dark. Bluish reflections inside the laptop are enclosed by its edges,
# so they don't reach out and stay object.
k = (big @ bg) / float(bg @ bg)
resid = np.linalg.norm(big - k[..., None] * bg, axis=2)
shadow_like = (((resid < 2.6) & (k < 1.0)) | (d < 4)).astype(np.uint8)
n, labels, stats, _ = cv2.connectedComponentsWithStats(shadow_like, connectivity=4)
outside = np.zeros((h2, w2), bool)
for i in range(1, n):
    x, y, w, h, _a = stats[i]
    if x == 0 or y == 0 or x + w == w2 or y + h == h2:
        outside |= labels == i
print("outside (background or shadow) px", int(outside.sum()))
# Enclosed pockets of plain background (the cup handle's opening) are background too.
plain = (d < 5).astype(np.uint8)
n, labels, stats, _ = cv2.connectedComponentsWithStats(plain, connectivity=4)
for i in range(1, n):
    x, y, w, h, area = stats[i]
    if not (x == 0 or y == 0 or x + w == w2 or y + h == h2) and 150 <= area <= 20000:
        print("enclosed background pocket", (int(x), int(y), int(w), int(h)), int(area), "px")
        outside |= labels == i

mask = np.full((h2, w2), cv2.GC_PR_BGD, np.uint8)
mask[(d >= 14) & (cast > 0.012)] = cv2.GC_PR_FGD
mask[(d >= 40) & ~outside] = cv2.GC_FGD
mask[outside] = cv2.GC_BGD

# Contact shadows: scanning each column up from the bottom, the shadow darkens towards the object and is darkest
# right under its edge, then the object (aluminium, the saucer's rim) is brighter again. Everything from that
# darkest pixel down is shadow, never object.
bottom_edge = np.full(w2, -1, np.int32)
for x in range(w2):
    col = lum[:, x]
    y = h2 - 1
    while y > 0 and col[y] > lum_bg - 3:
        y -= 1
    if y <= 0:
        continue
    start = y
    y_min, v_min = y, col[y]
    while y > 0 and start - y < 90:
        if col[y] < v_min:
            y_min, v_min = y, col[y]
        if col[y] > v_min + 28 and y < y_min:
            break
        y -= 1
    else:
        continue
    if lum_bg - v_min > 35:  # a real contact shadow
        bottom_edge[x] = y_min
        mask[y_min : start + 1, x] = cv2.GC_BGD
print("columns with a contact shadow", int((bottom_edge >= 0).sum()), "of", w2)
# The display quad and the lid are certainly foreground.
quad = (quad_ref - [x0, y0]) * S
cv2.fillConvexPoly(mask, np.round(quad).astype(np.int32), cv2.GC_FGD)
bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
t = time.time()
cv2.grabCut(np.clip(big, 0, 255).astype(np.uint8), mask, None, bgd, fgd, 4, cv2.GC_INIT_WITH_MASK)
print(f"grabcut {time.time() - t:.1f}s")
solid = np.isin(mask, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)

# Keep the big pieces (laptop, cup with saucer); fill only pinholes (the cup handle's opening stays open).
n, labels, stats, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
keep = np.zeros_like(solid)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] > 6000:
        keep[labels == i] = 1
holes = (1 - keep).astype(np.uint8)
n, labels, stats, _ = cv2.connectedComponentsWithStats(holes, connectivity=4)
for i in range(1, n):
    x, y, w, h, area = stats[i]
    touches_border = x == 0 or y == 0 or x + w == w2 or y + h == h2
    if not touches_border and area < 400:
        keep[labels == i] = 1
    elif not touches_border:
        print("kept an opening of", int(area), "px at", (int(x), int(y), int(w), int(h)))
solid = cv2.morphologyEx(keep, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
print("solid px", int(solid.sum()))

# A soft, 1.5px edge.
edge_alpha = cv2.GaussianBlur(solid.astype(np.float32), (0, 0), 0.9)

# Shadow: how much each non-solid pixel darkens the background (black at that alpha).
shadow = np.clip(1.0 - lum / lum_bg, 0, 1)
shadow[shadow < 0.006] = 0  # flat background noise
shadow = cv2.GaussianBlur(shadow, (0, 0), 0.8)

alpha = np.maximum(edge_alpha, shadow * (1 - edge_alpha))
# Colour: solid pixels as they are; at the soft edge, remove the background's share (decontamination); shadow is black.
a3 = edge_alpha[..., None]
fg = np.where(a3 > 0.02, (big - (1 - a3) * bg) / np.maximum(a3, 0.02), 0)
fg = np.clip(fg, 0, 255)
# Where alpha comes from the shadow only, the colour is black.
color = fg * (edge_alpha[..., None] / np.maximum(alpha[..., None], 1e-4))
color = np.clip(color, 0, 255)

# 4. Black out the display, a hair beyond the quad: the bezel is black there anyway.
centre = quad.mean(axis=0)
grown = centre + (quad - centre) * 1.004
screen = np.zeros((h2, w2), np.uint8)
cv2.fillConvexPoly(screen, np.round(grown * 4).astype(np.int32), 255, lineType=cv2.LINE_AA, shift=2)
sm = (screen.astype(np.float32) / 255)[..., None]
bezel = np.median(big[(cv2.dilate(screen, np.ones((9, 9), np.uint8)) > 0) & (screen == 0) & (lum < 60)], axis=0)
print("bezel BGR", bezel.round(1))
color = color * (1 - sm) + bezel * sm
alpha = np.maximum(alpha, sm[..., 0])

rgba = np.dstack([color, alpha * 255]).round().clip(0, 255).astype(np.uint8)
# Trim the fully transparent margin (alpha under 2/255 is invisible on any page), keeping an even size.
ys, xs = np.nonzero(rgba[..., 3] >= 2)
tx0, ty0 = max(int(xs.min()) - 6, 0), max(int(ys.min()) - 6, 0)
tx1, ty1 = min(int(xs.max()) + 7, w2), min(int(ys.max()) + 7, h2)
tx1 -= (tx1 - tx0) % 2
ty1 -= (ty1 - ty0) % 2
rgba = rgba[ty0:ty1, tx0:tx1].copy()
rgba[rgba[..., 3] < 2] = 0
quad = quad - [tx0, ty0]
h2, w2 = rgba.shape[:2]
print("trimmed to", (w2, h2), "offset", (tx0, ty0))
cv2.imwrite(str(out / "laptop-rgba.png"), rgba)

meta = {
    "reference": [W, H],
    "background_hex": hex_colour(bg.round()),
    "crop_in_reference": [int(x0 + tx0 / S), int(y0 + ty0 / S), int(x0 + (tx0 + w2) / S), int(y0 + (ty0 + h2) / S)],
    "scale": S,
    "size": [int(w2), int(h2)],
    "display_quad": [[round(float(v), 3) for v in p] for p in quad],
    "bezel_hex": hex_colour(bezel),
}
(out / "laptop.json").write_text(json.dumps(meta, indent=2))
print(json.dumps(meta, indent=2))

# Previews: on the page colour, on dark, and the alpha.
for name, page in (("on-ice", (247, 244, 234)), ("on-dark", (23, 20, 10)), ("on-check", None)):
    if page is None:
        yy, xx = np.mgrid[0:h2, 0:w2]
        chk = (((yy // 24) + (xx // 24)) % 2).astype(np.float32)
        base = np.dstack([200 + 40 * chk] * 3)
    else:
        base = np.full((h2, w2, 3), page, np.float32)
    a = rgba[..., 3:4].astype(np.float32) / 255
    comp = rgba[..., :3].astype(np.float32) * a + base * (1 - a)
    preview = cv2.resize(comp.astype(np.uint8), (w2 // 2, h2 // 2), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(out / f"preview-{name}.jpg"), preview, [cv2.IMWRITE_JPEG_QUALITY, 90])
cv2.imwrite(str(out / "preview-alpha.png"), cv2.resize(rgba[..., 3], (w2 // 2, h2 // 2), interpolation=cv2.INTER_AREA))
