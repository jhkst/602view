const test = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><div id="c"></div>');
global.document = dom.window.document;
const { DOMWriter } = require('../602domWriter.js');
const { T602Reader, FontStyle } = require('../602reader.js');
const { toBuf } = require('./helpers');

global.FontStyle = FontStyle; global.LineHeight = { SINGLE: 6, ONE_HALF: 4, DOUBLE: 3 };

function renderDom(s) {
  const el = document.getElementById('c');
  const w = new DOMWriter(el);
  new T602Reader(toBuf(s)).render(w);
  return el;
}

test('a document without any text (settings only, empty, or only a 1A) is one empty page, not nothing', () => {
  for (const src of ['', '@CT 0\r\n@PL 20\r\n@OP \r\n', '@CT 0\r\n@OP \r\n\x1a', '\x1a']) {
    assert.strictEqual(renderDom(src).querySelectorAll('.page').length, 1, JSON.stringify(src));
  }
});

test('tab writes 6 columns', () => {
  const el = renderDom('a\tb');
  assert.ok(el.textContent.includes('a      b'));
});

test('pages are created and the text is inside a page div', () => {
  const el = renderDom('@PL 20\nhello');
  assert.ok(el.querySelectorAll('.page').length >= 1);
  assert.ok(el.textContent.includes('hello'));
});

test('bold span wraps exactly the bold text', () => {
  const el = renderDom('a\x02bb\x02c');
  const b = el.querySelector('span.bold');
  assert.strictEqual(b.textContent, 'bb');
});

test('page break command creates another page', () => {
  const el = renderDom('a\n.pa\nb');
  assert.strictEqual(el.querySelectorAll('.page').length, 2);
});

// Expected layout taken from the original T602 3.1 print output (HF.602 experiment):
// PL 20, MT 3, MB 3, PN 5, 30 text lines -> 3 pages, 14/14/2 text lines,
// header on line 0, footer on line 19, '#' = page number (5,6,7).
function pageLines(el) {
  return [...el.querySelectorAll('.page')].map(p => p.innerHTML.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map(l => l.trim()));
}
test('header, footer, margins and pagination match original T602', () => {
  let src = '@CT 0\n@LM 1\n@RM 60\n@PL 20\n@MT 3\n@MB 3\n@PN 5\n@LH 6\n@HE Hlavicka - strana #\n@FO Paticka [#]\n';
  for (let i = 1; i <= 30; i++) src += 'Radek cislo ' + i + ' textu\n';
  const pages = pageLines(renderDom(src));
  assert.strictEqual(pages.length, 3);
  for (const p of pages) assert.strictEqual(p.length, 20);
  assert.strictEqual(pages[0][0], 'Hlavicka - strana 5');
  assert.strictEqual(pages[2][0], 'Hlavicka - strana 7');
  assert.strictEqual(pages[1][19], 'Paticka [6]');
  assert.deepStrictEqual(pages.map(p => p.filter(l => l.startsWith('Radek')).length), [14, 14, 2]);
  assert.strictEqual(pages[0][3], 'Radek cislo 1 textu');   // first text line = index MT
  assert.strictEqual(pages[0][16], 'Radek cislo 14 textu'); // last text line = PL-MB-1
  assert.strictEqual(pages[0][17] + pages[0][18], '');
});

test('without header/footer pages still have fixed height', () => {
  const pages = pageLines(renderDom('@PL 10\n@MT 2\n@MB 2\n' + 'x\n'.repeat(10)));
  for (const p of pages) assert.strictEqual(p.length, 10);
});

// Measured on printed output of the original T602 3.1 (S_*.602 experiments)
test('automatic page number: last line, centred, none with @OP or a footer; @PO/@LM/@RM do not move text', () => {
  const body = 'a\n';
  const lastLine = el => pageLines(el)[0][pageLines(el)[0].length - 1];
  assert.strictEqual(lastLine(renderDom('@PL 30\n@PN 7\n' + body)).trim(), '7');
  const raw = renderDom('@PL 30\n@PN 7\n' + body).innerHTML.split('<br>').pop().replace(/<[^>]+>/g, '');
  assert.strictEqual(raw.length, 5 + 32 + 1); // left column 5 + 32 spaces (centred in 65) + digit
  assert.strictEqual(lastLine(renderDom('@PL 30\n@OP\n' + body)), '');
  assert.strictEqual(lastLine(renderDom('@PL 30\n@FO foot\n' + body)), 'foot');
  const a = renderDom('@PL 30\n@LM 11\n@RM 40\n@PO 15\n' + body).innerHTML;
  const b = renderDom('@PL 30\n' + body).innerHTML;
  assert.strictEqual(a.replace(/Page \d+/, ''), b.replace(/Page \d+/, ''));
});

