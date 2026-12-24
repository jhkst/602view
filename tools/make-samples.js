#!/usr/bin/env node
// Writes the synthetic test documents samples/tests/*.602 (all text is original/pangrams, no real documents). Text is encoded
// with the charset tables of 602reader.js (which are checked against the original T602), so the bytes are what T602 reads.
// Usage: node tools/make-samples.js [outdir]      (pictures: python3 tools/make-sample-pictures.py <outdir>)
const fs = require('fs'), path = require('path');
const { Charset, CharsetMode, CharsetTable } = require('../602reader.js');
const out = process.argv[2] || path.join(__dirname, '..', 'samples', 'tests');
fs.mkdirSync(out, { recursive: true });

const LOOKALIKE = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x' };
function encoder(mode, cs) {
  const t = [...CharsetTable[mode][cs]];
  const inv = new Map();
  t.forEach((ch, i) => { if (ch !== ' ' && !inv.has(ch)) inv.set(ch, 0x7f + i); });
  return ch => {
    const c = ch.codePointAt(0);
    if (c < 0x7f) return c;
    if (inv.has(ch)) return inv.get(ch);
    if (mode === CharsetMode.CYRILLIC && LOOKALIKE[ch]) return LOOKALIKE[ch].charCodeAt(0);
    throw new Error('cannot encode ' + ch + ' (U+' + c.toString(16) + ')');
  };
}
const TOK = { B: 2, I: 4, U: 0x13, W: 0x0f, H: 0x10, G: 0x1d, UP: 0x14, DN: 0x16, EL: 1, CO: 3, U1: 0x11, U2: 0x12, U3: 0x15, U4: 0x17, U5: 0x18, U6: 0x19,
  HY: 0xad8d, SR: 0x8d, HS: 0xfe, TAB: 9 };
// {SOFT} / {HYSOFT} at the END of a line: the line ends with 0x8D 0x0A (soft line end inside a paragraph) or 0xAD 0x8D 0x0A (formatting
// hyphen at the wrap point) instead of CR LF, as T602 itself writes wrapped paragraphs.
// document = list of lines. A line is a string with {B} style tokens and {x80} raw bytes; '@..' and '.xx' lines are commands.
function build(lines, mode, cs) {
  const enc = encoder(mode, cs);
  const bytes = [];
  for (const line of lines) {
    if (/^[@.]/.test(line) ) { for (const ch of line) bytes.push(ch.charCodeAt(0)); bytes.push(13, 10); continue; }
    let soft = null;
    let text = line;
    if (text.endsWith('{SOFT}')) { soft = [0x8d, 10]; text = text.slice(0, -6); }
    else if (text.endsWith('{HYSOFT}')) { soft = [0xad, 0x8d, 10]; text = text.slice(0, -8); }
    const parts = text.split(/(\{[A-Za-z0-9]+\})/);
    for (const p of parts) {
      const m = /^\{([A-Za-z0-9]+)\}$/.exec(p);
      if (m && TOK[m[1]] !== undefined) { const v = TOK[m[1]]; if (v > 255) bytes.push(v >> 8, v & 255); else bytes.push(v); }
      else if (m && /^x[0-9A-F]{2}$/.test(m[1])) bytes.push(parseInt(m[1].slice(1), 16));
      else for (const ch of p) bytes.push(enc(ch));
    }
    if (soft) bytes.push(...soft); else bytes.push(13, 10);
  }
  return Buffer.from(bytes);
}
const PAN = 'Příliš žluťoučký kůň úpěl ďábelské ódy.';
const hexRows = (from, to) => { const r = []; for (let b = from; b <= to; b += 16) { let s = b.toString(16).toUpperCase().padStart(2, '0') + ':'; for (let i = 0; i < 16; i++) { const v = b + i; s += ' ' + (v === 0x8d || v === 0xfe || v === 0xad || v === 0x1a ? ' ' : '{x' + v.toString(16).toUpperCase().padStart(2, '0') + '}'); } r.push(s); } return r; };
const lorem = n => Array.from({ length: n }, (_, i) => 'Radek ' + (i + 1) + ': ' + PAN);
const docs = {};
const head = (ct, extra = []) => ['@CT ' + ct, '@PL 40', '@MT 3', '@MB 3', ...extra];

