// The viewer page (index.html): the script finds its controls by id, so an id that is missing or used twice breaks the page without any other test noticing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const doc = new JSDOM(html).window.document;
const script = [...doc.querySelectorAll('script:not([src])')].map(s => s.textContent).join('\n');

test('every id the script asks for is in the page, and no id is used twice', () => {
  const wanted = new Set([...script.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]));
  assert.ok(wanted.size >= 10);
  for (const id of wanted) assert.ok(doc.getElementById(id), 'missing #' + id);
  const ids = [...doc.querySelectorAll('[id]')].map(e => e.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'duplicate id');
});

test('the controls the render check and the links rely on exist: both charset modes, the file input, the printer', () => {
  assert.deepStrictEqual([...doc.querySelectorAll('input[name="charsetMode"]')].map(i => i.value), ['latin', 'cyrillic']);
  assert.strictEqual(doc.getElementById('fileInput').multiple, true);
  assert.strictEqual(doc.getElementById('profile').tagName, 'SELECT');
  assert.ok(doc.getElementById('control') && doc.getElementById('content') && doc.getElementById('empty'));
});

test('a narrow window has its own layout, the sheet is fitted on the screen only, and nothing of the bar is printed', () => {
  assert.match(html, /@media \(max-width: 600px\)/);
  assert.match(html, /@media screen \{ #content \.page \{ zoom: var\(--fit, 1\); \} \}/);
  assert.match(html, /\[hidden\] \{ display: none !important; \}/);   // the buttons set their own display; hidden must still win
  assert.match(fs.readFileSync(path.join(__dirname, '..', '602.css'), 'utf8'), /#control \{ display: none !important; \}/);
});
