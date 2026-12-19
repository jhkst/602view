#!/usr/bin/env python3
"""Synthetic dBase III file and Text602 form for measuring the mail merge of the original T602 (@DF, $(:FIELD)).
Usage: make-merge-samples.py <outdir> [encoding]   writes MERGE.DBF and MERGE.602 (all data is made up)"""
import struct, sys, os, datetime
out = sys.argv[1]; enc = sys.argv[2] if len(sys.argv) > 2 else 'cp852'

def dbf(path, fields, records, enc):
    """fields: [(name, type, length, decimals)], records: [(deleted, [values as str])]"""
    rlen = 1 + sum(f[2] for f in fields)
    hlen = 32 + 32 * len(fields) + 1
    h = struct.pack('<BBBBIHH', 3, 124, 1, 1, len(records), hlen, rlen) + bytes(20)
    for n, t, l, d in fields:
        h += n.encode().ljust(11, b'\0') + t.encode() + bytes(4) + bytes([l, d]) + bytes(14)
    h += b'\r'
    body = b''
    for deleted, vals in records:
        body += b'*' if deleted else b' '
        for (n, t, l, d), v in zip(fields, vals):
            b = v.encode(enc)
            body += (b.rjust(l) if t == 'N' else b.ljust(l))[:l]
    open(path, 'wb').write(h + body + b'\x1a')

fields = [('NAME', 'C', 10, 0), ('CITY', 'C', 6, 0), ('AMT', 'N', 8, 2), ('QTY', 'N', 4, 0), ('DAT', 'D', 8, 0), ('OK', 'L', 1, 0)]
records = [
    (False, ['Alice', 'Praha', '12.50', '3', '20240131', 'T']),
    (False, ['Bob', 'Brno', '-7.25', '12', '20231205', 'F']),
    (False, ['Cecilie X', 'Ostrav', '1234.50', '0', '', '?']),
    (True,  ['Deleted', 'Nowhere', '1.00', '1', '20000101', 'T']),
    (False, ['  Dan  ', '', '0.00', '7', '19991231', 'T']),
]
os.makedirs(out, exist_ok=True)
dbf(os.path.join(out, 'MERGE.DBF'), fields, records, enc)
form = ['@CT 0', '@PL 20', '@MT 3', '@MB 3', '@OP', '@LH 6', '@DF MERGE.DBF',
        '1 name:[$(:NAME)]', '2 city:[$(:CITY)]', '3 amt:[$(:AMT)]', '4 qty:[$(:QTY)]', '5 date:[$(:DAT)]', '6 logical:[$(:OK)]',
        '7 lower:[$(:name)]', '8 nofield:[$(:NOPE)]', '9 other:[$(NAME:)]', '10 text x $(:NAME) y $(:CITY) z', 'end']
open(os.path.join(out, 'MERGE.602'), 'wb').write(('\r\n'.join(form) + '\r\n').encode('ascii'))
# second data set: field width rules (spaces around the placeholder, long values, adjacent fields)
fields2 = [('NAME', 'C', 10, 0), ('DESCR', 'C', 30, 0), ('AMT', 'N', 8, 2), ('DAT', 'D', 8, 0), ('OK', 'L', 1, 0)]
records2 = [
    (False, ['Alice', 'The quick brown fox jumps over', '12.50', '20240131', 'T']),
    (False, ['Bob', 'short', '-7.25', '20231205', 'F']),
    (False, ['Cecilie X', 'a longer text for the end', '1234.50', '', 'T']),
]
dbf(os.path.join(out, 'MERGE2.DBF'), fields2, records2, enc)
form2 = ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@OP', '@LH 6', '@DF MERGE2.DBF',
         'a:[$(:NAME)   ]b', 'b:[$(:NAME)]', 'c:$(:NAME)', 'd:[   $(NAME:)]', 'e:[$(NAME:)   ]',
         'f:[$(:DESCR)]', 'g:[$(:DESCR)         ]', 'h:[$(:AMT)  ]', 'i:[$(:DAT)   ]', 'j:[$(:DAT)         ]',
         'k:[$(:OK)   ]', 'm:[$(:NAME)$(:AMT)]', 'n:[$(AMT:)]', 'o:[$(DAT:)  ]', 'end']
open(os.path.join(out, 'MERGE2.602'), 'wb').write(('\r\n'.join(form2) + '\r\n').encode('ascii'))
print('written', out)
