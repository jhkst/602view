#!/usr/bin/env python3
"""Measure printed page PNGs from print.sh: per page, text line top y (in 1/150 in), x range.
Usage: pageinfo.py <dir>   -> JSON list of {page, lines:[y...], xmin, xmax}"""
import sys, glob, json, re
from PIL import Image
import numpy as np
out = []
for f in sorted(glob.glob(sys.argv[1] + '/page*.png'), key=lambda s: int(re.findall(r'(\d+)\.png', s)[0])):
    im = np.array(Image.open(f).convert('L')) < 128
    rows = np.where(im.any(1))[0]
    if len(rows) == 0:
        out.append({'page': f, 'lines': [], 'xmin': None, 'xmax': None}); continue
    # line slots on a 30 px grid starting at y=45 (6 lpi in the emulation); box drawing merges rows
    groups = sorted(set(int((r - 45) // 30) for r in rows))
    cols = np.where(im.any(0))[0]
    out.append({'page': f.split('/')[-1], 'lines': groups, 'xmin': int(cols.min()), 'xmax': int(cols.max())})
print(json.dumps(out))