// original T602 print (E_FONT.602): a line containing high (0x10) or big (0x1D) text takes two lines,
// wide (0x0F), bold, italic, underline, indices do not change the height.
test('high and big lines take two line heights, wide does not', () => {
  const src = '@PL 40\n@MT 2\n@MB 2\nn1\n\x10high\x10\nn2\n\x1dbig\x1d\nn3\n\x0fwide\x0f\nn4\n';
  const page = renderDom(src).querySelector('.page');
  const marks = [...page.querySelectorAll('.tallMark')].map(m => m.style.getPropertyValue('--c602-box'));
  assert.deepStrictEqual(marks, ['2', '2']);        // a line of single height and one more line of paper for the doubled glyphs
  assert.strictEqual(page.querySelectorAll('.wideFont .tallMark, .tallMark .wideFont').length, 0);
  assert.strictEqual(page.querySelector('.highFont').style.getPropertyValue('--c602-up'), '');   // nothing moved yet: the gap above is one line
  assert.deepStrictEqual(pageLines(renderDom(src))[0].slice(2, 9), ['n1', 'high', 'n2', 'big', 'n3', 'wide', 'n4']);
});

// T602 (T21LH): after a gap of 1.5 or 2 lines the paper has moved already, so the doubled glyphs are drawn higher and the line is not taller by a whole line
test('a high line after @LH 4 or 3 is drawn higher and needs less extra paper', () => {
  const boxes = lh => {
    const page = renderDom('@PL 40\n@MT 2\n@MB 2\n@LH ' + lh + '\nnormal\n\x10high\x10\nnormal\n').querySelector('.page');
    return { up: page.querySelector('.highFont').style.getPropertyValue('--c602-up'), box: page.querySelector('.tallMark').style.getPropertyValue('--c602-box'),
      extra: page.querySelector('.tallMark').style.getPropertyValue('--c602-extra'), lines: page.style.getPropertyValue('--c602-lines') };
  };
  assert.deepStrictEqual(boxes(6), { up: '', box: '2', extra: '1', lines: '41' });
  assert.deepStrictEqual(boxes(4), { up: '0.5', box: '2', extra: '0.5', lines: '40.5' });   // gap 1.5 + 0.5
  assert.deepStrictEqual(boxes(3), { up: '1', box: '2', extra: '0', lines: '40' });          // gap 2 + 0
});

// original T602 print (E_LHM.602): the gap after a line is the @LH in effect while that line was written
test('@LH change applies from the next line on (transition does not reuse the new height)', () => {
  const nLines = src => pageLines(renderDom(src))[0].filter(l => /^[A-Z]\d/.test(l)).length;
  // capacity 10 units; A0..A2 at LH6 (1 unit), then LH3 (2 units): A0 A1 A2 B0 B1 B2 B3 at units 0,1,2,3,5,7,9
  let src = '@PL 12\n@MT 1\n@MB 1\n@PN 1\n';
  for (let i = 0; i < 3; i++) src += 'A' + i + '\n';
  src += '@LH 3\n';
  for (let i = 0; i < 12; i++) src += 'B' + i + '\n';
  assert.strictEqual(nLines(src), 7);
});

test('@LH 3 pages hold half as many lines', () => {
  const pages = pageLines(renderDom('@PL 12\n@MT 1\n@MB 1\n@LH 3\n' + Array.from({ length: 12 }, (_, i) => 'L' + i).join('\n') + '\n'));
  assert.deepStrictEqual(pages.map(p => p.filter(l => /^L\d/.test(l)).length), [5, 5, 2]);
});

test('empty @FO/@HE (as in real documents) mean no footer/header', () => {
  const pages = pageLines(renderDom('@PL 12\n@MT 2\n@MB 2\n@HE \n@FO \nx\n'));
  assert.strictEqual(pages[0][0], '');
  assert.strictEqual(pages[0][11], '1'); // empty footer -> automatic page number
});

test('charFilter option is applied to every character; style classes exist', () => {
  const el = document.getElementById('c');
  const w = new DOMWriter(el, { charFilter: ch => ch.toUpperCase() });
  new T602Reader(toBuf('ab\x01cd\x01\x11e\x11')).render(w);
  assert.ok(el.textContent.includes('ABCDE'));
  assert.ok(el.querySelector('span.elite'));
  assert.ok(el.querySelector('span.user1'));
});

