# The Text602 format and how Text602 prints it

What 602view implements, as found out from the original program: Text602 3.1 (`T602.EXE`) was driven by script in an emulator and what it
showed on screen and printed to PNG was measured. Where the program and the descriptions of other converters differed,
the program was followed. The measurements the tests rely on are stored as hashes and ink masks in `test/fixtures/`.

## File

* Plain bytes in a DOS code page, lines end with `0D 0A`. A soft line end (a line the editor wrapped) is `8D 0A`.
* `1A` (the DOS end of file mark, written at the end of every file the editor saves) ends the document: **nothing behind the first `1A` is printed, not even the rest of its line**.
* There is no magic number. The editor writes the settings lines first (`@CT n` is the first one), then the text.
* A line that starts with `@` is a command, a line that starts with `.` is a dot command.
* A file that is not Text602 but has the same extension is recognised and refused with a message: a **602Text** document of the 602Pro / 602PC SUITE
  (an OLE2 compound file, `D0 CF 11 E0 A1 B1 1A E1`), ZIP, RTF and PDF (`identifyForeignFormat` in `602reader.js`). Everything else is read as Text602.

### Code pages (`@CT`)

| `@CT` | Code page |
|---|---|
| 0 | KEYBCS2 (Kamenický), the default |
| 1 | Latin 2 (cp852) |
| 2 | KOI8-CS |

A value above 2 prints like 2, a negative or a non numeric one like 0. Text602 started with the switch `/r` shows and prints the three tables with Cyrillic
letters in place of the Czech ones (Cyrillic mode, printer drivers `EPSR9_*.DST` and `EPSR24*.DST`, "AZBUKA").

The glyph of every byte 0x80-0xFF was compared with the tables in all six modes (3 code pages x Latin / Cyrillic), on screen and in print
(`test/glyphs.test.js`, fixtures `t602-glyphs.json` (screen) and `t602-print-glyphs.json` (print)):
* Text602 draws its own screen font, so some positions look "wrong" against the standard tables (0xB0-0xBC show `çÇù … ßÆØÅæøå`, there is no double line box drawing,
  0xED, 0xF0 and 0xBD show φ, not ø). The tables follow the program, not cp852 or Kamenický as published.
* A character that the table has prints as that character, and equal characters print equal glyphs.
* The placeholder positions of the editor (KEYBCS2 0xBD, 0xD1-0xD7, 0xFE, 0xFF; Latin 2 0x97, 0xB1, 0xB2, 0xB6, 0xB8-0xBB; KOI8-CS 0x8C, 0x99-0x9F) print as blank.
  KEYBCS2 0xBE and KOI8-CS 0x99 print a faint sparse dot pattern; 602view shows a space.
* The screen font is `SCRR602.FON`, 256 bitmap glyphs of 8 x 15 pixels. It is not the IBM VGA font (nor any of 146 public console fonts, `tools/compare-bitmap-fonts.py`)
  and is not used here; the `editor` profile takes IBM Plex Mono on the same 8 x 15 grid.

## Control bytes in the text

| Byte | Effect | Byte | Effect |
|---|---|---|---|
| `02` | bold (toggle) | `01` | elite, 12 cpi (toggle) |
| `04` | italic | `03` | condensed, 17 cpi |
| `13` | underline | `11 12 15 17 18 19` | user fonts 1-6 |
| `0F` | wide | `14` / `16` | superscript / subscript |
| `10` | high (two lines tall) | `1D` | big (wide and high) |
| `FE` | hard space (a centred dot on screen, a space in print) | `AD 8D` | formatting hyphen: printed as `-` when the line breaks there |
| `8D` + LF | soft line end | `09` | tab |

* `8D` is a soft line end only when it is followed by LF alone. In the middle of a line, or before CR LF, Text602 prints it as the character of the code page table
  (`ĺ` in KEYBCS2); `AD 8D` there prints `-` and that character. A lone `AD` prints as its table character.
* Tab: the editor shows 6 columns and ignores the ruler stops of `@TB`; the 9-pin Epson driver prints nothing. 602view shows 6 columns. Documents made by the editor
  contain no `09` (the Tab key inserts blanks).
