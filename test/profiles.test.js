const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { T602Profiles: P } = require('../602profiles.js');
const { render } = require('./helpers');
const { FontStyle } = require('../602reader.js');

test('profile ids are unique, default exists and is first', () => {
  const ids = P.list().map(p => p.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.strictEqual(ids[0], P.DEFAULT);
  assert.strictEqual(P.get('no-such-profile').id, P.DEFAULT);
});

test('every profile is complete and JSON serialisable', () => {
  for (const { id } of P.list()) {
    const p = P.get(id);
    assert.ok(p.name && p.description && p.source, id);
    assert.ok(p.page && p.font && p.font.family && p.ink && p.desk, id);
    assert.ok(Array.isArray(p.supports), id);
    assert.ok(p.font.sizePx || (p.font.cpi && p.font.lpi), id + ' needs size or cpi/lpi');
    for (const s of p.supports) assert.ok(P.STYLES.includes(s) || P.USER.includes(s), id + ' unknown style ' + s);
    for (const u of Object.keys(p.user)) assert.ok(p.supports.includes(u), id + ': ' + u + ' defined but not supported');
    JSON.parse(JSON.stringify(p));
  }
});

test('physical profiles: 10 cpi / 6 lpi give 4.2333 mm per character and line', () => {
  const css = P.css(P.get('a4-paper'), '#x');
  assert.match(css, /font-size:4\.2333mm/);
  assert.match(css, /line-height:4\.2333mm/);
  assert.match(css, /width:210mm/);
});

test('unsupported styles are switched off, supported ones are not', () => {
  const plain = P.css(P.get('ascii-plain'), '#x');
  assert.match(plain, /\.bold\{font-weight:inherit/);
  assert.match(plain, /\.wideFont\{display:inline/);
  const clean = P.css(P.get('clean'), '#x');
  assert.doesNotMatch(clean, /\.bold\{/);
});

test('user fonts only render in profiles that define them', () => {
  assert.match(P.css(P.get('canon-lbp'), '#x'), /\.user5\{background:#000/);
  assert.match(P.css(P.get('starjet-color'), '#x'), /\.user1\{color:#d62828/);
  assert.doesNotMatch(P.css(P.get('epson9-draft'), '#x'), /\.user1\{/);
});

test('elite and condensed scale the font from 10 cpi', () => {
  const css = P.css(P.get('clean'), '#x');
  assert.match(css, /\.elite\{font-size:83\.33%/);
  assert.match(css, /\.condensed\{font-size:58\.3\d%/);
});

test('apply() sets the attribute and replaces (not accumulates) the style element', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="c"></div></body></html>');
  const el = dom.window.document.getElementById('c');
  P.apply(el, 'canon-lbp');
  P.apply(el, 'epson24-lq');
  assert.strictEqual(el.getAttribute('data-t602-profile'), 'epson24-lq');
  const styles = dom.window.document.querySelectorAll('#t602-profile-style');
  assert.strictEqual(styles.length, 1);
  assert.match(styles[0].textContent, /epson24-lq/);
  assert.doesNotMatch(styles[0].textContent, /canon-lbp/);
});

test('plainChar strips Czech diacritics only', () => {
  assert.strictEqual([...'ěščřžýáíéúůďťň'].map(P.plainChar).join(''), 'escrzyaieuudtn');
  assert.strictEqual(P.plainChar('Ž'), 'Z');
  assert.strictEqual(P.plainChar('a'), 'a');
  assert.strictEqual(P.plainChar('─'), '─');
});

test('reader passes elite, condensed and user fonts to the writer', () => {
  const w = render('\x01a\x01\x03b\x03\x11c\x11\x12d\x12\x15e\x15\x17f\x17\x18g\x18\x19h\x19');
  const styles = w.calls.filter(c => c[0] === 'style').map(c => c[1]);
  assert.deepStrictEqual(styles, [
    FontStyle.ELITE, FontStyle.ELITE, FontStyle.CONDENSED, FontStyle.CONDENSED,
    FontStyle.USER1, FontStyle.USER1, FontStyle.USER2, FontStyle.USER2, FontStyle.USER3, FontStyle.USER3,
    FontStyle.USER4, FontStyle.USER4, FontStyle.USER5, FontStyle.USER5, FontStyle.USER6, FontStyle.USER6]);
});

test('clean profile pages have one fixed width (80 characters) regardless of content', () => {
  const css = P.css(P.get('clean'), '#x');
  assert.match(css, /box-sizing:content-box;width:80ch/);
  assert.doesNotMatch(css, /fit-content/);
});

test('every profile prints on A4 with true paper metrics and shrinks tall pages', () => {
  for (const { id } of P.list()) {
    const css = P.css(P.get(id), '#x');
    const m = css.match(/@media print\{[^]*?\}\}/);
    assert.ok(m, id + ' has print rules');
    assert.match(m[0], /--c602-lh:min\(4\.2333mm,calc\(\d+mm \/ var\(--c602-lines,\d+\)\)\)/, id);
    assert.match(m[0], /line-height:var\(--c602-lh\)/, id);
  }
});

test('print stylesheet: one page per sheet, no screen chrome', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', '602.css'), 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /size: A4/);
  assert.match(print, /#control \{ display: none/);
  assert.match(print, /break-after: page/);
  assert.match(print, /height: 297mm/);
});

test('editor profile: bold 8 x 15 pixel grid, no editor-only marks', () => {
  const p = P.get('editor');
  assert.strictEqual(p.eolMark, undefined);
  assert.strictEqual(p.leftColumns, 0);
  const css = P.css(p, '#x');
  assert.match(css, /font-size:13\.333px/);
  assert.match(css, /line-height:15\.00px/);
  assert.match(css, /font-weight:700/);
  assert.doesNotMatch(css, /\.eol/);
});

test('clean profile: line height equals the box drawing glyph height (frames are not broken)', () => {
  const f = P.get('clean').font;
  assert.strictEqual(f.lineHeight, 1.3);
  assert.strictEqual(Math.round(f.sizePx * f.lineHeight * 1000) / 1000, 20); // whole pixels: no rounding gaps between rows
});

test('a user font replaces the profile font and keeps the width of a character (columns do not move)', () => {
  const none = P.css(P.get('clean'), '#x');
  const narrow = P.css(P.get('clean'), '#x', { fontFamily: '"My Font"', advance: 0.5 });
  assert.match(narrow, /font-family:"My Font", "T602 Box", 'IBM Plex Mono'/);
  assert.match(none, /font-size:15\.3846px/);
  assert.match(narrow, /font-size:18\.4615px/); // 15.3846 * 0.6 / 0.5
  assert.match(P.css(P.get('a4-paper'), '#x', { fontFamily: '"F"', advance: 0.6 }), /font-size:4\.2333mm/);
  assert.match(P.css(P.get('a4-paper'), '#x', { fontFamily: '"F"', advance: 0.3 }), /font-size:8\.4667mm/);
  // print rules follow the same scale
  assert.match(P.css(P.get('a4-paper'), '#x', { fontFamily: '"F"', advance: 0.3 }).match(/@media print\{[^]*?\}\}/)[0], /font-size:calc\(var\(--c602-lh\) \* 2\.0/);
  assert.strictEqual(P.css(P.get('clean'), '#x', {}), none, 'no options = unchanged');
});

test('a line wider than the page is clipped at the paper edge on the screen, as on paper (not stretching the page)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', '602.css'), 'utf8');
  const rule = /\.c602\.page\s*\{[^}]*\}/.exec(css)[0];
  assert.match(rule, /overflow-x:\s*clip/);
  assert.doesNotMatch(rule, /overflow(-y)?:\s*hidden/, 'high and big type may reach above its line');
  assert.match(css, /@media print[\s\S]*\.c602\.page[\s\S]*overflow:\s*hidden/, 'on paper the page is clipped on every side');
});

// On the screen a page is a sheet in A4 proportions, whatever its number of lines (the editor profile shows the window of the editor, not paper).
test('every paper profile gives the page the proportions of an A4 sheet on the screen; the editor profile does not', () => {
  for (const { id } of P.list()) {
    const p = P.get(id);
    const css = P.css(p, '#o');
    const screen = css.split('@media print')[0];
    if (p.page.noSheet) { assert.ok(!/aspect-ratio/.test(css), p.id); continue; }
    assert.match(screen, /aspect-ratio:210 \/ 297/, p.id);
    assert.ok(!/aspect-ratio/.test(css.slice(css.indexOf('@media print'))), 'the print rule has its own sheet: ' + p.id);
    // a page with more lines than the sheet takes is squeezed on the screen as it is in print
    assert.match(screen, /--c602-line:(min\(|var\(--c602-lh\))/, p.id);
  }
  assert.ok(P.get('clean').page.maxCh && !P.get('clean').page.noSheet);
  assert.ok(P.get('editor').page.noSheet);
});

test('a fluid page is not capped to the width of the window: the viewer shrinks the whole sheet to fit (a cap clipped the text on a phone)', () => {
  for (const id of ['clean', 'editor']) {
    const css = P.css(P.get(id), '#c');
    assert.ok(!/max-width:\s*calc\(/.test(css), id + ': max-width calc(...) must not stay');
    assert.match(css, /max-width:\s*none/, id + ': explicitly no cap');
  }
});

test('the box drawing glyphs of every profile come from the bundled font: a device without Courier must not put in a font of another width', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', '602.css'), 'utf8');
  assert.match(css, /font-family: 'T602 Box'[^}]*unicode-range: U\+2500-259F/);
  for (const p of P.list()) assert.match(P.css(P.get(p.id), '#c'), /font-family:"T602 Box", /, p.id);
  assert.match(P.css(P.get('a4-paper'), '#c', { fontFamily: '"U"', advance: 0.6 }), /font-family:"U", "T602 Box", /, 'the font of the user is the first');
});
