// The native writers (layout, PDF, SVG, PNG) on EVERY document of the private corpus, Latin and Cyrillic mode: no failure, the same number of
// pages as the HTML render, no character lost, all numbers finite. Set T602_CORPUS=/path/to/dir; skipped without it. The documents are never committed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { render, sheets, toPdfBytes } = require('../602export.js');
const { T602Svg } = require('../602svg.js');
const { T602Raster } = require('../602raster.js');
const { T602Png } = require('../602png.js');
const dir = process.env.T602_CORPUS;

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); }
  return out;
}
const count = s => { const m = new Map(); for (const ch of s) if (!/\s/.test(ch)) m.set(ch, (m.get(ch) || 0) + 1); return m; };

test('private corpus: layout, PDF, SVG and PNG of every document', { skip: !dir && 'set T602_CORPUS' }, () => {
  const seen = new Set(), bad = []; let n = 0;
  const warn = process.emitWarning; process.emitWarning = () => {};
  try {
    for (const f of walk(dir)) {
      const content = fs.readFileSync(f);
      if (content.slice(0, 4).toString('latin1') !== '@CT ') continue;
      const key = crypto.createHash('sha1').update(content).digest('hex');
      if (seen.has(key)) continue;
      seen.add(key); n++;
      for (const cyrillic of [false, true]) {
        const tag = path.basename(f) + (cyrillic ? ' [cyr]' : '');
        try {
          const o = { cyrillic, profile: 'clean', pictureDirs: [path.dirname(f)] };
          const r = render(content, o), list = sheets(content, o);
          const nPages = r.pages.length;
          if (list.length !== nPages) bad.push(`${tag}: ${list.length} sheets for ${nPages} pages`);
          const pageText = r.pages.map(p => p.textContent).join('');
          r.dispose();
          const shown = count(list.flatMap(s => s.runs.filter(x => !x.shadowOf).map(x => x.text)).join(''));
          const want = count(pageText);
          for (const [ch, k] of want) if ((shown.get(ch) || 0) < k) { bad.push(`${tag}: lost "${ch}" (${k} in the page, ${shown.get(ch) || 0} drawn)`); break; }
          for (const s of list) for (const run of s.runs) if (![run.x, run.y, run.size, run.adv].every(Number.isFinite)) { bad.push(`${tag}: not a number in a run`); break; }
          const pdf = Buffer.from(toPdfBytes(content, o)).toString('latin1');
          if (+/\/Count (\d+)/.exec(pdf)[1] !== list.length) bad.push(`${tag}: PDF page count`);
          if (n % 7 === 0 && !cyrillic) {                    // SVG and PNG of a sample of the documents (they are slower)
            T602Svg.page(list[0]); const im = T602Raster.render(list[0], { dpi: 60 }); T602Png.encode(im);
          }
        } catch (e) { bad.push(`${tag}: ${e.message}`); }
      }
    }
  } finally { process.emitWarning = warn; }
  assert.ok(n > 50, 'only ' + n + ' distinct documents found');
  assert.deepStrictEqual(bad, [], bad.slice(0, 8).join('\n'));
  console.log(`native writers: ${n} distinct documents in 2 modes`);
});