* The other bytes below 0x20 that the editor does not write (`00`, `05`-`08`, `0B`, `0C`, `0E`, `1B`, `1C`, `1E`, `1F`) are not printed, not even as a blank; the editor draws symbols for them.
  `7F` prints as a blank (the editor draws a house).
* A style toggle stays on until it comes again: over the ends of lines, empty lines and pages, and the toggles of two styles may cross (bold on, underline on, bold off; `T22STAY`).

## Commands

| Command | Effect on a printout |
|---|---|
| `@CT n` | code page |
| `@PL n` | page length in lines |
| `@MT n`, `@MB n` | top and bottom margin in lines |
| `@LH n` | line spacing: 6 = 1, 4 = 1.5, 3 = 2 (30, 45 and 60 px at 150 dpi in the 9-pin printout) |
| `@HE text`, `@FO text` | header and footer; `#` is replaced by the page number, `~` is printed as it is |
| `@PN n` | number of the first page |
| `@OP` | no automatic page number |
| `@PG` | the automatic page number is on again, from the page it stands on |
| `@PA`, `.PA` | page break |
| `@CP n` | conditional page break (see below) |
| `.PI file,rows,cols,left[,rot][,i]` | picture (see below) |
| `@DF file.DBF` | form of K602: mail merge (see below) |
| `@LM`, `@RM`, `@PO` | read, but they do not move text that is already wrapped; the left offset of a printout is the "Levý sloupec" of the print dialog (5) |
| `@TB`, `@ST`, `@PC`, `@HM`, `@FM`, `@IX`, `@KP`, `.KP`, `.KAP`, `.STOP`, `.ENDTEXT`, `.PROC`, `.FOR`, `.ENDFOR` | editor settings, no effect on the printout |
| `@NT`, `@RP`, `@SV`, `@DV` | mail merge (see below) |

* A line that starts with `.` is never printed, not even as an empty line (`.XYZ foo`, `. text`, `...`). Dot commands are not case sensitive (`.pa` breaks the page).
* A line that starts with `@` and is not a known command is printed as text (`@ZZ 5 x`, `@XX`). `@` commands are case sensitive: `@lh 6` is printed.
* `@HE` / `@FO` without text are valid and print nothing.

## Page model

* A page is `@PL` lines: line 0 is the header, the text lines are `@MT` to `@PL - @MB - 1`, the last line is the footer or the automatic page number.
  `@HE` and `@FO` are left aligned. The automatic page number is centred in 65 columns, independent of `@RM`; it is not printed with `@OP`, or when there is a footer.
* **Line spacing:** the text of a line stands at the top and the gap is behind it: the step to the next normal line is the `@LH` in effect while the line above was written
  (`@LH 6` = 1 line, `4` = 1.5, `3` = 2; other values count as 1), also where the `@LH` changes, and the first line of a page is at the same place with every `@LH`.
  A line with high (`10`) or big (`1D`) text needs two lines of paper above its baseline: its baseline is `max(gap of the line above, 2)` lines below the baseline above
  (`T21LH`: 2, 2, 2 lines after `@LH 3`, 4 and 6), and the next line is below it by the gap of the high line itself. The enlarged glyphs are doubled upwards from the baseline,
  nothing is drawn into the line above. Wide, bold, italic, underline and indices do not change the height,
  neither does a high or big line of blanks. An `@LH` behind a page break counts from the first line of the page.
* **Lines per page:** with `@PL 55` and margins 3 + 3 a page holds 49 text lines. A line counts as its `@LH` (1, 1.5 or 2 lines: 49, 33 and 25 lines of a page), but a **high or big
  line counts as ONE line** although it uses two lines of paper: a page of high lines holds 49 of them, the paper runs on past the page (measured with 62 numbered lines: 49 + 13
  with and without a high line; 25 + 25 + 12 with `@LH 3`; 33 + 29 with `@LH 4`).
* **The terminator of the last line** (`0D 0A` before the end mark, or at the end of the file) starts one more line. If that line does not fit, T602 ejects a page and prints it
  blank: 49 lines with a terminator are 2 pages, 48 lines or 49 without a terminator are 1.
