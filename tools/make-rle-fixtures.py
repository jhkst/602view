#!/usr/bin/env python3
"""Maintainer tool: the two hand made RLE BMP files of test/fixtures/pictures (absolute runs padded to a word, delta moves, end markers).
ImageMagick does not write such runs, so they are built here; the truth PNGs are ImageMagick's decoding:
  convert q_rle8_abs.bmp -type TrueColor PNG24:q_rle8_abs_truth.png   (same for q_rle4_abs)"""
import os, struct
def bmp(w, h, bpp, comp, pal, data):
    pb = b''.join(struct.pack('<BBBB', b, g, r, 0) for r, g, b in pal)
    off = 14 + 40 + len(pb)
    return struct.pack('<2sIHHI', b'BM', off + len(data), 0, 0, off) + struct.pack('<IiiHHIIiiII', 40, w, h, 1, bpp, comp, len(data), 2835, 2835, len(pal), 0) + pb + data
pal = [(255, 255, 255), (0, 0, 0), (255, 0, 0), (0, 0, 255), (0, 200, 0), (255, 255, 0), (128, 128, 128), (0, 255, 255)] + [(i * 16, 255 - i * 16, i * 8) for i in range(8)]
d = bytes([10, 2]) + bytes([0, 0])                                                   # row 0 (bottom): 10 x colour 2
d += bytes([0, 3, 1, 3, 4, 0]) + bytes([7, 5]) + bytes([0, 0])                       # row 1: absolute run of 3 (padded), then 7 x colour 5
d += bytes([0, 4, 6, 7, 1, 2]) + bytes([2, 3]) + bytes([0, 2, 2, 0]) + bytes([2, 4]) + bytes([0, 0])   # row 2: absolute 4, 2 x 3, delta right 2, 2 x 4
d += bytes([0, 2, 3, 1]) + bytes([5, 1]) + bytes([0, 1])                             # row 3: delta right 3 down 1, 5 x 1 beyond the last row, end of bitmap
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test', 'fixtures', 'pictures')
open(os.path.join(here, 'q_rle8_abs.bmp'), 'wb').write(bmp(10, 4, 8, 1, pal, d))
e = bytes([12, 0x23]) + bytes([0, 0])                                                 # RLE4 row 0: 12 pixels alternating 2, 3
e += bytes([0, 5, 0x14, 0x56, 0x70, 0]) + bytes([7, 0x31]) + bytes([0, 0])            # row 1: absolute run of 5 nibbles (3 bytes + 1 padding), then 7 pixels
e += bytes([0, 2, 4, 0]) + bytes([8, 0x45]) + bytes([0, 1])                           # row 2: delta right 4, 8 pixels 4, 5, ...
open(os.path.join(here, 'q_rle4_abs.bmp'), 'wb').write(bmp(12, 3, 4, 2, pal[:16], e))
