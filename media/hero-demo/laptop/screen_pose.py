"""Recover the display's true aspect ratio from its quad (single-view metrology).

Assumes square pixels and the principal point at the image centre. The two vanishing points of the screen's edges
give the focal length; the homography from a unit square then gives the rectangle's width/height ratio.
"""

import json
import sys

import cv2
import numpy as np

with open(sys.argv[1]) as file:
    data = json.load(file)
W, H = data["image"]
q = np.array(data["display_quad"], dtype=np.float64)  # tl, tr, br, bl


def line(a, b):
    return np.cross(np.append(a, 1), np.append(b, 1))


def vp(l1, l2):
    p = np.cross(l1, l2)
    return p[:2] / p[2]


v1 = vp(line(q[0], q[1]), line(q[3], q[2]))  # horizontal edges
v2 = vp(line(q[0], q[3]), line(q[1], q[2]))  # vertical edges
c = np.array([W / 2, H / 2])
f2 = -np.dot(v1 - c, v2 - c)
f = np.sqrt(f2)
print("vanishing points", v1.round(1), v2.round(1), "focal", round(f, 1))

K = np.array([[f, 0, c[0]], [0, f, c[1]], [0, 0, 1]])
square = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float64)
Hm = cv2.getPerspectiveTransform(square.astype(np.float32), q.astype(np.float32)).astype(np.float64)
M = np.linalg.inv(K) @ Hm
w = np.linalg.norm(M[:, 0])
h = np.linalg.norm(M[:, 1])
r1 = M[:, 0] / w
r2 = M[:, 1] / h
print("aspect (w/h)", round(w / h, 4), " r1.r2 (should be ~0)", round(float(r1 @ r2), 4))
normal = np.cross(r1, r2)
tilt = float(np.degrees(np.arccos(abs(normal[2]))))
print("screen normal", normal.round(3), " tilt from camera axis deg", round(tilt, 1))
for name, f_try in (("f*0.8", f * 0.8), ("f", f), ("f*1.25", f * 1.25)):
    K2 = np.array([[f_try, 0, c[0]], [0, f_try, c[1]], [0, 0, 1]])
    M2 = np.linalg.inv(K2) @ Hm
    print(f"  aspect with {name}: {np.linalg.norm(M2[:, 0]) / np.linalg.norm(M2[:, 1]):.4f}")