test('page elements carry their line count for the print scaling', () => {
  const el = renderDom('@PL 30\n@MT 3\n@MB 3\nahoj\n');
  assert.strictEqual(el.querySelector('.page').style.getPropertyValue('--c602-lines'), '30');
});

// @CP measured in original T602 3.1 (print of X_CP*.602, X_Q*.602, X_D*.602): PL 20, MT 3, MB 3 -> 14 text lines per page.
// Rule: break before the next line when floor(n/2) is larger than the number of single lines still free.
for (const [lh, used, n, after, brk] of [
  [6, 10, 3, 5, false], [6, 10, 5, 5, false], [6, 10, 8, 5, false], [6, 10, 9, 5, false],
  [6, 10, 10, 5, true], [6, 10, 12, 5, true],
  [6, 12, 5, 4, false], [6, 12, 7, 1, true], [6, 12, 8, 1, true],
  [3, 4, 10, 3, false], [3, 4, 14, 3, true]]) {
  test(`@CP ${n} after ${used} lines at @LH ${lh} ${brk ? 'breaks' : 'does not break'} the page (like T602)`, () => {
    const el = renderDom('@PL 20\n@MT 3\n@MB 3\n@LH ' + lh + '\n' +
      Array.from({ length: used }, (_, i) => 'L' + String(i + 1).padStart(2, '0')).join('\n') + '\n@CP ' + n + '\n' +
      Array.from({ length: after }, (_, i) => 'A' + String(i + 1).padStart(2, '0')).join('\n') + '\n');
    const first = el.querySelector('.page').textContent;
    assert.strictEqual(first.includes('A01'), !brk, 'A01 on page 1 when no break');
  });
}

// The same rule at other page lengths and margins (X_CQ*.602: PL 30 / MT 4 / MB 2, PL 14 / MT 2 / MB 2, PL 40 / MT 6 / MB 6, always 4 lines free):
// @CP 9 does not break, @CP 10 does. Measured in the original T602 3.1.
for (const [pl, mt, mb] of [[30, 4, 2], [14, 2, 2], [40, 6, 6]]) for (const [n, brk] of [[9, false], [10, true]]) {
  test(`@CP ${n} with 4 free lines at @PL ${pl} @MT ${mt} @MB ${mb} ${brk ? 'breaks' : 'does not break'} the page (like T602)`, () => {
    const used = pl - mt - mb - 4;
    const el = renderDom(`@PL ${pl}\n@MT ${mt}\n@MB ${mb}\n@LH 6\n` + Array.from({ length: used }, (_, i) => 'L' + (i + 1)).join('\n') + `\n@CP ${n}\nMARK\n`);
    assert.strictEqual(el.querySelector('.page').textContent.includes('MARK'), !brk);
    assert.strictEqual(el.querySelectorAll('.page').length, brk ? 2 : 1);
  });
}

test('"~" in header and footer is printed literally, "#" is the page number (original T602)', () => {
  const el = renderDom('@PL 20\n@MT 3\n@MB 3\n@HE Zahlavi ~ tilda # x\n@FO ~~~ # ~~~\nL01\n');
  const t = el.querySelector('.page').textContent;
  assert.ok(t.includes('Zahlavi ~ tilda 1 x'));
  assert.ok(t.includes('~~~ 1 ~~~'));
});

test('@ST (saved style line) and a bare @PG do not change the layout (original T602 print)', () => {
  const lines = Array.from({ length: 16 }, (_, i) => 'L' + String(i + 1).padStart(2, '0')).join('\n') + '\n';
  const base = renderDom('@PL 20\n@MT 3\n@MB 3\n' + lines).innerHTML;
  const withSt = renderDom('@PL 20\n@MT 3\n@MB 3\n@ST TEST,1,30,1,8,2,0,1,1,0,0,6,12,18\n' + lines).innerHTML;
  assert.strictEqual(withSt, base);
  const pg = renderDom('@PL 20\n@MT 3\n@MB 3\nL01\n@PG\nL02\n');
  assert.strictEqual(pg.querySelectorAll('.page').length, 1);
});

// .PI measured in the original T602 3.1 printout: the next text line comes `height` lines after the line before the
// picture (+1 for that line itself); the .PI line prints nothing.
test('.PI reserves its height in lines and moves the following text (page layout)', () => {
  const body = '@PL 20\n@MT 3\n@MB 3\n' + 'L01\nL02\nL03\n.PI IBMPC.TIF,5,20,0\n' +
    Array.from({ length: 8 }, (_, i) => 'A' + String(i + 1).padStart(2, '0')).join('\n') + '\n';
  const pages = [...renderDom(body).querySelectorAll('.page')].map(p => p.textContent);
  assert.ok(pages[0].includes('A06') && !pages[0].includes('A07'), 'A01..A06 fit below a 5 line picture');
  assert.ok(pages[1].includes('A07'));
  assert.ok(!pages.join('').includes('.PI'));
});