for (const [name, ct, cs] of [['T01KEYB', 0, Charset.KEYBCS2], ['T02LAT2', 1, Charset.LATIN2], ['T03KOI8', 2, Charset.KOI8CS]])
  docs[name] = { cs, lines: [...head(ct, ['@LH 6', '@OP']), 'Tabulka znaku (' + name + '), bajt 0x80 - 0xFF, 16 v radku', '', PAN, '', ...hexRows(0x80, 0xff)] };
docs.T04CYR = { cs: Charset.KOI8CS, mode: CharsetMode.CYRILLIC, flags: '/r', lines: [...head(2, ['@LH 6', '@OP']),
  'Rezim /r: azbuka', '', 'Съешь же ещё этих мягких французских булок, да выпей чаю.', 'Широкая электрификация южных губерний даст мощный толчок подъёму сельского хозяйства.', '', ...hexRows(0x80, 0xff)] };
docs.T05STYLE = { cs: Charset.KEYBCS2, lines: [...head(0, ['@LH 6', '@OP']),
  'Normalni text ' + PAN, '{B}Tucne: ' + PAN + '{B}', '{I}Kurziva: ' + PAN + '{I}', '{U}Podtrzene: ' + PAN + '{U}', '{W}Siroke: ' + PAN + '{W}',
  '{B}{I}Tucne kurziva{I}{B} a {B}{U}tucne podtrzene{U}{B}', 'Horni{UP}index{UP} a dolni{DN}index{DN} v textu.', '', '{H}Vysoky radek{H}', 'Normalni radek za vysokym', '{G}Velky radek{G}', 'Normalni radek za velkym',
  '{W}{B}Siroke tucne{B}{W}', 'Text pokracuje a konci.'] };
docs.T06PAGES = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@LH 6', '@PN 5', '@HE Hlavicka - strana #', '@FO ~ patka #/? ~', ...lorem(55)] };
docs.T07AUTO = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@LH 6', ...lorem(40)] };
docs.T08OP = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@LH 6', '@OP', ...lorem(40)] };
docs.T09LH = { cs: Charset.KEYBCS2, lines: [...head(0, ['@OP', '@LH 6']), 'LH 6: radkovani 1', ...lorem(3), '@LH 4', 'LH 4: radkovani 1,5', ...lorem(3), '@LH 3', 'LH 3: radkovani 2', ...lorem(3), '@LH 6', 'zpet na LH 6', ...lorem(2)] };
docs.T10CP = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 20', '@MT 3', '@MB 3', '@LH 6', '@OP', ...lorem(8), '@CP 4', 'Za podminenym zlomem CP 4', ...lorem(2), '@CP 12', 'Za podminenym zlomem CP 12', ...lorem(3), '.PA', 'Za pevnym zlomem .PA', ...lorem(2)] };
docs.T11MARG = { cs: Charset.KEYBCS2, lines: [...head(0, ['@OP', '@LH 6', '@LM 1', '@RM 60', '@PO 0']), 'LM 1 RM 60 PO 0: ' + PAN, '@LM 10', '@RM 50', '@PO 5', 'LM 10 RM 50 PO 5: ' + PAN, '@LM 20', 'LM 20: ' + PAN, ...lorem(3)] };
docs.T12SPEC = { cs: Charset.KEYBCS2, lines: [...head(0, ['@OP', '@LH 6']), 'Tabulator:{TAB}za tabulatorem{TAB}a znovu', 'Pevna{HS}mezera mezi slovy', 'Formato{HY}vaci pomlcka uprostred slova (0xAD 0x8D bez konce radku)', 'Zalamovaci pomlc{HYSOFT}', 'ka na konci radku (0xAD 0x8D 0x0A)', 'Mekky{SOFT}', 'konec radku (0x8D 0x0A) uvnitr odstavce', 'Uprostred{SR}radku je 0x8D', 'Tvrdy konec radku s 0x8D{SR}', 'a dalsi radek (0x8D 0x0D 0x0A)', '', '.  Radek s teckou a mezerou', '...', 'Prazdne radky nasleduji:', '', '', 'Konec.'] };
docs.T13FONTS = { cs: Charset.KEYBCS2, lines: [...head(0, ['@OP', '@LH 6']), 'Normalni 10 cpi: ' + PAN, '{EL}Elite 12 cpi: ' + PAN + '{EL}', '{CO}Zhusteny 17 cpi: ' + PAN + '{CO}', '{U1}Uzivatelsky font 1{U1}', '{U2}Uzivatelsky font 2{U2}', '{U3}Uzivatelsky font 3{U3}', '{U4}Uzivatelsky font 4{U4}', '{U5}Uzivatelsky font 5{U5}', '{U6}Uzivatelsky font 6{U6}'] };
// a table whose borders and rows are generated from the column widths, so they cannot disagree
function table(widths, rows) {
  const x = n => '{x' + n.toString(16).toUpperCase() + '}';
  const hline = (l, m, r) => x(l) + widths.map(w => x(0xC4).repeat(w)).join(x(m)) + x(r);
  const cells = row => x(0xB3) + row.map((c, i) => (c.startsWith('>') ? c.slice(1).padStart(widths[i] - 1) + ' ' : (' ' + c).padEnd(widths[i]))).join(x(0xB3)) + x(0xB3);
  return [hline(0xDA, 0xC2, 0xBF), cells(rows[0]), hline(0xC3, 0xC5, 0xB4), ...rows.slice(1).map(cells), hline(0xC0, 0xC1, 0xD9)];
}
docs.T14BOX = { cs: Charset.KEYBCS2, lines: [...head(0, ['@OP', '@LH 6']), 'Ramecky z bajtu 0xB3 0xC4 0xDA ...', '',
  ...table([10, 8], [['Polozka', 'Cena'], ['Chleba', '>35'], ['Mleko', '>22'], ['Maslo', '>118']]), '',
  '{xDB}{xDB}{xDB}{xDB} plne bloky {xDC}{xDC}{xDF}{xDF}'] };
