# 602view

**Open, read, print and convert documents of the DOS word processor Text602 (`.602`, `.t602`) in a browser or on the command line.**
Pages, headers and footers, text styles, pictures and the Czech and Russian code pages come out the way the original program printed them.
Nothing is uploaded and nothing has to be installed to read a file.

<p>
  <img src="samples/tests/print-viewer/T05STYLE/page1.png" width="330" alt="Text styles">
  <img src="samples/tests/print-viewer/T06PAGES/page1.png" width="330" alt="Header, footer and page number">
</p>
<sub>Pages printed by 602view (profile <i>Clean</i>, A4) from the synthetic documents in <code>samples/tests</code>.</sub>

**Česky:** 602view otevře dokumenty z textového editoru Text602 (`.602`) přímo v prohlížeči (stačí otevřít `index.html`, nic se nenahrává)
nebo je převede z příkazové řádky na text, HTML, PDF, SVG a PNG (bez prohlížeče, vlastním kódem). Stránkování, hlavičky a patičky, styly písma, obrázky i znakové sady
(KEYBCS2, Latin 2, KOI8-CS, azbuka) odpovídají tomu, jak dokument tiskl originální Text602 3.1.

## Quick start
* **Browser:** open `index.html` (no build, no server, no network), choose the `.602` file; to see `.PI` pictures choose them in the same
  selection. Pick the charset mode and a printer, the document is drawn again at once. *Print* gives one A4 sheet per Text602 page.
  The online version is at <https://jhkst.github.io/602view/>.
* **Command line** (Node.js 22 or newer, no dependencies to install):
  ```
  node bin/602view.js letter.602 -o letter.pdf
  ```

