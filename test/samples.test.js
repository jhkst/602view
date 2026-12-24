// The synthetic sample documents (samples/tests, made by tools/make-samples.js) were printed by the ORIGINAL T602 3.1
// (reference PNGs in samples/tests/print, kept out of the repository). We must reproduce what T602 did with them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
global.document = new JSDOM('<!doctype html><div id="c"></div>').window.document;
const { DOMWriter } = require('../602domWriter.js');
const { T602Merge } = require('../602merge.js');
const { T602Reader, FontStyle } = require('../602reader.js');
global.FontStyle = FontStyle; global.LineHeight = { SINGLE: 6, ONE_HALF: 4, DOUBLE: 3 };

const DIR = path.join(__dirname, '..', 'samples', 'tests');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));

function render(name, bytes) {
  const el = document.createElement('div');
  let b = bytes || fs.readFileSync(path.join(DIR, name + '.602'));
  const df = T602Merge.dataFileName(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));   // forms are printed once per record
  if (df) { const m = fs.readFileSync(path.join(DIR, df)); b = Buffer.from(T602Merge.mergeForm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength))); }
  const quiet = { warn: console.warn, info: console.info, debug: console.debug, log: console.log };
  console.warn = console.info = console.debug = console.log = () => {};
  try { new T602Reader(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).render(new DOMWriter(el)); }
  finally { Object.assign(console, quiet); }
  return el;
}

for (const [name, m] of Object.entries(manifest)) {
  test(`${name}: ${m.pages} page(s), as printed by T602`, () => {
    const el = render(name);
    assert.strictEqual(el.querySelectorAll('.page').length, m.pages);
    // the printouts of the original T602 are not in the repository (see samples/tests/README.md); when you have them, they are checked too
    const dir = path.join(DIR, 'print', name);
    if (fs.existsSync(dir)) assert.strictEqual(fs.readdirSync(dir).filter(f => /^page\d+\.png$/.test(f)).length, m.pages);
  });
}

test('T15PICT: a picture that does not fit moves to the next page, its caption stays (as in T602)', () => {
  const pages = [...render('T15PICT').querySelectorAll('.page')];
  assert.deepStrictEqual(pages.map(p => p.querySelectorAll('.picture').length), manifest.T15PICT.picturesPerPage);
  assert.match(pages[0].textContent, /Inverzni:/);
  assert.doesNotMatch(pages[1].textContent, /Inverzni:/);
});

test('T06PAGES: header numbering starts at @PN 5 and the footer keeps its tildes', () => {
  const pages = [...render('T06PAGES').querySelectorAll('.page')];
  const hdr = pages.map(p => Number(/strana (\d+)/.exec(p.querySelector('.running').textContent)[1]));
  assert.deepStrictEqual(hdr, manifest.T06PAGES.pageNumbersInHeader);
  assert.match(pages[0].querySelectorAll('.running')[1].textContent, /^~ patka 5\/\? ~$/);
});

test('every sample document reads without an exception', () => {
  for (const name of Object.keys(manifest)) render(name);
});

test('T12SPEC: tab, hard space, formatting hyphen and 0x8D come out as in the T602 printout', () => {
  const p = render('T12SPEC').querySelector('.page');
  const lines = p.innerHTML.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map(l => l.replace(/^ {5}/, '')).filter(l => l.trim());
  assert.deepStrictEqual(lines.slice(0, 10), [
    'Tabulator:      za tabulatorem      a znovu',
    'Pevna mezera mezi slovy',
    'Formato-ĺvaci pomlcka uprostred slova (0xAD 0x8D bez konce radku)',
    'Zalamovaci pomlc-',
    'ka na konci radku (0xAD 0x8D 0x0A)',
    'Mekky',
    'konec radku (0x8D 0x0A) uvnitr odstavce',
    'Uprostredĺradku je 0x8D',
    'Tvrdy konec radku s 0x8Dĺ',
    'a dalsi radek (0x8D 0x0D 0x0A)']);
});

test('T17PG: the page number is back only from the page with @PG (@OP before it), nothing else brings it back', () => {
  const pages = [...render('T17PG').querySelectorAll('.page')];
  assert.deepStrictEqual(pages.map(p => p.querySelectorAll('.pagenum').length), [0, 0, 0, 0, 0, 1, 1]);
});

