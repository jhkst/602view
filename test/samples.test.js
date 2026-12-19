// The synthetic sample documents (samples/tests, made by tools/make-samples.js) were printed by the ORIGINAL T602 3.1
// (tools/dos/print_samples.py; reference PNGs in samples/tests/print, kept out of the repository). We must reproduce what T602 did with them.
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

function render(name) {
  const el = document.createElement('div');
  let b = fs.readFileSync(path.join(DIR, name + '.602'));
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
