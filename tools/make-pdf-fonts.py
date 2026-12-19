#!/usr/bin/env python3
"""Maintainer tool: makes the TrueType fonts that the native PDF / PNG / SVG writers embed (fonts/native/*.ttf).

  IBM Plex Mono (SIL OFL 1.1, the fonts/*.woff2 of this repository) converted to TrueType and cut down to the characters that
  the Text602 code pages can print (all code pages and both modes, plus ASCII and punctuation), and
  DejaVu Sans Mono (free licence, see THIRD-PARTY-NOTICES.md) cut down to the few characters Plex Mono does not have (Greek letters
  of the DOS table, a few math symbols). Needs python3 with fonttools and brotli:   python3 tools/make-pdf-fonts.py [dejavu-dir]

The result is committed, so users never need this tool. Character list: node tools/make-pdf-fonts.py is not needed, it is computed here
from 602reader.js through node."""
import os, subprocess, sys, json
from fontTools.ttLib import TTFont
from fontTools import subset

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'fonts', 'native')
DEJAVU = sys.argv[1] if len(sys.argv) > 1 else '/usr/share/fonts/truetype/dejavu'
STYLES = [('Regular', 'DejaVuSansMono.ttf'), ('Bold', 'DejaVuSansMono-Bold.ttf'),
          ('Italic', 'DejaVuSansMono-Oblique.ttf'), ('BoldItalic', 'DejaVuSansMono-BoldOblique.ttf')]

js = ("const {CharsetTable}=require('./602reader.js');const s=new Set();for(let c=32;c<127;c++)s.add(String.fromCharCode(c));"
      "for(const m of Object.values(CharsetTable))for(const t of Object.values(m))for(const ch of t)s.add(ch);"
      "for(const ch of '\\u00a0\\u00b7\\u2022\\u2013\\u2014\\u2018\\u2019\\u201c\\u201d\\u2026\\u20ac')s.add(ch);process.stdout.write([...s].join(''));")
chars = subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout
os.makedirs(OUT, exist_ok=True)

def cut(src, text, dst):
    opts = subset.Options()
    opts.layout_features = []            # no GSUB / GPOS: we place every glyph ourselves
    opts.hinting = False
    opts.notdef_outline = True
    opts.name_IDs = ['*']; opts.name_languages = ['*']
    opts.drop_tables += ['DSIG', 'GDEF', 'GSUB', 'GPOS', 'kern', 'hdmx', 'VDMX', 'LTSH', 'MATH', 'meta', 'STAT', 'gasp']
    font = TTFont(src)
    font.flavor = None
    s = subset.Subsetter(opts)
    s.populate(text=text)
    s.subset(font)
    font.save(dst)
    return font

for style, dv in STYLES:
    plex = TTFont(os.path.join(ROOT, 'fonts', 'IBMPlexMono-%s.woff2' % style))
    have = {chr(c) for c in plex.getBestCmap()}
    f = cut(os.path.join(ROOT, 'fonts', 'IBMPlexMono-%s.woff2' % style), chars, os.path.join(OUT, 'IBMPlexMono-%s.ttf' % style))
    miss = ''.join(c for c in chars if c not in have)
    g = cut(os.path.join(DEJAVU, dv), miss, os.path.join(OUT, 'DejaVuSansMono-%s-fallback.ttf' % style))
    print(style, 'Plex glyphs', f['maxp'].numGlyphs, os.path.getsize(os.path.join(OUT, 'IBMPlexMono-%s.ttf' % style)) // 1024, 'KB;',
          'fallback', repr(miss), g['maxp'].numGlyphs, os.path.getsize(os.path.join(OUT, 'DejaVuSansMono-%s-fallback.ttf' % style)) // 1024, 'KB')
json.dump({'chars': chars}, open(os.path.join(OUT, 'chars.json'), 'w'), ensure_ascii=False)
