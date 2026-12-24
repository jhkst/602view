# Test documents

Synthetic T602 documents (all text is original or a public pangram, nothing comes from real documents), made by
`node tools/make-samples.js` and `python3 tools/make-sample-pictures.py samples/tests`. Each one was **printed with the original
Text602 3.1** (in an emulator, Epson printer emulation, 150 dpi PNG); the printouts are made locally into `print/<NAME>/pageN.png` (this folder is **not in the repository**: see below)
and `manifest.json` records the driver, the T602 switch and the number of pages. `test/samples.test.js` makes our rendering agree with them.

| Document | What it shows | T602 setup |
|---|---|---|
| `T01KEYB`, `T02LAT2`, `T03KOI8` | bytes 0x80-0xFF in the three code pages (`@CT 0/1/2`), Latin mode | EPS9 draft |
| `T04CYR` | Cyrillic mode (`/r`), Russian pangrams and the byte table | `/r`, EPSR9 ("AZBUKA") |
| `T05STYLE` | bold, italic, underline, wide, high, big, super/subscript | EPS9 draft |
| `T06PAGES` | `@PL/@MT/@MB`, `@HE` with `#`, `@FO` with `~`, `@PN 5`, three pages | EPS9 draft |
| `T07AUTO`, `T08OP` | automatic page number at the bottom, and none with `@OP` | EPS9 draft |
| `T09LH` | `@LH 6/4/3` line spacing (1, 1.5, 2) changed inside the document | EPS9 draft |
| `T10CP` | `@CP n` conditional page break and `.PA` | EPS9 draft |
| `T11MARG` | `@LM/@RM/@PO` (they do not move already wrapped text in the printout) | EPS9 draft |
| `T12SPEC` | tab, hard space 0xFE, formatting hyphen and soft line end 0x8D; lines starting with `.`. The 9-pin Epson driver prints a TAB as nothing (the editor shows 6 columns, so do we) | EPS9 draft |
| `T13FONTS` | elite, condensed and the six user fonts (plain on the Epson 9 pin draft) | EPS9 draft |
| `T14BOX` | a single line table (generated from its column widths) and blocks | EPS9 draft |
| `T15PICT` | `.PI` pictures: TIFF, PCX, BMP, rotation, inverse, left margin; a picture that does not fit moves to the next page | EPS24 LQ |
| `T16CMD` | lines T602 does not understand: a line starting with `.` is never printed, an unknown `@xx` is printed as text; `.pa` in lowercase breaks the page | EPS9 draft |
| `T17PG` | `@OP` switches the automatic page number off, `@PG` switches it on again (from the page it stands on, 7 pages) | EPS9 draft |
| `T19CAP` | 62 numbered lines, the 3rd one high: a page holds 49 lines (a high line counts as one), 2 pages | EPS9 draft |
| `T20END` | 49 lines, the last one fills the page, and the terminator of the last line makes a blank 2nd page | EPS9 draft |
| `T21LH` | `@LH 3`, `4`, `5`, `2` and `6` with high lines between them: the text stands at the top of its line, the gap is below it (`@LH 5` and `2` are single), a high line is `max(gap above, 2)` lines below the baseline above | EPS9 draft |
| `T22STAY` | styles that stay on over the ends of lines and pages, crossing toggles, `@LH` behind a page break, a high line of blanks, 3 pages | EPS9 draft |
| `T18MERGE` | a form with `@DF T18MERGE.DBF` (file next to it): 3 records, field widths, overflow into blanks, dates, logical values; 3 pages. The printout comes from a T602 build with K602 support | EPS9 draft |

## Two sets of printouts
* `print/` - printed by the **original Text602** (the standard 602view reproduces). **Not in the repository**: the printer fonts of Text602 draw them. `tools/compare-layout.py` and the page-count check of `test/samples.test.js` use them when present. The page counts are in
  `manifest.json`, the masks and hashes derived from the printouts are in `test/fixtures/`.
* `print-viewer/` - printed by **this program** (profile Clean, A4, 100 dpi grey PNG): regression references for the look of its own print. `npm run render-samples` rewrites them,
  `npm run check-render` compares a fresh rendering with them and checks the page counts against `manifest.json` (needs the `playwright` package with Chrome or Chromium, `pdftoppm` and
  ImageMagick `compare`). A different font or browser version can move pixels: review the change and rewrite the references on purpose.

The 9 pin driver draws pictures only as strips, the 24 pin one draws them whole, hence `T15PICT` uses `EPS24_LG`.