test('T16CMD: unknown @commands are printed, lines starting with "." are not (as in T602)', () => {
  const text = [...render('T16CMD').querySelectorAll('.page')].map(p => p.textContent).join('\n');
  for (const shown of ['@ZZ 5 unknown at command', '@ x not a command', '@lh 6', '@XX']) assert.ok(text.includes(shown), shown);
  for (const hidden of ['.XYZ', 'dot space', '...', '.KP', '@PG']) assert.ok(!text.includes(hidden), hidden);
  assert.match(render('T16CMD').querySelectorAll('.page')[1].textContent, /^\s*Line G after lowercase pa/);   // ".pa" in lowercase breaks the page
});

test('T14BOX: every line of the table has the same width, so the frame closes', () => {
  const html = render('T14BOX').querySelectorAll('.page')[0].innerHTML;
  const lines = html.split(/<br\s*\/?>/).map(h => h.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+$/, ''));
  const rows = lines.filter(l => /^\s*[\u2502\u250c\u251c\u2514]/.test(l));
  assert.ok(rows.length >= 7, 'table rows found: ' + rows.length);
  assert.strictEqual(new Set(rows.map(l => l.trim().length)).size, 1, rows.map(l => l.trim().length).join(','));
});

// How many lines a page holds, measured in the original T602 (55 lines per page, margins 3 + 3 = 49 text lines). The number of the numbered lines
// ("LINE nn") on every page of a document that is made here, like the reference documents of tools/make-samples.js.
const numbered = el => [...el.querySelectorAll('.page')].map(p => (p.textContent.match(/LINE \d\d/g) || []).length);
const capDoc = (lh, n, { high, end = true } = {}) => Buffer.from(['@CT 0', '@PL 55', '@MT 3', '@MB 3', '@PN 1', '@LH ' + lh,
  ...Array.from({ length: n }, (_, i) => (high === i + 1 ? '\x10' : '') + 'LINE ' + String(i + 1).padStart(2, '0') + (high === i + 1 ? '\x10' : ''))].join('\r\n') + (end ? '\r\n' : '') + '\x1a', 'latin1');

test('a page holds 49 lines, and a high or big line counts as ONE of them (it uses two lines of paper, T602 still counts one)', () => {
  assert.deepStrictEqual(numbered(render('', capDoc(6, 62))), [49, 13]);
  assert.deepStrictEqual(numbered(render('T19CAP')), [49, 13]);
  assert.deepStrictEqual(numbered(render('', capDoc(6, 62, { high: 3 }))), [49, 13]);
  const big = capDoc(6, 62).toString('latin1').replace('LINE 03', '\x1dLINE 03\x1d');
  assert.deepStrictEqual(numbered(render('', Buffer.from(big, 'latin1'))), [49, 13]);
});

test('the lines of 1.5 and double spacing count as 1.5 and 2 lines of the page (T602: 33 + 29 and 25 + 25 + 12 lines)', () => {
  assert.deepStrictEqual(numbered(render('', capDoc(4, 62))), [33, 29]);
  assert.deepStrictEqual(numbered(render('', capDoc(3, 62))), [25, 25, 12]);
});

test('the terminator of the last line starts one more line: if that does not fit, T602 ejects a blank page (49 lines: 2 pages, 48 or no terminator: 1)', () => {
  const pages = (n, end) => render('', capDoc(6, n, { end })).querySelectorAll('.page').length;
  assert.strictEqual(pages(49, true), 2);
  assert.strictEqual(pages(48, true), 1);
  assert.strictEqual(pages(49, false), 1);
  const t = render('T20END');
  assert.deepStrictEqual(numbered(t), [49, 0]);
});

test('a high line makes the page taller, not longer: the number stands one paper line lower and the sheet is squeezed to the lines that are on it', () => {
  const pages = [...render('', capDoc(6, 62, { high: 3 })).querySelectorAll('.page')];
  assert.strictEqual(pages[0].style.getPropertyValue('--c602-lines'), '56');   // 55 lines of the page + the second line of paper of the high line
  assert.strictEqual(pages[1].style.getPropertyValue('--c602-lines'), '55');
});

test('the page that T602 ejects after a last line that filled the page is blank: no header, no number', () => {
  const t = render('', Buffer.from(['@CT 0', '@PL 55', '@MT 3', '@MB 3', '@PN 1', '@HE head #', '@LH 6', ...Array.from({ length: 49 }, (_, i) => 'LINE ' + (i + 1))].join('\r\n') + '\r\n\x1a', 'latin1'));
  const pages = [...t.querySelectorAll('.page')];
  assert.strictEqual(pages.length, 2);
  assert.ok(pages[0].querySelector('.pagenum') && pages[0].querySelector('.header'));
  assert.strictEqual(pages[1].querySelectorAll('.running').length, 0);
  assert.strictEqual(pages[1].textContent.trim(), '');
});

