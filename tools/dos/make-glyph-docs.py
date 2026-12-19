#!/usr/bin/env python3
"""Write GL0.602 / GL1.602 / GL2.602: bytes 0x20..0xFF, 16 per row, each row
starts with a blank so a row never begins with '.' or '@'. Usage: make-glyph-docs.py <dir>"""
import sys
for ct in (0, 1, 2):
    d = b'@CT %d\r\n@LM 1\r\n@RM 70\r\n@PL 30\r\n@MT 3\r\n@MB 3\r\n@LH 6\r\n' % ct
    for r in range(2, 16):
        d += b' ' + bytes(range(r * 16, r * 16 + 16)) + b'\r\n'
    open('%s/GL%d.602' % (sys.argv[1], ct), 'wb').write(d)