## Viewer
| Control | What it does |
|---|---|
| Open | the document, and the pictures its `.PI` lines name and the `.DBF` of a form, chosen together (or drop them on the page, folders too) |
| Examples | the synthetic documents of `samples/tests` (when the page is served from a web server) |
| Printer | a [printer profile](#printer-profiles) (page size, font, what the printer can do); the menu `...` says what the chosen one does |
| Latin / Cyrillic | the code page mode; Cyrillic is what Text602 does when started with the `/r` switch |
| Print | one A4 sheet per Text602 page; the bar is not printed |
| `...` menu | your own font file (TTF, OTF, WOFF, WOFF2) in place of the profile's font, kept until the page is reloaded; *Pictures as Text602*: only the pictures Text602 itself shows (black and white), the others get a frame that says why (see [Pictures](#pictures)) |

The page works on a phone as well: on a narrow window the sheet shrinks to the width of the window, and Examples and Print move into the `...` menu, which opens from the bottom. The colours follow the light or dark setting of the system.

Links such as `index.html?doc=samples/tests/T05STYLE.602&cyr=1&profile=a4-paper` open a document straight away (needs a web server; the
pictures named in the document are fetched from the same folder).

What you see is what Text602 *printed*: the editor-only things (end of line marks, ruler, menus, screen font) are not drawn. Every page is drawn as an A4 sheet (a page with more lines than the sheet takes is squeezed, as in print); the `editor` profile shows the window of the editor instead.

## Command line
`bin/602view.js` runs the same reader and page builder as the viewer, without a browser (`npm link` or `npm install -g .` installs it as `602view`).

```
602view letter.602                          # plain text to the terminal
602view letter.602 -o letter.html           # one self-contained HTML file (fonts and pictures embedded)
602view letter.602 -o letter.pdf -p a4-paper
602view letter.602 -o page.png              # page-1.png, page-2.png ... (100 dpi)
602view letter.602 -o page.svg              # page-1.svg ... (letters as outlines, no font needed)
602view -c ruska.602 -o ruska.txt           # Cyrillic mode
cat letter.602 | 602view -                  # standard input
```

| Option | |
|---|---|
| `-f, --format text\|html\|pdf\|svg\|png` | default: from the extension of `-o`, else `text` |
| `-o, --output file` | default: standard output (svg, png: one file per page, `page.png` -> `page-1.png`, `page-2.png`) |
| `-p, --profile id` | printer profile, see `--list-profiles` (default `clean`) |
| `-c, --cyrillic` | Cyrillic mode |
| `-d, --pictures dir` | where the pictures are (default: next to the document) |
| `--t602-pictures` | draw only the pictures Text602 shows; the others become a framed placeholder with a warning |
| `--data dir` | where the `.DBF` file of a form with `@DF` is (default: next to the document); see [Mail merge](#mail-merge) |
| `--include-deleted` | also print records marked as deleted (mail merge) |
| `--margin n`, `--page-separator s` | text format: left margin in columns, string between pages (default form feed) |
| `--engine native\|chrome` | pdf, png: `native` (default) is drawn by this package, `chrome` by an installed Chrome |
| `--dpi n` | png: resolution (default 100) |
| `--no-embed-fonts` | html: do not embed IBM Plex Mono |
| `--list-profiles`, `-v, --version`, `-h, --help` | list the printer profiles, print the version, print the usage |

Exit codes: 0 ok, 1 error, 2 no input, 66 file not found. The text output keeps pages, headers, footers and page numbers; a picture is a `[FILE]` marker with room for its height.

PDF, SVG and PNG need no browser and no other program. The page is laid out on the grid of the printer profile (`602layout.js`) and written by `602pdf.js`
(embedded TrueType fonts, selectable text), `602svg.js` (letters as outlines) and `602raster.js` (anti-aliased bitmap). IBM Plex Mono is used for every profile, with a cut of DejaVu Sans Mono
for the few DOS characters Plex lacks (φ, σ, Ω ...). `--engine chrome` makes PDF and PNG through an installed Google Chrome or Chromium (`CHROME_BIN` may point to it; PNG also needs
`pdftoppm`); `node tools/compare-engines.js --profiles all` compares the two outputs word by word.

## Library and desktop integration
```js
const t602 = require('602view');
t602.toText(buffer);  t602.toHtml(buffer, { profile: 'a4-paper' });  t602.toPdf(buffer, 'out.pdf');
```
`toSvg`, `toPng`, the reader and the data modules (`602view/reader` ...) are exported too. As an installed web app (Chrome, Edge) `.602` and `.t602` files open from the file manager;
the MIME type `application/x-t602`, a libmagic fragment and a `.desktop` entry are in `integration/`. Details: [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Printer profiles
Text602 documents were made for printers, so the look depends on one. A profile is plain data in `602profiles.js`: page and font, which text styles the printer can do, and what the six
printer-defined user fonts (UZV 1-6) mean. A profile changes the look, never the layout.

| id | |
|---|---|
| `clean` (default) | a quiet page for reading, all text styles |
| `editor` | the bold 8 x 15 pixel look of the Text602 window, without the editor-only marks |
| `a4-paper` | true size A4, 10 cpi and 6 lpi |
| `epson9-draft`, `epson24-lq` | Epson 9-pin draft, Epson 24-pin letter quality |
| `hp-laserjet`, `canon-lbp` | HP LaserJet II (PCL), Canon LBP-4 Plus (CaPSL) with its user fonts (shadow, outline, inverse, ...) |
| `bubblejet-lq`, `starjet-color` | Canon BubbleJet BJ10sx, StarJet SJ-144 (colour) |
| `ascii-plain` | a plain text printer: no accents, no styles |

A new printer is one more object in that list.

## What is supported
**Control codes in the text:** bold, italic, underline, wide, high, big, superscript, subscript, elite, condensed, user fonts 1-6, soft line end, formatting hyphen, hard space, tab.

**Commands:** `@CT` code page, `@PL` page length, `@MT` `@MB` margins, `@LH` line spacing (1, 1.5, 2), `@HE` `@FO` header and footer (`#` = page number), `@PN` first page number,
`@OP` and `@PG` automatic page number off and on, `@PA` and `.PA` page break, `@CP n` conditional page break, `.PI` picture, `@DF` `@RP` `@NT` mail merge. The other commands of Text602
(`@LM` `@RM` `@PO` `@TB` `@ST` ...) are read and, as in the original, do not change a printout; a line starting with `.` is not printed, an unknown `@xx` line is printed as text.

**Code pages:** KEYBCS2 (Kamenický), Latin 2 and KOI8-CS, each in Latin and in Cyrillic mode. The tables are those of Text602, which draws some positions differently from the published code pages.

The format and the behaviour of the original program are described in [docs/FORMAT.md](docs/FORMAT.md). Documents of the old Text602 1.00 and of 3.x are read alike; a newer **602Text**
document of 602Pro or 602PC SUITE (same extension, an OLE2 file), ZIP, RTF and PDF files are recognised and refused with a message.

## Pictures
`.PI file,height,width,left[,rotation][,i]` reserves the room (height in lines, width and left margin in columns), stretches the picture to that box as Text602 does, and applies
rotation 0/90/180/270 and inverse. A picture that does not fit moves to the next page. A picture that was not selected, or is in a format that cannot be read, is a framed placeholder with its name.
* BMP, PNG, GIF, JPEG and WebP are drawn by the browser.
* **TIFF** (uncompressed, PackBits, LZW, Deflate, CCITT fax Group 3 and 4; 1, 4 and 8 bit, palette and RGB), **PCX**, **DCX**, **GIF**, **TGA**, **WPG** (level 1 raster) and
  **BMP** (also RLE and OS/2) are decoded by `602images.js`, so they work in every output, also in PDF, SVG and PNG made without a browser (the native PNG draws BMP, PCX, TIFF and PNG; PDF also JPEG, SVG also JPEG and GIF).
* **As Text602:** Text602 3.1 shows black and white (1 bit) pictures only. The checkbox *as Text602* (`?t602pic=1`, `--t602-pictures`) draws just those and marks every other picture with Text602's own reason.
  `T602Images.t602Shows(name, buffer)` returns the verdict for a picture.

## Mail merge
A form of K602 starts with `@DF name.DBF` and has fields `$(:NAME)` (left aligned) and `$(NAME:)` (right aligned); the data are a dBase III file. Choose the document **and** the `.DBF`
together in the viewer (or keep them in one directory, or give `--data dir`): the form is printed once per record, each on its own page. Records marked as deleted are skipped
(`--include-deleted`). The value fills the field and may overflow into the blanks next to it; dates print as `D.M.YYYY`, logical values as `A` or `N`; fields also work in
headers and footers; `@RP` repeats a block for the remaining records and `@NT` moves to the next one. The rules are in [docs/FORMAT.md](docs/FORMAT.md#mail-merge-forms-of-k602).

## Development
```
npm install
npm run lint             # ESLint over the whole package
npm test                 # node:test, about a minute (jsdom is the reference for the mini DOM)
T602_CORPUS=<dir> npm test   # plus tests over your own collection of real documents
npm run render-samples   # print the samples with this program; npm run check-render compares with the stored ones
npm run check-viewer     # the viewer in a browser, on a desktop and a phone window: widths of wide text and of every glyph and style, no sideways scroll
```
* [`samples/tests/`](samples/tests/README.md) holds 20 synthetic documents with the printouts of this program; the original Text602 is needed only to make its own printouts.
* The same folder runs on Node.js 22, 24 and 26 (GitHub Actions, `.github/workflows/test.yml`).

| Path | What it is |
|---|---|
| `index.html`, `602.css` | the viewer and its styles (screen and print) |
| `602reader.js` | reads a Text602 file (commands, control codes, code pages) and drives a writer |
| `602domWriter.js`, `602minidom.js` | the writer that builds the pages as HTML, on a small DOM of its own (no jsdom at run time) |
| `602profiles.js` | printer profiles |
| `602layout.js`, `602pdf.js`, `602svg.js`, `602raster.js`, `602png.js`, `602ttf.js`, `602fonts.js` | page layout and the native PDF, SVG and PNG writers with their fonts |
| `602images.js`, `602merge.js` | picture decoders; dBase III reader and mail merge |
| `602export.js`, `bin/602view.js`, `index.js` | the command line tool and the library |
| `fonts/` | IBM Plex Mono and Courier Prime (viewer) and `fonts/native` (PDF, SVG, PNG) |
| `site/`, `tools/build-site.js` | landing page and the build of the GitHub Pages site (`.github/workflows/pages.yml`) |
| `samples/`, `test/`, `tools/`, `docs/` | sample documents with printouts, tests with fixtures, helpers, documentation |

## License
[MIT](LICENSE). IBM Plex Mono, Courier Prime and DejaVu Sans Mono in `fonts/` have their own licenses; see [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
Text602 is a product of Software602; this project is independent of it and contains none of its code or data.

## Related projects
Other ways to open Text602 files:
* Text602 itself in DOSBox
* [Retro602](https://github.com/mariolacko/Retro602) ([online](https://602.zdrojak.dev/)): the DOS editors Text602 and Calc602 recreated in JavaScript, with their menus and file formats
* [T602VW](http://mazyland.cz/t602vw/): a viewer for Windows 9x/NT
* [T602 filter in LibreOffice](https://github.com/LibreOffice/core/tree/master/filter/source/t602) and
  [in Apache OpenOffice](https://github.com/apache/openoffice/tree/trunk/main/filter/source/t602)
* [T602Konvertilo](https://github.com/ma-ta/t602konvertilo): Text602 to the Pandoc document format, so to anything Pandoc writes (in development)
* [wp2latex](https://sourceforge.net/projects/wp2latex/): a WordPerfect to LaTeX converter that also has a Text602 reader
* [T602-HTML](http://srnet.cz/~stepan/sw/t602html.shtml): a converter to HTML in Turbo Pascal
* [t602 to ASCII](http://www.linux.cz/pipermail/linux/1998-June/020838.html): a small C converter
* [Convert 602](https://github.com/melimat/Convert602): converts *to* the T602 format
