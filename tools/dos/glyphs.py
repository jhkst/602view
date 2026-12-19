#!/usr/bin/env python3
"""Cut the 14x16 glyph grid out of T602 screenshots (see make-glyph-docs.py/shot.sh)
and write per-byte glyph hashes. Usage: glyphs.py out.json NAME=shot.png ...
Hashes (not bitmaps) are stored so no font data is committed."""
import sys, json, hashlib
from PIL import Image
import numpy as np
out = {}
for arg in sys.argv[2:]:
    name, png = arg.split('=')
    im = np.array(Image.open(png).convert('L')) < 128
    m = {}
    for r in range(14):
        for c in range(16):
            cell = im[243 + 15 * r: 258 + 15 * r, 208 + 8 * c: 216 + 8 * c]
            b = 0x20 + 16 * r + c
            m[b] = hashlib.sha1(np.packbits(cell).tobytes()).hexdigest()[:10] if cell.any() else 'blank'
    out[name] = m
json.dump(out, open(sys.argv[1], 'w'), indent=0)