* **A wide line** longer than the page is not wrapped; the paper edge cuts it.
* **`@CP n`:** a page break is made before the next line when `floor(n / 2)` is larger than the number of single lines still free on the page. The unit is a fixed half line and
  does not depend on `@LH` (4 free lines: `@CP 9` stays, `@CP 10` breaks; `@LH 3` with 6 free single lines: `@CP 10` stays, `@CP 14` breaks).
* **Page numbers:** `@PN` sets the first, `#` in a header or footer stands for the current number.
* A printer profile changes the look (font, cpi, lpi, which styles the printer can do), never the layout: the 9-pin draft, 9-pin quality and 24-pin drivers
  give the same lines and the same character pitch.

## Pictures

`.PI file,rows,cols,left[,rot][,i]`, inserted by the editor from *Dokument > Obrázek*: height in lines, width and left margin in columns, optional rotation 0 / 90 / 180 / 270
and `i` for inverse. A rotation other than 90, 180 or 270 is taken as 0.

Text602 refuses an invalid `.PI` line and **stops printing there**: fewer than four parameters, or a height, width or left margin that is not a number, gives the message
"Chybný příkaz pro vložení obrázku .PI"; a missing picture file gives "Soubor nebyl nalezen"; a height of 0 stops it silently and a width of 0 crashes it ("integer divide by 0").
602view goes on with the rest of the document: such a line shows no picture, takes no room, and is reported to the log (a picture file that is not found is a framed placeholder with its name).

