#!/usr/bin/env python3
"""Audit of our layout against the printouts of the ORIGINAL T602 (samples/tests/print), line by line.
For every page of every sample document: the T602 raster (EPS9/EPS24 emulation, 150 dpi: column pitch 15 px, line pitch 30 px resp. 25 px)
is reduced to text lines (vertical slot relative to the first line, first and last inked column, left margin = 5 columns) and
compared with what 602view's text output says (slot = row of the text, first and last non-blank column).
Usage: compare-layout.py [--check] [NAME ...]
  --check  exit 1 if there is a difference that is not in KNOWN below (used by test/layout.test.js). Needs Python with PIL and numpy."""
import sys, os, json, subprocess, glob
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = os.path.join(ROOT, 'samples', 'tests')
manifest = json.load(open(os.path.join(S, 'manifest.json')))
check = '--check' in sys.argv
only = [a for a in sys.argv[1:] if not a.startswith('--')]

def raster_lines(png, pitch, left_px=76):
    """slots of one line pitch on a grid anchored at the first ink row: [(slot, first col, last col)] for slots that carry ink"""
    im = np.array(Image.open(png).convert('L')) < 200
    rows = np.where(im.any(1))[0]
    if len(rows) == 0: return []
    a0 = int(rows.min()) - 6
    out = []
    for k in range(0, (im.shape[0] - a0) // pitch + 1):
        band = im[a0 + k * pitch: a0 + (k + 1) * pitch]
        if not band.any(): continue
        cols = np.where(band.any(0))[0]
        out.append((k, (int(cols.min()) - left_px) // 15, (int(cols.max()) - left_px) // 15))
    return out

def our_lines(name, flags):
    args = ['node', os.path.join(ROOT, 'bin', '602view.js'), os.path.join(S, name + '.602'), '--margin', '0', '--page-separator', '\f']
    if flags == '/r': args.append('-c')
    txt = subprocess.run(args, capture_output=True, text=True, check=True).stdout
    pages = txt.split('\f')
    res = []
    for pg in pages:
        lines = pg.split('\n')
        res.append([(i, len(l) - len(l.lstrip(' ')), len(l.rstrip()) - 1) for i, l in enumerate(lines) if l.strip()])
    return res


# Differences that are understood and are NOT bugs of the viewer: (document, page, row) -> why. Rows count text lines of a page from 0.

KNOWN = {
    ('T04CYR', 1, 6): 'a wide line is longer than the page: T602 clips it at the paper edge (column 79), our text form is not clipped',
    ('T05STYLE', 1, 6): 'the first glyph of a wide line starts one column left in the T602 dot raster',
    ('T06PAGES', 1, 0): 'the header is printed by T602 with dots too faint for the threshold', ('T06PAGES', 2, 0): 'faint header', ('T06PAGES', 3, 0): 'faint header',
    ('T07AUTO', 1, 29): 'the automatic page number is printed with faint dots', ('T07AUTO', 2, 29): 'faint page number',
    ('T12SPEC', 1, 3): 'the 9-pin Epson driver of T602 prints a TAB (0x09) as nothing; the editor shows 6 columns and so do we',
    ('T14BOX', 1, 13): 'block characters overhang the cell by a dot in the T602 raster',
}
# whole pages that cannot be compared on a grid of single line slots
KNOWN_PAGES = {
    ('T09LH', 1): 'line spacing 1.5 and 2 (not whole slots of 30 px)',
    ('T22STAY', 1): 'line spacing 2 (not whole slots of 30 px); the lines are checked in test/samples.test.js',
    ('T22STAY', 3): 'line spacing 1.5',
    ('T21LH', 1): 'line spacing 1.5 and 2 (not whole slots of 30 px); the steps are measured in test/native.test.js',
    ('T15PICT', 1): 'pictures (rasters of images, the text export has only a marker)', ('T15PICT', 2): 'pictures',
}
if not os.path.isdir(os.path.join(S, 'print')):
    sys.exit('samples/tests/print/ (printouts of the original T602) is not in the repository, see samples/tests/README.md')
problems = 0
unexpected = 0
for name, m in manifest.items():
    if only and name not in only: continue
    pngs = sorted(glob.glob(os.path.join(S, 'print', name, 'page*.png')), key=lambda f: int(f.split('page')[-1][:-4]))
    pitch = 25 if m['driver'] == 'EPS24_LG' else 30
    ours = our_lines(name, m['flags'])
    for pi, png in enumerate(pngs):
        r = raster_lines(png, pitch)
        o = ours[pi] if pi < len(ours) else []
        if not r and not o:
            print(f'{name} p{pi+1}: OK  (a blank page on both sides)'); continue
        if not r or not o:
            print(f'{name} p{pi+1}: raster lines {len(r)}, our lines {len(o)}'); problems += 1; continue
        ours_by_row = {i: (a, b) for i, a, b in o}
        raster_by_k = {k: (a, b) for k, a, b in r}

        def compare(shift):
            """shift: raster slot k belongs to our row k - shift. Returns the list of real differences."""
            msgs = []
            rows = sorted(set(ours_by_row) | {k - shift for k in raster_by_k})
            for row in rows:
                t, u = raster_by_k.get(row + shift), ours_by_row.get(row)
                if t is None:
                    msgs.append((row, f'row {row}: ours {u[0]}-{u[1]}, nothing in T602')); continue
                if u is None:
                    # the lower half of a high/big line continues in the next slot
                    if ours_by_row.get(row - 1) is not None and raster_by_k.get(row - 1 + shift) is not None: continue
                    msgs.append((row, f'row {row}: T602 has {t[0]}-{t[1]}, ours is empty')); continue
                # wide/high/big text is always wider in T602 than its text form; clipping makes T602 end at column 79 at most.
                if t[0] != u[0] or u[1] > t[1]: msgs.append((row, f'row {row}: columns T602 {t[0]}-{t[1]} / ours {u[0]}-{u[1]}'))
            return msgs
        # Anchor: the first inked row, or the last one (T602 prints a header / page number with dots too faint for a threshold).
        first = min(raster_by_k) - min(ours_by_row)
        last = max(raster_by_k) - max(ours_by_row)
        shift, msgs = min(((sh, compare(sh)) for sh in {first, last}), key=lambda x: len(x[1]))
        if (name, pi + 1) in KNOWN_PAGES:
            print(f'{name} p{pi+1}: not compared ({KNOWN_PAGES[(name, pi + 1)]})'); continue
        bad = [(r_, t_) for r_, t_ in msgs if (name, pi + 1, r_) not in KNOWN]
        shown = [t_ + ('' if r_ in {b for b, _ in bad} else '   [known: ' + KNOWN[(name, pi + 1, r_)] + ']') for r_, t_ in msgs]
        print(f'{name} p{pi+1}: ' + ('OK  (%d lines)' % len(o) if not msgs else '; '.join(shown[:8]) + (f' (+{len(shown)-8} more)' if len(shown) > 8 else '')))
        problems += bool(bad); unexpected += len(bad)
print('pages with unexpected differences:', problems)
if check and unexpected: sys.exit(1)
