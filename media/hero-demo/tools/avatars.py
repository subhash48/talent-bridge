"""Square, face-centred avatars from portrait photos: the largest frontal face, widened to head and shoulders."""

import sys
from pathlib import Path

import cv2
from PIL import Image

src_dir = Path(sys.argv[1])
out_dir = Path(sys.argv[2])
names = dict(arg.split("=") for arg in sys.argv[3:])  # id=slug
out_dir.mkdir(parents=True, exist_ok=True)
cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

for pid, slug in names.items():
    path = src_dir / f"{pid}.jpg"
    img = cv2.imread(str(path))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = cascade.detectMultiScale(gray, scaleFactor=1.08, minNeighbors=6, minSize=(60, 60))
    if len(faces) == 0:
        sys.exit(f"no face in {pid}")
    x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
    cx, cy = x + w / 2, y + h / 2 + h * 0.12  # a little below the eyes: head and shoulders
    side = w * 2.15
    H, W = img.shape[:2]
    side = min(side, W, H)
    x0 = round(float(min(max(cx - side / 2, 0), W - side)))
    y0 = round(float(min(max(cy - side / 2, 0), H - side)))
    crop = img[y0 : y0 + int(side), x0 : x0 + int(side)]
    rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
    Image.fromarray(rgb).resize((160, 160), Image.LANCZOS).save(out_dir / f"{slug}.jpg", quality=90, progressive=True)
    print(pid, slug, "face", (x, y, w, h), "crop", (x0, y0, int(side)))