// ---- places of the lines, measured in printouts of the original T602 (bottoms of the glyphs in lines of 30 px, from the first line of the page)
const { sheets, toText } = require('../602export.js');
const linesOf = bytes => sheets(bytes, { profile: 'epson9-draft' }).map(s => {
  const at = new Map();
  for (const r of s.runs) at.set(r.y.toFixed(3), r.y / s.geometry.lh);
  const ys = [...at.values()].sort((a, b) => a - b);
  return ys.map(y => +(y - ys[0]).toFixed(2));
});

test('T22STAY: a style that stays on over the ends of lines and pages leaves every line in its place', () => {
  const doc = fs.readFileSync(path.join(DIR, 'T22STAY.602'));
  assert.deepStrictEqual(linesOf(doc), [[0, 1, 2, 4, 5, 6, 8, 10, 12, 13, 14, 15, 16, 18, 19, 21, 23, 25], [0, 1, 2], [0, 1.5, 3]]);
  assert.match(toText(doc), /BBB1\nBBB2 longer\n\nBBB3 n\nWW1\nWW2 n\nHH1\n\nHH2\n\nHH3\n\nN01\nUU1/);
});

test('crossing toggles: a style goes off where its own toggle is, the others stay', () => {
  const el = render('', Buffer.from('a\x02b\x13c\x02d\x13e\r\n', 'latin1'));
  const on = ch => { const out = []; const walk = (n, cls) => { for (const c of n.childNodes) { if (c.nodeType === 3) { if (c.nodeValue === ch) out.push(...cls); } else walk(c, cls.concat([...c.classList].filter(x => /bold|underline/.test(x)))); } }; walk(el.querySelector('.page'), []); return out.sort().join('+'); };
  assert.deepStrictEqual(['a', 'b', 'c', 'd', 'e'].map(on), ['', 'bold', 'bold+underline', 'underline', '']);
});

test('a picture starts one line below the text above, the gap of that text comes behind it (also before a high line)', () => {
  const pic = '.PI NONE.TIF,3,24,20', L = ['@PL 60', '@MT 3', '@MB 3', '@OP', '@LH 6', 'AAAA', pic, 'BBBB', 'CCCC', '@LH 3', 'DDDD', pic, 'EEEE', 'FFFF', pic, '\x10GGGG\x10', 'HHHH', '@LH 4', 'IIII', pic, 'JJJJ', 'KKKK'];
  const s = sheets(Buffer.from(L.join('\r\n') + '\r\n', 'latin1'), { profile: 'epson9-draft' })[0], lh = s.geometry.lh;
  const y = t => s.runs.find(r => r.text === t).y, r2 = v => +v.toFixed(2);
  assert.deepStrictEqual(['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE', 'FFFF', 'GGGG', 'HHHH', 'IIII', 'JJJJ', 'KKKK'].map(t => r2((y(t) - y('AAAA')) / lh)), [0, 4, 5, 6, 11, 13, 18, 20, 22, 26.5, 28]);
  assert.deepStrictEqual(s.images.map(i => r2((i.y - s.images[0].y) / lh + 1)), [1, 7, 14, 23]);
});

// every line of a document with something to print is one line of a page (two lines that ran into one were invisible to tests that only search for the text)
test('no line of a sample document is lost or runs into another one', () => {
  for (const name of Object.keys(manifest)) {
    if (['T16CMD', 'T17PG', 'T18MERGE'].includes(name)) continue;          // unknown commands are text there, the form is printed once per record
    const src = fs.readFileSync(path.join(DIR, name + '.602')).toString('latin1').split('\x1a')[0].split('\n').filter(l => !/^[@.]/.test(l) && [...l].some(c => c > ' ' && !'\x7f\x8d\xad\xfe\xff'.includes(c)));
    let got = 0;
    for (const p of render(name).querySelectorAll('.page')) {
      let text = '';
      const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) text += c.nodeValue; else if (c.nodeName === 'BR') text += '\n'; else if (!/running|picture/.test(c.className)) walk(c); } };
      walk(p);
      got += text.split('\n').filter(l => l.trim()).length;
    }
    assert.strictEqual(got, src.length, name);
  }
});
