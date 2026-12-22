"""Find the laptop display's four corners in the approved reference, to sub-pixel accuracy.

The display is the light area inside the black bezel. Its edges are fitted as straight lines (ignoring the rounded
corners) and the corners are where adjacent lines meet: the screen plane's true quad.
"""

import json
import sys

import cv2
import numpy as np

src = sys.argv[1]
out = sys.argv[2]
img = cv2.imread(src, cv2.IMREAD_COLOR)
H, W = img.shape[:2]
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)

# Region of interest around the screen.
x0, y0, x1, y1 = 690, 195, 1310, 680
roi = gray[y0:y1, x0:x1]

bezel = (roi < 70).astype(np.uint8)
# The display: everything not bezel, connected to the screen's middle, bounded by the bezel ring.
notbezel = (1 - bezel).astype(np.uint8)
n, labels, stats, cents = cv2.connectedComponentsWithStats(notbezel, connectivity=4)
cy, cx = (430 - y0), (1000 - x0)
lab = labels[cy, cx]
display = (labels == lab).astype(np.uint8)
# Fill holes (dark UI parts inside the display).
cnts, _ = cv2.findContours(display, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
cnt = max(cnts, key=cv2.contourArea)
filled = np.zeros_like(display)
cv2.drawContours(filled, [cnt], -1, 1, thickness=cv2.FILLED)
print("display area px", int(filled.sum()), "bbox", cv2.boundingRect(cnt))

# Approximate quad to label the sides.
hull = cv2.convexHull(cnt)
peri = cv2.arcLength(hull, True)
approx = cv2.approxPolyDP(hull, 0.02 * peri, True).reshape(-1, 2).astype(np.float64)
print("approx corners", approx.tolist())
if len(approx) != 4:
    sys.exit("expected 4 corners")

# Order: top-left, top-right, bottom-right, bottom-left.
s = approx.sum(axis=1)
d = approx[:, 0] - approx[:, 1]
tl = approx[np.argmin(s)]
br = approx[np.argmax(s)]
tr = approx[np.argmax(d)]
bl = approx[np.argmin(d)]
corners = [tl, tr, br, bl]

pts = cnt.reshape(-1, 2).astype(np.float64)


def side_points(a, b, margin=0.12, band=6.0):
    """Contour points near segment a-b, away from its ends (the rounded corners)."""
    ab = b - a
    L = np.linalg.norm(ab)
    u = ab / L
    nrm = np.array([-u[1], u[0]])
    rel = pts - a
    t = rel @ u / L
    dist = np.abs(rel @ nrm)
    sel = (t > margin) & (t < 1 - margin) & (dist < band)
    return pts[sel]


lines = []
for i in range(4):
    a, b = corners[i], corners[(i + 1) % 4]
    p = side_points(a, b)
    vx, vy, px, py = cv2.fitLine(p.astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
    # Residual.
    nrm = np.array([-vy, vx])
    res = np.abs((p - np.array([px, py])) @ nrm)
    print(f"side {i}: {len(p)} pts, mean residual {res.mean():.3f}px, max {res.max():.3f}px")
    lines.append((np.array([px, py]), np.array([vx, vy])))


def intersect(l1, l2):
    p1, d1 = l1
    p2, d2 = l2
    A = np.array([d1, -d2]).T
    t = np.linalg.solve(A, p2 - p1)
    return p1 + t[0] * d1


quad = []
for i in range(4):
    # Corner i is where side i-1 meets side i.
    c = intersect(lines[(i - 1) % 4], lines[i])
    quad.append([float(c[0] + x0 + 0.5), float(c[1] + y0 + 0.5)])  # pixel centres -> edge coordinates
print("quad (image px):", json.dumps([[round(v, 2) for v in q] for q in quad]))

# The display's corners, for extract_laptop.py (which scales them into the cut-out's pixels).
with open(out, "w") as file:
    json.dump({"image": [W, H], "display_quad": quad}, file, indent=2)

# Debug overlay.
dbg = img.copy()
for i in range(4):
    a = tuple(round(v) for v in quad[i])
    b = tuple(round(v) for v in quad[(i + 1) % 4])
    cv2.line(dbg, a, b, (0, 0, 255), 1, cv2.LINE_AA)
cv2.imwrite(out.replace(".json", "-debug.png"), dbg[150:720, 650:1350])
