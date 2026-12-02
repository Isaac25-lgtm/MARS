"""Build every logo and icon file from the Ministry of Health logo supplied by the owner (coat of arms with
"The Republic of Uganda / Ministry of Health").  Run after replacing moh-logo-source.png:
    python make_moh_icons.py
Writes, next to this script:
  moh-logo.png    full logo with its wording, transparent background (report cover, Word cover, sign-in page)
  moh-emblem.png  the coat of arms only, square, transparent (small places where the wording would be unreadable)
  android-chrome-*.png, apple-touch-icon.png, mstile-150x150.png  installed-app icons: emblem on white, inside the
                  80% safe zone so Android's round/squircle masks never cut it
  favicon-*.png, favicon.ico, dhis2-app-icon.png, icon.svg        browser-tab icons: emblem on transparent
and copies moh-logo.png / moh-emblem.png into the app's public/ folder (so the eRegisters-installed app has them too).
Needs Pillow only."""
import base64
import io
import shutil
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
APP_PUBLIC = HERE.parent.parent.parent / "public"
src = Image.open(HERE / "moh-logo-source.png").convert("RGBA")


def clear_white(im: Image.Image, cut: int = 244) -> Image.Image:
    """White background -> transparent, with a soft edge so anti-aliased outlines stay smooth."""
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            lo = min(r, g, b)
            if lo >= cut:
                px[x, y] = (r, g, b, 0)
            elif lo > 225:
                px[x, y] = (r, g, b, int(a * (cut - lo) / (cut - 225)))
    return im


def bbox_of_ink(im: Image.Image, y0: int = 0, y1: int | None = None):
    """Bounding box of non-white pixels in rows y0..y1."""
    y1 = im.height if y1 is None else y1
    g = im.convert("L").crop((0, y0, im.width, y1)).point(lambda v: 255 if v < 235 else 0)
    b = g.getbbox()
    return (b[0], b[1] + y0, b[2], b[3] + y0) if b else None


def square(im: Image.Image, size: int, fill: float, bg=(0, 0, 0, 0)) -> Image.Image:
    """Fit im into a size x size canvas, using `fill` of the side, centred."""
    w, h = im.size
    k = fill * size / max(w, h)
    sm = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), bg)
    out.alpha_composite(sm, ((size - sm.width) // 2, (size - sm.height) // 2))
    return out


# the emblem ends where the wording starts: find the first fully white band of rows below the motto scroll
gray = src.convert("L")
rows = [min(gray.crop((0, y, src.width, y + 1)).getdata()) for y in range(src.height)]
ink = [v < 235 for v in rows]
start = next(y for y in range(src.height) if ink[y])
gap = next(y for y in range(int(src.height * 0.6), src.height) if not any(ink[y : y + 8]))  # >= 8 blank rows
emblem = clear_white(src.crop(bbox_of_ink(src, start, gap)))
full = clear_white(src.crop(bbox_of_ink(src)))

full.save(HERE / "moh-logo.png", optimize=True)
square(emblem, 512, 0.96).save(HERE / "moh-emblem.png", optimize=True)

WHITE = (255, 255, 255, 255)
for name, size in {"android-chrome-192x192.png": 192, "android-chrome-384x384.png": 384, "android-chrome-512x512.png": 512, "apple-touch-icon.png": 180, "mstile-150x150.png": 150}.items():
    square(emblem, size, 0.74, WHITE).convert("RGB").save(HERE / name, optimize=True)
for name, size in {"favicon-16x16.png": 16, "favicon-32x32.png": 32, "favicon-48x48.png": 48, "dhis2-app-icon.png": 48}.items():
    square(emblem, size, 1.0).save(HERE / name, optimize=True)
square(emblem, 256, 1.0).save(HERE / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
buf = io.BytesIO()
square(emblem, 128, 1.0).save(buf, format="PNG", optimize=True)
(HERE / "icon.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 128 128">'
    f'<image width="128" height="128" href="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}"/></svg>',
    encoding="utf-8",
)
APP_PUBLIC.mkdir(exist_ok=True)
for f in ("moh-logo.png", "moh-emblem.png"):
    shutil.copy2(HERE / f, APP_PUBLIC / f)
print("emblem rows", start, "to", gap, "| full", full.size, "| emblem", emblem.size)
