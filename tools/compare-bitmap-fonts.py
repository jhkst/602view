#!/usr/bin/env python3
"""Compare the 8x15 glyphs of SCRR602.FON with every bitmap console font (PSF1/PSF2/raw) in a directory.
Usage: compare-bitmap-fonts.py <dir with fonts> <SCRR602.FON>
Compares a bitmap font with public console fonts (see docs/FORMAT.md): the console fonts of https://github.com/legionus/kbd (data/consolefonts)."""
import os,gzip,struct,json,sys
import numpy as np
def load(path):
    d=open(path,'rb').read()
    if d[:2]==b'\x1f\x8b': d=gzip.decompress(d)
    if d[:2]==b'\x36\x04':
        mode=d[2]; h=d[3]; n=512 if mode&1 else 256
        return h,8,[d[4+i*h:4+(i+1)*h] for i in range(n)]
    if d[:4]==b'\x72\xb5\x4a\x86':
        hs,flags,n,bpg,h,w=struct.unpack('<6I',d[8:32]) if False else struct.unpack('<IIIIII',d[8:32])
        hs=struct.unpack('<I',d[8:12])[0]; n,bpg,h,w=struct.unpack('<IIII',d[16:32])
        if w>8: return None
        return h,w,[d[hs+i*bpg:hs+(i+1)*bpg] for i in range(n)]
    if len(d)%256==0 and len(d)//256 in range(6,33):
        h=len(d)//256; return h,8,[d[i*h:(i+1)*h] for i in range(256)]
    return None
def arr(g,h):
    a=np.zeros((h,8),dtype=np.uint8)
    for y in range(min(h,len(g))):
        for x in range(8): a[y,x]=(g[y]>>(7-x))&1
    return a
scr=open(sys.argv[2] if len(sys.argv)>2 else 'SCRR602.FON','rb').read()
S=[arr(scr[c*15:(c+1)*15],15) for c in range(256)]
def jac(a,b):
    # best vertical alignment, allow glyph height differences
    best=0
    H=max(a.shape[0],b.shape[0])+8
    A=np.zeros((H,8),np.uint8); A[4:4+a.shape[0]]=a
    for dy in range(-4,5):
        B=np.zeros((H,8),np.uint8)
        for y in range(b.shape[0]):
            yy=4+y+dy
            if 0<=yy<H: B[yy]=b[y]
        i=(A&B).sum(); u=(A|B).sum()
        best=max(best,i/u if u else 1)
    return best
results=[]
FONTDIR=sys.argv[1] if len(sys.argv)>1 else 'kbd'
for name in sorted(os.listdir(FONTDIR)):
    f=load(FONTDIR+'/'+name)
    if not f: continue
    h,w,glyphs=f
    G=[arr(g,h) for g in glyphs]
    # ASCII 0x21..0x7e: SCRR glyph c vs same codepoint in candidate (ASCII is at the same place in nearly every font)
    s=[jac(S[c],G[c]) for c in range(0x21,0x7f) if c<len(G)]
    exact=sum(1 for x in s if x>=0.999)
    # position independent: best match anywhere in the candidate for every SCRR ASCII glyph
    anyb=[max(jac(S[c],g) for g in G[:256]) for c in range(0x30,0x3a)]  # digits only, quick
    results.append((sum(s)/len(s),exact,name,h,sum(anyb)/len(anyb)))
results.sort(reverse=True)
print('mean Jaccard(ASCII same code) | exact | font | height | digits best-anywhere')
for r in results[:12]: print('%.3f %3d %-28s %2d %.3f'%r)
print('... fonts compared:',len(results))
