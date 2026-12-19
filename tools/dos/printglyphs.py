#!/usr/bin/env python3
"""Cut the printed glyph of every byte 0x20..0xFF out of a T602 printout (EPS9 draft, 150 dpi) of GL<n>.602:
14 rows (bytes 0x20..0xFF, 16 per row; each row starts with a blank). Fixed grid: row pitch 30 px, char pitch 15 px.
Usage: printglyphs.py page1.png  ->  JSON {byte: 'blank' | <hash of the bitmap>}"""
import sys, json, hashlib
import numpy as np
from PIL import Image

def glyphs(path):
    im = np.array(Image.open(path).convert('L')) < 128
    y0 = int(np.where(im.any(1))[0].min())
    row1 = im[y0 - 10 + 30: y0 + 20 + 30]               # row of '0123456789:;<=>?'
    s0 = int(np.where(row1.any(0))[0].min())
    x0 = s0 - 3
    out = {}
    for ri in range(14):
        for ci in range(16):
            b = 0x20 + ri * 16 + ci
            cell = im[y0 - 10 + 30 * ri: y0 + 20 + 30 * ri, x0 + 15 * ci: x0 + 15 * ci + 15]
            out[b] = 'blank' if not cell.any() else hashlib.sha1(np.packbits(cell).tobytes()).hexdigest()[:10]
    return out

if __name__ == '__main__':
    print(json.dumps(glyphs(sys.argv[1])))
