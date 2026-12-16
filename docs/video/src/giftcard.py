"""Builds the four gift card stills for the video from Rik's photo (assets/giftcard-inside.jpg).

The photo shows a filled-in example (code ABC123YM, value 150, valid until 31-12-2030). The video sells a
EUR 200 voucher on a given day, so the value and the date on the card are rewritten to match the screen:
the old marker strokes are painted out and new digits drawn in a marker font. The code is left as written.
card-0.jpg = the card; card-1..3 add a gold ring on the code, the value and the date.

usage: python3 giftcard.py <out dir> <marker font .ttf> <value, e.g. 200> <DD> <MM> <YYYY>
"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

out, font_path, value, dd, mm, yyyy = sys.argv[1:7]
here = os.path.dirname(os.path.abspath(__file__))
im = Image.open(os.path.join(here, "..", "assets", "giftcard-inside.jpg")).convert("RGB")
im = im.rotate(88, expand=True, resample=Image.BICUBIC, fillcolor=(214, 200, 180))  # text level

PAPER = (226, 236, 249)

def erase(img, box, kernel):
    """Paint out dark strokes that sit inside a white field, within box."""
    x0, y0, x1, y1 = box
    reg = img.crop(box)
    a = np.asarray(reg).astype(np.float32)
    luma = a @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    white = luma > 150
    # A stroke pixel is a non-white pixel that has white on both sides in its row and in its column:
    # that keeps the dark card around the field untouched.
    def spanned(m):
        left = np.maximum.accumulate(m, axis=1)
        right = np.maximum.accumulate(m[:, ::-1], axis=1)[:, ::-1]
        return left & right
    inside = spanned(white) & spanned(white.T).T
    strokes = inside & ~white
    grow = Image.fromarray(strokes.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5))
    strokes = (np.asarray(grow) > 0) & inside
    paper = np.median(a[luma > 185], axis=0) if (luma > 185).any() else np.array([225, 235, 248])
    rng = np.random.default_rng(1)
    fill = paper + rng.normal(0, 1.5, a.shape)
    a[strokes] = fill[strokes]
    patch = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    mask = Image.fromarray(strokes.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(1.2))
    img.paste(patch, (x0, y0), mask)

def write(img, text, centre, size, angle):
    font = ImageFont.truetype(font_path, size)
    l, t, r, b = font.getbbox(text)
    layer = Image.new("L", (r - l + 40, b - t + 40), 0)
    ImageDraw.Draw(layer).text((20 - l, 20 - t), text, font=font, fill=255)
    layer = layer.rotate(angle, expand=True, resample=Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.7))
    ink = Image.new("RGB", layer.size, (24, 24, 28))
    img.paste(ink, (int(centre[0] - layer.width / 2), int(centre[1] - layer.height / 2)), layer)

# value plaque (the printed euro sign at the left stays)
erase(im, (1452, 600, 1740, 728), 61)
write(im, f"{value},=", (1590, 664), 94, 8.5)
# date ovals: day (2), month (2), year (4), left to right
ovals = [(1425, 1045), (1478, 1037), (1553, 1022), (1612, 1014), (1690, 1008), (1745, 1000), (1802, 993), (1857, 987)]
digits = dd + mm + yyyy
old = "31122030"
# erase per group of touching ovals (day, month, year halves), so a stroke that fills its oval still counts as inside
groups = [(0, 2), (2, 4), (4, 6), (6, 8)]
for g0, g1 in groups:
    if digits[g0:g1] == old[g0:g1]:
        continue
    xs = [ovals[i][0] for i in range(g0, g1)]; ys = [ovals[i][1] for i in range(g0, g1)]
    erase(im, (min(xs) - 36, min(ys) - 44, max(xs) + 36, max(ys) + 44), 35)
    for i in range(g0, g1):
        # a stroke that runs to the rim of its oval is not "inside": cover the oval's centre as well
        cx, cy = ovals[i]
        spot = Image.new("L", im.size, 0)
        ImageDraw.Draw(spot).ellipse((cx - 21, cy - 27, cx + 21, cy + 27), fill=255)
        im.paste(Image.new("RGB", im.size, PAPER), (0, 0), spot.filter(ImageFilter.GaussianBlur(1.5)))
        write(im, digits[i], ovals[i], 56, 9)

# crop to the card with some table around it, 4:3.76 like the panel in the shell (860 x 810)
box = (340, 60, 2120, 1736)
card = im.crop(box)
W, H = 1290, 1215
def save(img, name):
    img.resize((W, H), Image.LANCZOS).save(os.path.join(out, name), quality=90)
save(card, "card-0.jpg")
rings = [((575, 900, 1135, 1040), -5.5), ((1360, 560, 1800, 770), -8.5), ((1375, 950, 1910, 1085), -8)]
cur = card.copy()
for i, ((x0, y0, x1, y1), ang) in enumerate(rings, 1):
    w, h = x1 - x0 + 60, y1 - y0 + 60
    ring = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(ring)
    d.ellipse((8, 8, w - 8, h - 8), outline=(236, 180, 58, 255), width=9)
    ring = ring.rotate(-ang, expand=True, resample=Image.BICUBIC)
    glow = ring.filter(ImageFilter.GaussianBlur(10))
    cx, cy = (x0 + x1) // 2 - box[0], (y0 + y1) // 2 - box[1]
    pos = (cx - ring.width // 2, cy - ring.height // 2)
    cur.paste(glow, pos, glow); cur.paste(ring, pos, ring)
    save(cur, f"card-{i}.jpg")
print("ok", card.size)
