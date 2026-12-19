#!/usr/bin/env python3
"""Synthetic pictures for the sample documents (nothing from T602 or from anybody's documents):
PIC1.TIF (uncompressed 1 bit), PIC2.PCX, PIC3.BMP, PIC4.TIF (CCITT Group 4).
Not written: an 8 bit grey PackBits TIFF - the original T602 3.1 refuses it ("Spatny TIF soubor s obrazkem") and stops printing.
Usage: make-sample-pictures.py <outdir>"""
import sys, os
from PIL import Image, ImageDraw
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
def picture(w, h, grey=False):
    im = Image.new('L', (w, h), 255)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, w - 1, h - 1], outline=0, width=3)               # frame: shows cropping and the exact size
    d.polygon([(8, h - 8), (w // 2, 8), (w - 8, h - 8)], outline=0, width=3)   # triangle: shows rotation and mirroring
    d.ellipse([w // 2 - 14, h // 2, w // 2 + 14, h // 2 + 28], fill=0)
    d.text((10, 10), 'F', fill=0)                                       # a letter near the top left corner
    for i in range(0, w - 6, 10): d.line([i + 3, h - 14, i + 8, h - 14], fill=0, width=2)
    if grey:
        for x in range(0, w):
            for y in range(h // 2 - 10, h // 2 + 10):
                im.putpixel((x, y), min(im.getpixel((x, y)), int(255 * x / w)))
        return im
    return im.convert('1')
picture(160, 100).save(os.path.join(out, 'PIC1.TIF'), compression=None)
picture(160, 100).save(os.path.join(out, 'PIC2.PCX'))
picture(160, 100).save(os.path.join(out, 'PIC3.BMP'))
picture(160, 100).save(os.path.join(out, 'PIC4.TIF'), compression='group4')