// what T602 does with lines it does not understand (measured in T602 3.1): a line starting with "." is never printed, unknown @commands are printed
docs.T16CMD = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 24', '@MT 3', '@MB 3', '@OP', '@LH 6',
  'Line A before', '.XYZ unknown dot command', 'Line B', '@ZZ 5 unknown at command', 'Line C', '@ x not a command', 'Line D',
  '. text with dot space', 'Line E', '...', 'Line F', '.pa', 'Line G after lowercase pa', '@lh 6', 'Line H', '.KP', 'Line I', '@PG', 'Line J', '@XX', 'Line K'] };
docs.T15PICT = { cs: Charset.KEYBCS2, driver24: true, pictures: true, lines: ['@CT 0', '@PL 36', '@MT 3', '@MB 3', '@LH 6', '@OP', 'Obrazek TIF bez komprese, 6 radku x 24 sloupcu:', '.PI PIC1.TIF,6,24,0', 'Text za obrazkem.', 'PCX, odsazeny o 10 sloupcu:', '.PI PIC2.PCX,6,24,10',
  'BMP otoceny o 90 stupnu:', '.PI PIC3.BMP,6,24,0,90', 'TIF Group 4:', '.PI PIC4.TIF,6,24,0', 'Inverzni:', '.PI PIC1.TIF,6,24,0,i', 'Konec.'] };

// @OP switches the automatic page number off, @PG switches it on again (from the page it stands on); nothing else touches it
docs.T17PG = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 12', '@MT 3', '@MB 3', '@OP', '@LH 6', 'P1 plain', '.pa', 'P2 lowercase pa only', '.PA',
  'P3 unknown dot and at', '.XYZ foo', '@ZZ 5 x', '@ x', '@lh 6', '.PA', 'P4 dot KP', '.KP', '.PA', 'P5 at XX', '@XX', '.PA', 'P6 at PG', '@PG', '.PA', 'P7 plain after'] };