test('.PI shows a framed placeholder (or the picture when a url is known) with size, margin and rotation', () => {
  const el = document.getElementById('c');
  const w = new DOMWriter(el, { pictureUrl: n => n === 'A.BMP' ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : null });
  new T602Reader(toBuf('x\n.PI A.BMP,6,30,4,90,i\n.PI B.TIF,3,10,0\ny\n')).render(w);
  const [a, b] = el.querySelectorAll('.picture');
  assert.strictEqual(a.style.getPropertyValue('--pic-h'), '6');
  assert.strictEqual(a.style.getPropertyValue('--pic-w'), '30');
  assert.strictEqual(a.style.marginLeft, '4ch');
  assert.ok(a.querySelector('img'), 'picture is shown when a url exists');
  assert.match(a.querySelector('img').style.transform, /rotate\(90deg\)/);
  assert.strictEqual(a.querySelector('img').style.filter, 'invert(1)');
  assert.ok(!b.querySelector('img'));
  assert.match(b.textContent, /B\.TIF/);
});

test('leftColumns option sets the blank columns left of the text (default 5)', () => {
  const el = document.getElementById('c');
  new T602Reader(toBuf('@PL 10\n@MT 1\n@MB 1\nabc\n')).render(new DOMWriter(el, { leftColumns: 0 }));
  assert.ok(el.textContent.includes('abc') && !/ {1,}abc/.test(el.textContent.split('abc')[0].slice(-3)));
  const def = renderDom('@PL 10\n@MT 1\n@MB 1\nabc\n');
  assert.ok(def.textContent.includes('     abc'));
});

// ---- pictures: placeholder frame only when the picture is missing, rotated pictures keep fitting into the box
function renderPic(line, pictureUrl) {
  const el = document.createElement('div');
  new T602Reader(toBuf(line + '\n')).render(new DOMWriter(el, { pictureUrl }));
  return el.querySelector('.picture');
}
test('a missing picture gets the placeholder class, a shown picture does not', () => {
  assert.ok(renderPic('.PI A.TIF,5,20,0', null).classList.contains('placeholder'));
  const shown = renderPic('.PI A.TIF,5,20,0', () => 'blob:x');
  assert.ok(!shown.classList.contains('placeholder'));
  assert.ok(shown.querySelector('img'));
});

test('a picture that is not shown says why in its frame and in the tooltip', () => {
  const el = document.createElement('div');
  new T602Reader(toBuf('.PI A.TGA,5,20,0\n.PI B.TIF,5,20,0\n')).render(new DOMWriter(el, { pictureUrl: () => null, pictureNote: n => n === 'A.TGA' ? 'Text602 does not work with colour pictures' : null }));
  const [a, b] = el.querySelectorAll('.picture');
  assert.strictEqual(a.querySelector('.pictureNote').textContent, 'Text602 does not work with colour pictures');
  assert.strictEqual(a.title, 'A.TGA: Text602 does not work with colour pictures');
  assert.strictEqual(b.querySelector('.pictureNote'), null);
  assert.strictEqual(b.title, 'B.TIF');
});

test('a rotated picture: 90/270 swap the box (class + centring), 180 does not', () => {
  const img = deg => renderPic('.PI A.TIF,5,20,0,' + deg, () => 'blob:x').querySelector('img');
  assert.strictEqual(img(90).className, 'rot90');
  assert.match(img(90).style.transform, /translate\(-50%, -50%\) rotate\(90deg\)/);
  assert.strictEqual(img(270).className, 'rot270');
  assert.strictEqual(img(180).className, 'rot180');
  assert.strictEqual(img(180).style.transform, 'rotate(180deg)');
});

test('high and big text are doubled downwards, not about the middle of the line', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', '602.css'), 'utf8');
  for (const cls of ['highFont', 'bigFont']) {
    const rule = new RegExp('\\.c602\\.' + cls + ' \\{[^}]*\\}').exec(css)[0];
    assert.doesNotMatch(rule, /transform-origin:\s*left center/);
    assert.match(rule, /transform-origin:\s*0 calc\(-1 \* \(var\(--c602-line/);
  }
});