* The picture replaces the `.PI` line and takes `rows` lines: it starts one line below the text line above it, and the gap of that line (its `@LH`) comes behind the picture: the next text line is `rows` lines and that gap below the previous one. The left margin is in columns (10 columns = 150 px at 10 cpi).
* The editor **stretches the picture to rows x columns** (the aspect ratio is not kept); a rotation by 90 turns the stretched picture. 602view draws it the same way.
* A picture that does not fit on the rest of the page moves to the next page, the line before it stays behind.
* The file is looked for by its name only (after the last `\` or `/`), in the folders the viewer or the command line was given, never in the folder of a path in the document.

### Which pictures Text602 3.1 shows

| Picture | Editor shows |
|---|---|
| TIFF, **1 bit**: uncompressed, PackBits, LZW, CCITT G3 and G4, strips, big endian, WhiteIsZero (inverted), 2 pages (the first) | the picture |
| TIFF, 1 bit, Deflate | a black rectangle |
| TIFF 4, 8, 24 bit, uncompressed | noise (the data are read as 1 bit), no message |
| TIFF 8 or 24 bit with LZW | "Špatný TIF soubor s obrázkem" (printing stops) |
| BMP, **1 bit**, 40 byte header | the picture (the palette is not used) |
| BMP 1 bit with the 124 byte header | a black rectangle |
| BMP 4, 8, 24 bit, also RLE | "T602 neumí pracovat s barevnými obrázky" |
| PCX, **1 bit**; DCX, 1 bit | the picture (the palette is not used) |
| PCX 4, 8, 24 bit | the colour message |
| WPG, 1 bit raster | the picture (8 bit: the colour message) |
| TGA (any), GIF | the colour message or a cyan placeholder |
| EPS | a cyan placeholder |
| PNG, JPEG, a text file | nothing: the `.PI` line stays as text |

For 1 bit pictures bit 1 is white in BMP, PCX and DCX; a TIFF follows PhotometricInterpretation. (ImageMagick reads a 1 bit PCX the other way round.)

602view decodes more: colour and grey BMP (also RLE and OS/2), PCX, DCX, TIFF (also Deflate, with and without predictor), GIF, TGA and WPG level 1 raster (`602images.js`, checked pixel
for pixel against ImageMagick and libtiff). The mode *as Text602* (`--t602-pictures`, `?t602pic=1`) shows only what Text602 shows and leaves the rest as a framed placeholder
with the reason. The browser adds PNG, JPEG and WebP.

## Mail merge (forms of K602)

K602 ("Kartotéka 602") is a DOS database program. Its forms (`.FRM`) are Text602 documents that start with `@DF <file>.DBF` and contain fields `$(:NAME)` (left aligned) and
`$(NAME:)` (right aligned). The data are dBase III files. K602 writes a job file (`K602.$$$`: path of the form, path of the data, first record, record count, a list of selected
records) and starts `T602.EXE /NOC: /K602`; **the merge is done by the editor** (a build with K602 support, found on the install disks of Text602 3.1; the plain 3.1 and 1.00
ignore the switch and print `$(:NAME)` as it stands).

Measured rules (`602merge.js`, `test/merge.test.js`, masks in `test/fixtures/t602-merge-masks.json`):
* The width of a field is the placeholder plus the blanks that follow it; a longer value is cut, but not at the end of a line. `$(NAME:)` is right aligned in its own text and may overflow into the
  blanks before it. `x $(:NAME) y` with `Cecilie X` prints `x Cecilie Xy`, `[$(:NAME)]` prints `[Cecilie ]`, `[   $(NAME:)]` prints `[  Cecilie X]`.
* Character values lose their trailing blanks. Numbers are the text of the field as dBase stores it (right aligned), cut on the right to the width. Dates are `D.M.YYYY` with blanks instead
  of zeros (`31. 1.2024`), an empty date is `  .  .    `. Logical values are `A` for T and Y, `N` otherwise. Field names are not case sensitive.
* Only the types C, N, D and L are merged. A field of another type (M, F) shows the value of the nearest earlier field that is merged, cut to the width of its placeholder; the text of a memo field is never printed.
* A field the file does not have makes Text602 ask for its value; the viewer leaves the placeholder as it is. `@SV` and `@DV` only concern these answers and are ignored.
* One page per record, the pages of every record numbered from the `@PN` of the form (1). Records marked as deleted are skipped (`--include-deleted` prints them).
* The bytes of the data are inserted as they are, so the `@CT` of the form decides the code page.
* Fields also work in `@HE` and `@FO` (merged with the record of the page; `@DF` has to come first) and next to style bytes (a style byte takes no column).
* `@RP`: the text lines between the first text line and `@RP` are repeated for all remaining records on one page, the lines after it follow once with the last record.
  `@NT`: moves the record pointer on by one before the text below it is printed, on every page. The number after either command changes nothing. `@RP` repeats its block while the
  pointer is not on the last record; text after the block takes the pointer as it is, and a pointer behind the last record gives blank fields.

## Text602 1.00

Files written by version 1.00 (`samples/v100/`) are read like those of 3.x:
* The header is `@PL 58`, `@MT 3`, `@MB 3`, `@HM 0`, `@FM 0`, `@PO 10`, `@OP `, then `@HE` / `@FO` when set, and `@LH  4` (padded to two characters). There is no `@CT` (the text is KEYBCS2),
  no `@LM`, `@RM` or `@TB`. A new file therefore starts with **1.5 line spacing**.
* A paragraph ends with `0D 0A`, a line the editor wrapped with `8D 0A`, the file with `1A`. Styles are the same toggle bytes (`02 04 13 14 16`).

Printed by 1.00 the layout equals 3.1 (page length, margins, `@LH`, header and footer, numbering, `@OP`, `.PA`, formatting hyphen, soft line ends). Differences:

| | 1.00 | 3.1 |
|---|---|---|
| TAB (`09`) | a jump of 6 columns | nothing |
| `@PO n` | moves the following lines by n columns | no effect |
| wide, high, big, elite, condensed, user fonts | not supported: normal text | supported |
| unknown `@xx` lines | never printed | printed as text |
| `.PI` | not known | pictures |
| `@CP n` | counts whole lines: a new page when `k + n > 10` for `@PL 20`, `@MT 3`, `@MB 3` and k lines on the page | counts n / 2 |
| block characters 0xB0-0xDF | other glyphs | the tables above |

## Printer definitions and profiles

`.DST` files are plain text (`GRAFIKA`, `FONT`, `STARTG`, `INIT`, `RESET`, `POSUN*`, `KOD`, ...), described in `CTI_MATD.602` shipped with Text602. `node tools/dst-survey.js <dir>` lists what a set of them can do;
the capabilities (which styles a printer has, what user fonts 1-6 mean) are the basis of the printer profiles in `602profiles.js`.