// How many lines a page holds (measured in the original T602, 55 lines, margins 3 + 3 = 49 text lines): a high or big line counts as ONE line
// although its glyphs use two lines of paper, and the terminator of the last line starts one more line, which makes a blank page if it does not fit.
const capLines = (n, high) => Array.from({ length: n }, (_, i) => (high === i + 1 ? '{H}' : '') + 'LINE ' + String(i + 1).padStart(2, '0') + (high === i + 1 ? '{H}' : ''));
docs.T19CAP = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 55', '@MT 3', '@MB 3', '@PN 1', '@LH 6', ...capLines(62, 3)] };
docs.T20END = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@PL 55', '@MT 3', '@MB 3', '@PN 1', '@LH 6', ...capLines(49)] };

// Line spacing in one document (measured in the original T602 with the printout of this very document): the text stands at the top of its line and the gap is below
// it (@LH 3 = 2 lines, 4 = 1.5, 6 = 1; other values, here 5 and 2, are 1), the step to the next normal line is the gap of the line above, and a high line is
// max(gap above, 2) lines below the baseline above.
docs.T21LH = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@LM 1', '@RM 65', '@PL 60', '@MT 3', '@MB 3', '@PN 1', '@OP', '@LH 3', 'AAAA', '{H}BBBB{H}', 'CCCC', '@LH 4', 'DDDD', '{H}EEEE{H}', 'FFFF',
  '@LH 5', 'GGGG', 'HHHH', '@LH 2', 'IIII', 'JJJJ', '@LH 6', 'KKKK', '{H}LLLL{H}', 'MMMM', 'NNNN'] };

// A style is a toggle: it stays on over the ends of lines (also over an empty one) and pages, and the toggles of two styles may cross (bold on, underline on, bold off).
// An @LH behind a page break counts from the first line of the page, and a line of high blanks is as high as a normal one.
docs.T22STAY = { cs: Charset.KEYBCS2, lines: ['@CT 0', '@LM 1', '@RM 65', '@PL 40', '@MT 3', '@MB 3', '@PN 1', '@OP', '@LH 6', 'N00', '{B}BBB1', 'BBB2 longer', '', 'BBB3{B} n', '{W}WW1', 'WW2{W} n',
  '{H}HH1', 'HH2', 'HH3{H}', 'N01', '{B}{U}UU1', 'UU2{B} u', 'uu{U} n', '{H}    {H}', 'N02', '@LH 3', 'N03', '{H}KK1', 'KK2{H}', '{B}N04', '.PA', '@LH 6', 'PP1', 'PP2{B} n', 'PP3', '.PA', '@LH 4', 'QQ1', 'QQ2', 'QQ3'] };

// Mail merge (K602 forms): T18MERGE.602 is a form with @DF T18MERGE.DBF; each record is printed on its own page. The printout of the original
// T602 (print/T18MERGE) was made with a T602 build that supports the merge (see docs/FORMAT.md); the plain T602 3.1 prints such a form as it is.
docs.T18MERGE = { cs: Charset.KEYBCS2, merge: true, lines: ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@OP', '@LH 6', '@DF T18MERGE.DBF',
  'a:[$(:NAME)   ]b', 'b:[$(:NAME)]', 'c:$(:NAME)', 'd:[   $(NAME:)]', 'e:[$(NAME:)   ]', 'f:[$(:DESCR)]', 'g:[$(:DESCR)         ]', 'h:[$(:AMT)  ]',
  'i:[$(:DAT)   ]', 'j:[$(:DAT)         ]', 'k:[$(:OK)   ]', 'm:[$(:NAME)$(:AMT)]', 'n:[$(AMT:)]', 'o:[$(DAT:)  ]', 'end'] };

