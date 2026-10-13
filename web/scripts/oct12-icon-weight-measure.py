"""oct12-icon-weight-measure.py — read ink out of pixels.

The question is narrow and answerable: at the size a menu or a notification row
asks for, does the house-drawn noun carry the same ink as the borrowed outline it
sits beside? Two numbers, both derived from the captured PNG:

  coverage  the share of the glyph's own box that is ink.
  thin_ink  the median run length of thin ink along rows and columns — the
            thickness a reader perceives as the weight of a line. Runs wider than
            a quarter of the glyph are masses, not lines, and are excluded.

Both are grouped by family and by the size the surface requested, because the
comparison is only meaningful between marks the same surface draws at the same
size in the same colour.
"""

import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

from PIL import Image

BASE = Path(__file__).resolve().parents[1]
MANIFEST = BASE / ".flagship/upx-2026-10/icon-weight.json"
# How far a pixel has to be from the box's own background to count as ink. A
# 1.35px line on a 2× capture is 2.7 device pixels wide: its centre is solid and
# its edges are antialiased, and the threshold decides whether those edges are
# ink. A reader sees the whole line, so the honest number is the one taken with
# the fringe — INK_DELTA is settable so the result can be read at both settings
# and the difference is understood as antialiasing, not as a mystery.
INK_DELTA = float(__import__("os").environ.get("INK_DELTA", "45"))


def luminance(rgb):
    r, g, b = rgb[:3]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def runs(flags, cap):
    out = []
    run = 0
    for flag in flags:
        if flag:
            run += 1
        elif run:
            if 1 <= run <= cap:
                out.append(run)
            run = 0
    if run and 1 <= run <= cap:
        out.append(run)
    return out


def measure(img, box, scale, geometry=0.0):
    x = int(box["x"] * scale)
    y = int(box["y"] * scale)
    w = max(1, int(box["w"] * scale))
    h = max(1, int(box["h"] * scale))
    crop = img.crop((x, y, x + w, y + h)).convert("RGB")
    pixels = list(crop.getdata())
    if not pixels:
        return None

    # The box's own background, so a faint glyph and a dark one are both measured
    # against what they are drawn on rather than against an assumed white.
    quantized = [tuple(v // 8 * 8 for v in p[:3]) for p in pixels]
    background = max(set(quantized), key=quantized.count)
    bg_l = luminance(background)

    ink_mask = [abs(luminance(p) - bg_l) > INK_DELTA for p in pixels]
    coverage = sum(ink_mask) / len(ink_mask)

    cap = max(3, int(0.25 * min(w, h)))
    thin = []
    for row in range(h):
        thin += runs(ink_mask[row * w:(row + 1) * w], cap)
    for col in range(w):
        thin += runs([ink_mask[row * w + col] for row in range(h)], cap)

    if not thin:
        return None
    result = {
        "coverage": coverage,
        "thin_ink": statistics.median(thin) / scale,
        "thin_ink_p90": statistics.quantiles(thin, n=10)[8] / scale if len(thin) >= 10 else None,
    }
    if geometry > 0:
        # Ink area divided by the length of the geometry that carries it is the
        # width of the line. Ink area is countable to a fraction of a pixel across
        # a whole glyph, so this resolves far below the 0.5px a run-length scan
        # can see — it is the difference between "looks heavier" and "is heavier".
        ink_area = sum(ink_mask)
        result["stroke_px"] = ink_area / (geometry * scale * scale)
    return result


def main():
    if not MANIFEST.exists():
        print(f"missing manifest: {MANIFEST} — run scripts/oct12-icon-weight-capture.mjs first")
        return 2
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    scale = manifest.get("scale", 2)

    groups = defaultdict(list)
    for surface in manifest["surfaces"]:
        png = BASE / f".flagship/upx-2026-10/icon-weight-{surface['id']}.png"
        if not png.exists():
            print(f"missing capture: {png}")
            continue
        img = Image.open(png)
        for glyph in surface["glyphs"]:
            result = measure(img, glyph["rendered"], scale, float(glyph.get("geometry") or 0))
            if not result:
                continue
            declared = None
            if glyph.get("stroke"):
                declared = float(glyph["stroke"]) * glyph["rendered"]["w"] / 24.0
            key = (glyph["family"], glyph["requestedSize"] or str(int(glyph["rendered"]["w"])))
            groups[key].append({**result, "name": glyph["name"], "surface": surface["id"], "stroke": glyph["stroke"], "declared": declared})

    print(f"{'family':<9} {'size':>5} {'n':>4} {'coverage':>9} {'thin_ink':>9} {'p90':>6}  declared stroke")
    rows = []
    for (family, size), samples in sorted(groups.items(), key=lambda kv: (kv[0][0], int(kv[0][1]))):
        cov = statistics.median(s["coverage"] for s in samples)
        thin = statistics.median(s["thin_ink"] for s in samples)
        p90s = [s["thin_ink_p90"] for s in samples if s["thin_ink_p90"] is not None]
        p90 = statistics.median(p90s) if p90s else None
        strokes = sorted({str(s["stroke"]) for s in samples if s["stroke"]})
        rows.append((family, int(size), cov, thin))
        print(
            f"{family:<9} {size:>5} {len(samples):>4} {cov * 100:>8.2f}% {thin:>8.2f}px "
            f"{(str(round(p90, 2)) + 'px') if p90 is not None else '-':>6}  {', '.join(strokes) or '-'}"
        )

    print("\nthe published weight rule, measured as the line the screen receives:")
    verdicts = []
    for (family, size), samples in sorted(groups.items(), key=lambda kv: (kv[0][0], int(kv[0][1]))):
        if family != "house":
            continue
        measured = [s["stroke_px"] for s in samples if s.get("stroke_px")]
        declared = [s["declared"] for s in samples if s.get("declared")]
        if not measured or not declared:
            continue
        got = statistics.median(measured)
        asked = statistics.median(declared)
        delta = got - asked
        verdict = "OK" if abs(delta) <= 0.16 else "MISMATCH"
        verdicts.append(verdict)
        print(
            f"  {size}px: rule asks {asked:.2f}px of line, the screen carries {got:.2f}px "
            f"(delta {delta:+.2f}) [{verdict}]  over {len(measured)} marks"
        )

    by_size = defaultdict(dict)
    for family, size, cov, thin in rows:
        by_size[size][family] = (cov, thin)
    print("\nthe comparison a reader actually experiences — drawn vs borrowed, same surface, same size:")
    for size in sorted(by_size):
        pair = by_size[size]
        if "house" in pair and "borrowed" in pair:
            hc, ht = pair["house"]
            bc, bt = pair["borrowed"]
            print(
                f"  {size}px: drawn thin ink {ht:.2f}px vs borrowed {bt:.2f}px "
                f"({(ht / bt - 1) * 100:+.0f}%), coverage {hc * 100:.2f}% vs {bc * 100:.2f}% "
                f"({(hc / bc - 1) * 100:+.0f}%)"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
