// Renders EVERY document of the private corpus through the DOM writer (Latin and Cyrillic mode) and checks invariants
// that must hold for any T602 document. Set T602_CORPUS=/path/to/dir; skipped without it. The documents are never committed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');

const dir = process.env.T602_CORPUS;
const dom = new JSDOM('<!doctype html><div id="c"></div>');
global.document = dom.window.document;
const { DOMWriter } = require('../602domWriter.js');
const { T602Reader, FontStyle, CharsetMode } = require('../602reader.js');
const { RecordingWriter, toBuf } = require('./helpers');
global.FontStyle = FontStyle; global.LineHeight = { SINGLE: 6, ONE_HALF: 4, DOUBLE: 3 };

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
const count = s => { const m = new Map(); for (const ch of s) if (!/\s/.test(ch)) m.set(ch, (m.get(ch) || 0) + 1); return m; };

function check(file, mode) {
  const bytes = fs.readFileSync(file);
  const problems = [];
  const el = document.getElementById('c');
  const w = new DOMWriter(el);
  const r = new T602Reader(toBuf(bytes)); r.setCharsetMode(mode); r.render(w);
  const pages = [...el.querySelectorAll(':scope > .page')];
  if (pages.length === 0) problems.push('no page');
  pages.forEach((p, i) => {
    // one <br> per text line; with @LH 4 / @LH 3 a line takes 1.5 / 2 slots, so a page holds between PL/2 and PL lines
    const want = Number(p.style.getPropertyValue('--c602-lines'));
    const got = p.querySelectorAll('br').length + 1;
    if (got > want || got < Math.floor(want / 2)) problems.push(`page ${i + 1} has ${got} lines, @PL says ${want}`);
    if (/NaN|undefined|\[object/.test(p.textContent)) problems.push(`page ${i + 1} contains NaN/undefined`);
  });
  // nothing may get lost: every non-blank character the reader writes must appear in the output
  const rec = RecordingWriter.make();
  const r2 = new T602Reader(toBuf(bytes)); r2.setCharsetMode(mode); r2.render(rec);
  const have = count(el.textContent);
  for (const [ch, n] of count(rec.text)) if ((have.get(ch) || 0) < n) problems.push(`lost "${ch}" (${n} written, ${have.get(ch) || 0} shown)`);
  return problems;
}

test('private corpus: every document renders with all invariants (Latin and Cyrillic)', { skip: !dir && 'set T602_CORPUS' }, () => {
  const log = { warn: console.warn, info: console.info, debug: console.debug };
  console.warn = console.info = console.debug = () => {};
  const bad = []; let n = 0;
  const seen = new Set(); // the corpus has many copies of the same document: render each content once
  try {
    for (const f of walk(dir)) {
      const content = fs.readFileSync(f);
      if (content.slice(0, 4).toString('latin1') !== '@CT ') continue;
      const key = require('crypto').createHash('sha1').update(content).digest('hex');
      if (seen.has(key)) continue;
      seen.add(key);
      n++;
      for (const [name, mode] of [['latin', CharsetMode.LATIN], ['cyrillic', CharsetMode.CYRILLIC]]) {
        let pr;
        try { pr = check(f, mode); } catch (e) { pr = ['exception: ' + e.message]; }
        if (pr.length) bad.push(path.relative(dir, f) + ' [' + name + ']: ' + pr.slice(0, 3).join('; '));
      }
    }
  } finally { Object.assign(console, log); }
  assert.ok(n > 30, 'expected the whole corpus, found ' + n + ' distinct documents');
  console.log('# corpus: ' + n + ' distinct documents rendered');
  assert.deepStrictEqual(bad, []);
});
