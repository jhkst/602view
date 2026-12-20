# Third-party notices

602view itself is under the MIT License (`LICENSE`). It bundles, uses or refers to the following.

## Bundled in the repository and in the published site

| Component | Where | License |
|---|---|---|
| **IBM Plex Mono** (Regular, Bold, Italic, Bold Italic, WOFF2) | `fonts/`, embedded by the HTML export of the command line tool | SIL Open Font License 1.1, copyright IBM Corp. The full text is in `fonts/LICENSE-IBM-Plex-OFL.txt` and must stay with the font files. |
| **Courier Prime** (Regular, Bold, Italic, Bold Italic, WOFF2) | `fonts/CourierPrime-*.woff2`, the Courier of the profiles of paper printers in the viewer | SIL Open Font License 1.1, copyright 2015 The Courier Prime Project Authors. The full text is in `fonts/LICENSE-Courier-Prime-OFL.txt` and must stay with the font files. |
| **DejaVu Sans Mono** (4 styles, cut down to the characters IBM Plex Mono lacks) | `fonts/native/DejaVuSansMono-*-fallback.ttf`, embedded in the PDF and SVG output | Bitstream Vera licence with the public-domain DejaVu changes; copyright (c) 2003 Bitstream, Inc. The text is in `fonts/native/LICENSE-DejaVu.txt`. |
| **IBM Plex Mono** as TrueType, cut down to the characters of the Text602 code pages | `fonts/native/IBMPlexMono-*.ttf` (made from the WOFF2 files above by `tools/make-pdf-fonts.py`), embedded in the PDF and SVG output | SIL Open Font License 1.1 as above |

## Used when developing or running the command line tool (installed by `npm install`, not bundled)

| Component | Used for | License |
|---|---|---|
| **jsdom** and its dependencies | development only: the tests compare the small DOM of the converter with it; it is not part of the package | MIT and others; see `node_modules/*/LICENSE` after `npm install` |
| Google Chrome / Chromium, `pdftotext` and `pdftoppm` (poppler), ImageMagick | optional: `--engine chrome`, comparing the engines, `npm run render-samples` | their own licenses; nothing of them is distributed here |

## Text602 and Software602

Text602 (T602) is a product of Software602. 602view is an independent implementation and is not affiliated with or endorsed by Software602.
It contains **no code, fonts or data files of Text602**. What the repository records about the original program is *measured behaviour*
(page layout, command semantics, which byte prints as which character) and hashes and ink masks of rendered glyphs used by the tests, never the
glyph bitmaps themselves. The bitmap screen font of Text602 (`SCRR602.FON`) is not used.

Printouts made by the original Text602 3.1 (`samples/tests/print/`) are drawn with Text602's own printer fonts and are therefore **not in the repository**
(`.gitignore`); you can make them with your copy of Text602 (see `samples/tests/README.md`). The GitHub Pages build leaves the folder out unless
`--with-t602-prints` is given.

## How the file format was learned

The format and the behaviour of Text602 were found out by **reverse engineering** (looking at documents and at what the original program does) and from the original printed book about
Text602, *TEXT602 - textový editor : (verze 3.00) : uživatelská příručka*, which describes part of the format. The character set tables are checked glyph by glyph against the original program.
No source code of other converters was copied; those listed under *Related projects* in the README were studied as references of the file format.