// dBase III file: fields [name, type, length, decimals], records [values] (characters left aligned, numbers right aligned)
function dbf(fields, records) {
  const rlen = 1 + fields.reduce((n, f) => n + f[2], 0), hlen = 32 + 32 * fields.length + 1;
  const h = Buffer.alloc(hlen);
  h[0] = 3; h[1] = 124; h[2] = 1; h[3] = 1; h.writeUInt32LE(records.length, 4); h.writeUInt16LE(hlen, 8); h.writeUInt16LE(rlen, 10);
  fields.forEach(([n, t, l, d], i) => { h.write(n, 32 + 32 * i, 'latin1'); h[32 + 32 * i + 11] = t.charCodeAt(0); h[32 + 32 * i + 16] = l; h[32 + 32 * i + 17] = d; });
  h[hlen - 1] = 0x0D;
  const body = records.map(r => Buffer.concat([Buffer.from(' '), ...fields.map(([, t, l], i) => {
    const b = Buffer.from(r[i], 'latin1').subarray(0, l), pad = Buffer.alloc(l - b.length, 0x20);
    return t === 'N' ? Buffer.concat([pad, b]) : Buffer.concat([b, pad]);
  })]));
  return Buffer.concat([h, ...body, Buffer.from([0x1A])]);
}
const T18DBF = dbf([['NAME', 'C', 10, 0], ['DESCR', 'C', 30, 0], ['AMT', 'N', 8, 2], ['DAT', 'D', 8, 0], ['OK', 'L', 1, 0]], [
  ['Alice', 'The quick brown fox jumps over', '12.50', '20240131', 'T'], ['Bob', 'short', '-7.25', '20231205', 'F'], ['Cecilie X', 'a longer text for the end', '1234.50', '', 'T']]);

const TITLES = {
  T01KEYB: ['Code page KEYBCS2 (Kamenicky)', 'Znaková sada KEYBCS2 (Kamenický)'], T02LAT2: ['Code page Latin 2', 'Znaková sada Latin 2'],
  T03KOI8: ['Code page KOI8-CS', 'Znaková sada KOI8-CS'], T04CYR: ['Cyrillic mode (/r)', 'Azbuka (režim /r)'],
  T05STYLE: ['Text styles', 'Styly písma'], T06PAGES: ['Pages, header and footer', 'Stránkování, hlavička a patička'],
  T07AUTO: ['Automatic page number', 'Automatické číslo strany'], T08OP: ['No page number (@OP)', 'Bez čísla strany (@OP)'],
  T09LH: ['Line spacing (@LH)', 'Řádkování (@LH)'], T10CP: ['Conditional page break (@CP)', 'Podmíněný zlom strany (@CP)'],
  T11MARG: ['Margins (@LM @RM @PO)', 'Okraje (@LM @RM @PO)'], T12SPEC: ['Tab, hard space, hyphen, soft line end', 'Tabulátor, pevná mezera, pomlčka, měkký konec řádku'],
  T13FONTS: ['Elite, condensed, user fonts', 'Elite, zhuštěné a uživatelské fonty'], T14BOX: ['Frames', 'Rámečky'],
  T15PICT: ['Pictures (.PI)', 'Obrázky (.PI)'], T16CMD: ['Unknown and ignored commands', 'Neznámé a ignorované příkazy'], T17PG: ['Page numbers on again (@PG)', 'Číslo strany znovu zapnuto (@PG)'],
  T18MERGE: ['Mail merge of a form with a .DBF (K602)', 'Sloučení formuláře s .DBF (K602)'],
  T19CAP: ['Lines per page with a high line', 'Počet řádků na stránce s vysokým řádkem'], T20END: ['The last line fills the page', 'Poslední řádek zaplní stránku'], T21LH: ['Line spacing and high lines', 'Řádkování a vysoké řádky'],
  T22STAY: ['Styles over line and page ends', 'Styly přes konec řádku a strany'],
};
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(Object.keys(docs).map(n => ({ name: n, flags: docs[n].flags || '', pictures: !!docs[n].pictures, title: { en: TITLES[n][0], cs: TITLES[n][1] } })), null, 1) + '\n');
const manifest = {};
for (const [name, d] of Object.entries(docs)) {
  const buf = build(d.lines, d.mode || CharsetMode.LATIN, d.cs);
  fs.writeFileSync(path.join(out, name + '.602'), buf);
  manifest[name] = { ...(d.merge ? { merge: true } : {}), flags: d.flags || '', driver: d.driver24 ? 'EPS24_LG' : (d.flags === '/r' ? 'EPSR9_DG' : 'EPS9__DG') };
}
fs.writeFileSync(path.join(out, 'T18MERGE.DBF'), T18DBF);
fs.writeFileSync(path.join(out, 'manifest.template.json'), JSON.stringify(manifest, null, 1));
console.log(Object.keys(docs).length + ' documents written to ' + out);
