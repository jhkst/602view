// Runs the reader over a private corpus of real T602 documents (never committed).
// Set T602_CORPUS=/path/to/dir; without it the suite is skipped.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { render } = require('./helpers');

const dir = process.env.T602_CORPUS;
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}

test('private corpus: all documents render without exceptions', { skip: !dir && 'set T602_CORPUS' }, () => {
  const bad = [];
  let n = 0;
  const log = { warn: console.warn, info: console.info, debug: console.debug };
  console.warn = console.info = console.debug = () => {};
  try {
    for (const f of walk(dir)) {
      const b = fs.readFileSync(f);
      if (b.slice(0, 4).toString('latin1') !== '@CT ') continue;
      n++;
      try { render(b); } catch (e) { bad.push(f + ': ' + e.message); }
    }
  } finally { Object.assign(console, log); }
  assert.ok(n > 0, 'no T602 documents found');
  assert.deepStrictEqual(bad, []);
});

// Page counts printed by the ORIGINAL T602 3.1 (measured in the original) for documents shipped with it.
const { JSDOM } = require('jsdom');
const EXPECTED_PAGES = { 'S602/T602_31/CTI_T602.602': 2, 'S602/T602_31/CTI_MATD.602': 27 };
test('private corpus: page counts equal original T602 print', { skip: !dir && 'set T602_CORPUS' }, () => {
  global.document = new JSDOM('<div id="c"></div>').window.document;
  const { DOMWriter } = require('../602domWriter.js');
  const { T602Reader, FontStyle } = require('../602reader.js');
  global.FontStyle = FontStyle; global.LineHeight = { SINGLE: 6, ONE_HALF: 4, DOUBLE: 3 };
  const { toBuf } = require('./helpers');
  const files = walk(dir);
  const log = { warn: console.warn, info: console.info, debug: console.debug };
  console.warn = console.info = console.debug = () => {};
  const got = {};
  try {
    for (const name of Object.keys(EXPECTED_PAGES)) {
      const f = files.find(x => x.endsWith('/' + name) && fs.readFileSync(x).slice(0, 4).toString('latin1') === '@CT ');
      if (!f) continue;
      const el = document.getElementById('c');
      new T602Reader(toBuf(fs.readFileSync(f))).render(new DOMWriter(el));
      got[name] = el.querySelectorAll('.page').length;
    }
  } finally { Object.assign(console, log); }
  const want = Object.fromEntries(Object.entries(EXPECTED_PAGES).filter(([k]) => k in got));
  assert.ok(Object.keys(want).length > 0, 'sample documents not found');
  assert.deepStrictEqual(got, want);
});

test('private corpus: other formats under .602/.doc are recognised, everything else renders', { skip: !dir && 'set T602_CORPUS' }, () => {
  const { NotT602Error } = require('../602reader.js');
  const seen = {}; const bad = [];
  const log = { warn: console.warn, info: console.info, debug: console.debug };
  console.warn = console.info = console.debug = () => {};
  try {
    for (const f of walk(dir)) {
      if (!/\.(602|t602)$/i.test(f)) continue;
      const b = fs.readFileSync(f);
      if (b.slice(0, 4).toString('latin1') === '@CT ') continue;
      try { render(b); seen.text = (seen.text || 0) + 1; } catch (e) {
        if (e instanceof NotT602Error) seen[e.kind] = (seen[e.kind] || 0) + 1; else bad.push(path.basename(f) + ': ' + e.message);
      }
    }
  } finally { Object.assign(console, log); }
  assert.deepStrictEqual(bad, []);
  console.log('# corpus files that do not start with "@CT ": ' + JSON.stringify(seen));
});
