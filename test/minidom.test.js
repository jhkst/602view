// The small DOM of 602minidom.js against jsdom: the same documents rendered on both must give the same sheets, the same text and the same HTML.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const E = require('../602export.js');
const { createDocument } = require('../602minidom.js');

const dir = path.join(__dirname, '..', 'samples');
const docs = [...fs.readdirSync(dir).filter(f => f.endsWith('.602')).map(f => path.join(dir, f)),
  ...fs.readdirSync(path.join(dir, 'tests')).filter(f => f.endsWith('.602')).map(f => path.join(dir, 'tests', f))];
const normHtml = h => new JSDOM(h).window.document.documentElement.outerHTML;     // both through the same parser and serializer

test('minidom: every sample document gives the same sheets, text and HTML as on jsdom (3 profiles, both charset modes)', () => {
  let n = 0;
  for (const f of docs) {
    const b = fs.readFileSync(f);
    for (const profile of ['clean', 'a4-paper', 'canon-lbp']) for (const cyrillic of [false, true]) {
      const o = { profile, cyrillic, pictureDirs: [path.join(dir, 'tests')] };
      const where = path.basename(f) + ' ' + profile + (cyrillic ? ' cyrillic' : '');
      assert.deepStrictEqual(JSON.stringify(E.sheets(b, o)), JSON.stringify(E.sheets(b, { ...o, dom: 'jsdom' })), 'sheets of ' + where);
      assert.strictEqual(E.toText(b, o), E.toText(b, { ...o, dom: 'jsdom' }), 'text of ' + where);
      assert.strictEqual(normHtml(E.toHtml(b, o)), normHtml(E.toHtml(b, { ...o, dom: 'jsdom' })), 'HTML of ' + where);
      n++;
    }
  }
  assert.ok(n >= 100, 'compared ' + n);
});

test('minidom: the parts of the DOM that the writer uses behave like a browser', () => {
  const d = createDocument();
  const el = d.createElement('div');
  el.id = 'x'; el.className = 'a b'; el.title = 'T "q" & <t>';
  el.style.setProperty('--n', '5'); el.style.marginLeft = '3ch'; el.style.width = '2em';
  el.classList.add('c'); el.classList.add('a'); el.classList.remove('b');
  const t = d.createTextNode('1 < 2 & 3\u00a0>');
  const span = d.createElement('span'); span.appendChild(t);
  el.appendChild(span); el.appendChild(d.createElement('br'));
  const img = d.createElement('img'); img.src = 'p.png'; img.alt = 'a'; img.style.filter = 'invert(1)'; el.appendChild(img);
  const ref = new JSDOM('<!doctype html><body></body>').window.document;
  const r = ref.createElement('div');
  r.id = 'x'; r.className = 'a b'; r.title = 'T "q" & <t>';
  r.style.setProperty('--n', '5'); r.style.marginLeft = '3ch'; r.style.width = '2em';
  r.classList.add('c'); r.classList.add('a'); r.classList.remove('b');
  const rs = ref.createElement('span'); rs.appendChild(ref.createTextNode('1 < 2 & 3\u00a0>'));
  r.appendChild(rs); r.appendChild(ref.createElement('br'));
  const ri = ref.createElement('img'); ri.src = 'p.png'; ri.alt = 'a'; ri.style.filter = 'invert(1)'; r.appendChild(ri);
  assert.strictEqual(el.outerHTML, r.outerHTML);
  assert.strictEqual(el.textContent, r.textContent);
  assert.strictEqual(el.getAttribute('style'), r.getAttribute('style'));
  assert.strictEqual(el.style.getPropertyValue('--n'), '5');
  assert.strictEqual(el.style.marginLeft, '3ch');
  assert.deepStrictEqual(el.querySelectorAll('span, img').map(x => x.tagName), [...r.querySelectorAll('span, img')].map(x => x.tagName));
  assert.strictEqual(el.querySelector('img').getAttribute('src'), 'p.png');
  assert.strictEqual(!!el.querySelector('div span'), !!r.querySelector('div span'));        // the element itself counts as the ancestor
  assert.strictEqual(!!el.querySelector('p span'), !!r.querySelector('p span'));
  span.remove();
  assert.strictEqual(el.querySelector('span'), null);
  assert.strictEqual(span.parentNode, null);
  el.replaceChildren();
  assert.strictEqual(el.childNodes.length, 0);
  el.textContent = 'a<b';
  assert.strictEqual(el.innerHTML, 'a&lt;b');
});

test('minidom: markup in text and attributes is escaped and never becomes an element', () => {
  const d = createDocument();
  const el = d.createElement('p');
  el.title = '"><img src=x onerror=alert(1)>';
  el.appendChild(d.createTextNode('<script>alert(1)</script>'));
  const parsed = new JSDOM(el.outerHTML).window.document;
  assert.strictEqual(parsed.querySelectorAll('img, script').length, 0);
  assert.strictEqual(parsed.querySelector('p').getAttribute('title'), el.title);
  assert.strictEqual(parsed.querySelector('p').textContent, '<script>alert(1)</script>');
});

test('minidom: a render does not need jsdom (the default DOM is the small one)', () => {
  const r = E.render(Buffer.from('@CT 0\r\nahoj\r\n'), {});
  assert.strictEqual(r.document.constructor.name, 'MiniDocument');
  assert.ok(r.pages.length >= 1);
  r.dispose();
});
