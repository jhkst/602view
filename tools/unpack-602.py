#!/usr/bin/env python3
"""Unpack the *.EX@ / *.PAK files of the Software602 install disks (D_1, D_2, SUPL_D1 of T602 3.x): an LZSS of the Okumura kind
(flag byte, LSB first, 1 = literal; a match is two bytes: offset low 8 bits, then offset high 4 bits + length-3 in the low 4 bits;
4096-byte ring buffer filled with blanks, writing starts at 4078). Executables come out as plain MZ files (verified on K602.EX@
against K602.EXE: same header layout, the build is a different one). *.PAK archives are not split into files here.
Usage: unpack-602.py <in.EX@> <out.EXE>"""
import sys

def unpack(d, limit=16 << 20):
    N, F = 4096, 18
    ring = bytearray(b' ' * N); r = N - F
    out = bytearray(); i = 0
    while i < len(d) and len(out) < limit:
        flags = d[i]; i += 1
        for bit in range(8):
            if i >= len(d): break
            if flags >> bit & 1:
                c = d[i]; i += 1; out.append(c); ring[r] = c; r = (r + 1) % N
            else:
                if i + 1 >= len(d): i = len(d); break
                b1, b2 = d[i], d[i + 1]; i += 2
                off = b1 | (b2 & 0xF0) << 4
                for k in range((b2 & 0x0F) + 3):
                    c = ring[(off + k) % N]; out.append(c); ring[r] = c; r = (r + 1) % N
    return bytes(out)

if __name__ == '__main__':
    data = open(sys.argv[1], 'rb').read()
    out = unpack(data)
    open(sys.argv[2], 'wb').write(out)
    print(len(data), '->', len(out), 'bytes', '(MZ executable)' if out[:2] == b'MZ' else '(not an MZ file)')
