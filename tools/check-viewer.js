#!/usr/bin/env node
// Browser check of the viewer page (needs the `playwright` package with Chromium: npm i -g playwright). It guards against the faults that
// only show on a real screen, found on phones:
//   * a sheet that is shrunk to the window (--fit) must not change the widths of wide and big text when the document is rendered AGAIN
//     (another printer, another file): the widths are measured in the page, so a shrunk page made them too small and letters overlapped
//   * every glyph of a profile has the same advance (0.6 em) in all four styles: bold and regular of one line, frames, Czech letters and
//     Cyrillic must line up even on a device that has no Courier
//   * the page does not scroll sideways
//   node tools/check-viewer.js
/* global document, window, T602Profiles, getComputedStyle, DOMMatrix */   // used inside page.evaluate, which runs in the browser
const fs = require('fs'), path = require('path'), http = require('http');
const { execSync } = require('child_process');
const { sheets } = require('../602export.js');
const ROOT = path.join(__dirname, '..');
const SAMPLES = path.join(ROOT, 'samples', 'tests');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json' };

function loadPlaywright() {
  try { return require('playwright'); } catch (e) { /* try the global install */ }
  return require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}

// The baselines of the lines of a document in the page, in lines (one probe without size in front of the first text of every line: a probe inside a high span is
// transformed with it, so it is where the baseline of the doubled glyphs is). A browser rounds the ascent and the descent of a font to whole pixels,
// which is up to a pixel on a small, shrunk sheet: that much is allowed
async function baselineSteps(page) {
  return page.evaluate(() => {
    const sheet = document.querySelector('#content .c602.page');
    const ref = document.createElement('div'); ref.style.cssText = 'position:absolute;visibility:hidden;width:1px;height:var(--c602-line,1.15em)'; sheet.appendChild(ref);
    const linePx = ref.getBoundingClientRect().height; ref.remove();
    const firsts = []; let first = null;
    const walk = node => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) { if (!first && n.nodeValue.trim()) { first = n; firsts.push(n); } }
        else if (n.nodeName === 'BR') first = null;
        else if (n.nodeType === 1 && !n.classList.contains('running')) walk(n);
      }
    };
    walk(sheet);
    const probes = firsts.map(t => { const p = document.createElement('i'); p.style.cssText = 'display:inline-block;width:0;height:0'; t.parentNode.insertBefore(p, t); return p; });
    const ys = probes.map(p => p.getBoundingClientRect().top);
    probes.forEach(p => p.remove());
    return { linePx, steps: ys.slice(1).map((y, i) => (y - ys[i]) / linePx) };
  });
}

// widths of the same glyph repeated, in em, for every style: all must be 0.6 em
const PROBES = ['a', 'W', 'ě', 'ů', '─', '│', '█', 'Ж', 'Ω', '0'];

async function probeAdvance(page) {
  return page.evaluate(async probes => {
    const content = document.getElementById('content');
    const sheet = content.querySelector('.c602.page');
    const prev = content.style.getPropertyValue('--fit');
    content.style.setProperty('--fit', '1');
    const rows = [];
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:0;top:0';
    sheet.appendChild(wrap);
    const styles = { regular: '', bold: 'font-weight:bold', italic: 'font-style:italic', boldItalic: 'font-weight:bold;font-style:italic' };
    const spans = [];
    for (const [sn, css] of Object.entries(styles)) for (const g of probes) {
      const s = document.createElement('span'); s.style.cssText = css; s.textContent = g.repeat(40); wrap.appendChild(s); spans.push([sn, g, s]);
    }
    await document.fonts.ready; await new Promise(r => setTimeout(r, 250));
    for (const [sn, g, s] of spans) {
      const fs = parseFloat(getComputedStyle(s).fontSize);
      rows.push({ style: sn, glyph: g, em: s.getBoundingClientRect().width / 40 / fs, family: getComputedStyle(s).fontFamily.split(',')[0] });
    }
    wrap.remove(); content.style.setProperty('--fit', prev);
    return rows;
  }, PROBES);
}

(async () => {
  const { chromium } = loadPlaywright();
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const bad = [];
  const fail = msg => { bad.push(msg); console.log('FAIL ' + msg); };
  let checks = 0;
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await (await browser.newContext({ viewport: vp })).newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    const profiles = await page.evaluate(() => T602Profiles.list().map(p => p.id));
    for (const sample of ['T05STYLE', 'T14BOX', 'T21LH', 'T22STAY']) {
      await page.setInputFiles('#fileInput', [path.join(SAMPLES, sample + '.602')]);
      await page.waitForSelector('#content .c602.page');
      // render the same document with every profile, one after another: the second and later renders happen in a shrunk page
      for (const id of [...profiles, profiles[0]]) {
        await page.selectOption('#profile', id);
        await page.waitForTimeout(250);
        const tag = `${vp.width}px ${sample} ${id}`;
        // 1. wide and big text: the width that is reserved must be what the text takes (0.6 em per character, times the stretch that is drawn)
        // (a profile that does not draw the styles, e.g. the plain text printer, does not stretch the text and reserves the natural width)
        const spans = await page.evaluate(() => [...document.querySelectorAll('#content .wideFont, #content .bigFont')].map(s => ({
          t: s.textContent, w: s.style.width, k: new DOMMatrix(getComputedStyle(s).transform).a })));
        for (const s of spans) {
          checks++;
          const em = parseFloat(s.w), want = s.t.length * 0.6 * s.k;
          if (!(Math.abs(em - want) <= want * 0.015 + 0.05)) fail(`${tag}: wide text "${s.t.slice(0, 20)}" reserves ${em} em, needs ${want.toFixed(2)} em`);
        }
        // 2. the page does not scroll sideways
        checks++;
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (over > 1) fail(`${tag}: the page scrolls sideways by ${over}px`);
        // 4. the lines are where the native writers put them: the text at the top of its line, the gap below, a high line max(gap above, 2) lines below the baseline above
        if (sample === 'T21LH' || sample === 'T22STAY') {
          const sh = sheets(fs.readFileSync(path.join(SAMPLES, sample + '.602')), { profile: id })[0];
          const ys = [...new Set(sh.runs.filter(r => r.text.trim()).map(r => Math.round(r.y * 1000) / 1000))].sort((a, b) => a - b);
          const want = ys.slice(1).map((y, i) => (y - ys[i]) / sh.geometry.lh), { linePx, steps: got } = await baselineSteps(page);
          checks++;
          if (got.length !== want.length) fail(`${tag}: ${got.length} line steps in the page, ${want.length} in the native layout`);
          else got.forEach((st, i) => { checks++; if (Math.abs(st - want[i]) > 0.04 + 1 / linePx) fail(`${tag}: step ${i + 1} is ${st.toFixed(2)} lines in the page, ${want[i].toFixed(2)} in the native layout`); });
        }
        // 3. one advance for every glyph and style
        if (sample === 'T05STYLE') {
          for (const r of await probeAdvance(page)) {
            checks++;
            if (Math.abs(r.em - 0.6) > 0.003) fail(`${tag}: ${r.style} "${r.glyph}" is ${r.em.toFixed(4)} em wide (font ${r.family}), not 0.6`);
          }
        }
      }
    }
    await page.context().close();
  }
  await browser.close(); server.close();
  console.log(bad.length ? `${bad.length} problem(s) in ${checks} checks` : `viewer ok: ${checks} checks`);
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
