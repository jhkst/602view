#!/usr/bin/env python3
"""Occupancy mask of a T602 EPS9-draft printout (150 dpi, 15 px per column): one string per text line, '#' = column has ink.
Enough to measure field widths of merged forms (leading/trailing blanks) without recognising the glyphs.
Usage: inkmask.py page.png  ->  lines of '#' and ' ' (column 0 = first column that has ink on any line)"""
import sys
import numpy as np
from PIL import Image

def masks(path, pitch=15):
    im = np.array(Image.open(path).convert('L')) < 128
    rows = np.where(im.any(1))[0]
    bands, s, p = [], rows[0], rows[0]
    for r in rows[1:]:
        if r - p > 5: bands.append((s, p)); s = r
        p = r
    bands.append((s, p))
    x0 = min(int(np.where(im[a:b + 1].any(0))[0].min()) for a, b in bands) - 2
    out = []
    for a, b in bands:
        cols = np.where(im[a:b + 1].any(0))[0]
        n = (int(cols.max()) - x0) // pitch + 1
        line = [' '] * n
        for c in cols: line[(int(c) - x0) // pitch] = '#'
        out.append(''.join(line))
    return out

if __name__ == '__main__':
    for l in masks(sys.argv[1]): print(l)
