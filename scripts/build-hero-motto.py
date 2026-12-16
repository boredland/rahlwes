"""Writes src/components/hero-motto.ts: the motto the pencil writes under the home portrait.

    python3 -m venv /tmp/hv && /tmp/hv/bin/pip install Hershey-Fonts
    /tmp/hv/bin/python scripts/build-hero-motto.py

The letters are Hershey's single-stroke "cursive" (public domain), so each one is a line a pen
can follow rather than an outline to fill. Pencil and ink share one list of points: the strokes
are the polylines through them, and the pencil's keyframes visit the same points at times spaced
by arc length, so its tip stays on the growing line at every width.
"""

import math
from pathlib import Path

from HersheyFonts import HersheyFonts

MOTTOS = {'de': 'Spuren lesen', 'en': 'Reading traces', 'fr': 'Lire les traces'}

# In the portrait's 100 x 150 units. The descenders end just above the bottom edge and the
# x-height stays under her sandals (they end at about y 139).
SCALE = 1.2
LEFT = 25.5
BOTTOM = 148.6
# Where the pencil's tip rests, from Hero.astro: a translate of (x - REST_X, y - REST_Y) cqi
# puts it on (x, y).
REST_X, REST_Y = 23.1, 146
# Below this the polyline looks no different at the largest frame (480 px, 4.8 px per unit).
TOLERANCE = 0.08

DURATION = 6.2  # s, the whole pencil animation
LEAD = 0.11  # lift and travel to the first letter
TAIL = 0.27  # lift and return to rest
PEN_UP_SPEED = 2.5  # moving between strokes, relative to writing


def strokes(text):
    font = HersheyFonts()
    font.load_default_font('cursive')
    font.normalize_rendering(10)
    lines = [((a[0], a[1]), (b[0], b[1])) for a, b in font.lines_for_text(text)]
    out = []
    for a, b in lines:
        if out and math.dist(out[-1][-1], a) < 1e-6:
            out[-1].append(b)
        else:
            out.append([a, b])
    return [[(LEFT + x * SCALE, BOTTOM - y * SCALE) for x, y in s] for s in out]


def simplify(points, tol):
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    ab = math.dist(a, b)
    best, index = 0.0, 0
    for i, p in enumerate(points[1:-1], 1):
        if ab < 1e-9:
            d = math.dist(a, p)
        else:
            d = abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / ab
        if d > best:
            best, index = d, i
    if best <= tol:
        return [a, b]
    return simplify(points[: index + 1], tol)[:-1] + simplify(points[index:], tol)


def length(points):
    return sum(math.dist(p, q) for p, q in zip(points, points[1:]))


def n(value):
    if abs(value) < 0.005:
        return '0'
    return f'{value:.2f}'.rstrip('0').rstrip('.')


def build(text):
    lines = [simplify(s, TOLERANCE) for s in strokes(text)]
    ink = sum(length(s) for s in lines)
    hops = sum(math.dist(p[-1], q[0]) for p, q in zip(lines, lines[1:])) / PEN_UP_SPEED
    per_unit = (1 - LEAD - TAIL) / (ink + hops)

    t = LEAD
    keys, paths = [], []
    for i, line in enumerate(lines):
        if i:
            t += math.dist(lines[i - 1][-1], line[0]) / PEN_UP_SPEED * per_unit
        start = t
        for j, p in enumerate(line):
            if j:
                t += math.dist(line[j - 1], p) * per_unit
            keys.append((t, p))
        d = 'M' + ' '.join(f'{n(x)} {n(y)}' for x, y in line)
        paths.append({'d': d, 'start': round(start * DURATION, 3), 'length': round((t - start) * DURATION, 3)})

    # Consecutive points at the same time would collapse into one keyframe; the later is dropped.
    seen = set()
    frames = []
    for i, (time, (x, y)) in enumerate(keys):
        pct = f'{time * 100:.3f}'.rstrip('0').rstrip('.')
        if pct in seen:
            continue
        seen.add(pct)
        extra = ''
        if i == 0:
            extra = ';rotate:0deg'
        elif i == len(keys) - 1:
            extra = ';rotate:0deg;animation-timing-function:var(--ease-smooth-out)'
        frames.append(f'{pct}%{{translate:{n(x - REST_X)}cqi {n(y - REST_Y)}cqi{extra}}}')

    # Lift (5%), travel to the first letter, write at an even pace, then lift off the last
    # letter and return to rest. Between the letters every step is linear.
    last = keys[-1][1]
    lift = (1 - TAIL) * 100 + 7
    keyframes = (
        '@keyframes pencil{'
        '0%{translate:0 0;rotate:0deg;animation-timing-function:var(--ease-smooth-out)}'
        '5%{translate:-1cqi -4cqi;rotate:-8deg;animation-timing-function:ease-in-out}'
        + ''.join(frames)
        + f'{lift:g}%{{translate:{n(last[0] - REST_X + 2)}cqi {n(last[1] - REST_Y - 6)}cqi;rotate:10deg;animation-timing-function:ease-in-out}}'
        '100%{translate:0 0;rotate:0deg}}'
    )
    return {'text': text, 'paths': paths, 'keyframes': keyframes, 'right': round(max(x for s in lines for x, _ in s), 1)}


def main():
    out = [
        '// Written by scripts/build-hero-motto.py; change the motto there, not here.',
        '',
        "import type { Locale } from '@i18n/config'",
        '',
        '/** Seconds, for the pencil; the ink of each stroke is timed in `paths`. */',
        f'export const MOTTO_DURATION = {DURATION}',
        '',
        'export const MOTTO = {',
    ]
    for locale, text in MOTTOS.items():
        m = build(text)
        print(locale, text, 'paths', len(m['paths']), 'keyframes', len(m['keyframes']), 'right', m['right'])
        out.append(f'  {locale}: {{')
        out.append(f"    text: '{m['text']}',")
        out.append('    paths: [')
        for p in m['paths']:
            out.append(f"      {{ d: '{p['d']}', start: {p['start']}, length: {p['length']} }},")
        out.append('    ],')
        out.append(f"    keyframes: '{m['keyframes']}',")
        out.append('  },')
    out.append('} satisfies Record<Locale, { text: string; paths: { d: string; start: number; length: number }[]; keyframes: string }>')
    target = Path(__file__).resolve().parent.parent / 'src/components/hero-motto.ts'
    target.write_text('\n'.join(out) + '\n')


main()
