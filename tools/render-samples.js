#!/usr/bin/env node
// Prints every sample document (samples/tests) with THIS program (profile Clean, A4, "print" of Chromium -> PDF -> PNG) and stores the
// pages in samples/tests/print-viewer/<NAME>/pageN.png. These are regression references for the look of our own print, not a
// standard (the standard is samples/tests/print/, printed by the original T602).
//   node tools/render-samples.js            write the references
//   node tools/render-samples.js --check    compare a fresh rendering with the stored references (needs ImageMagick `compare`)
// Needs the `playwright` package with Chromium (npm i -g playwright) and `pdftoppm` (poppler-utils).
/* global document */   // used inside page.waitForFunction, which runs in the browser
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { execSync, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SAMPLES = path.join(ROOT, 'samples', 'tests');
const OUT = path.join(SAMPLES, 'print-viewer');
const check = process.argv.includes('--check');
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));

function loadPlaywright() {
  try { return require('playwright'); } catch (e) { /* try the global install */ }
  return require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };

(async () => {
  const { chromium } = loadPlaywright();
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const manifest = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'manifest.json'), 'utf8'));
  // the Chromium of Playwright, or an installed Google Chrome when that browser build is not downloaded
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/index.html`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'render-samples-'));
  let bad = 0;
  for (const [name, m] of Object.entries(manifest)) {
    if (only.length && !only.includes(name)) continue;
    const files = [path.join(SAMPLES, name + '.602')];
    if (m.merge && fs.existsSync(path.join(SAMPLES, name + '.DBF'))) files.push(path.join(SAMPLES, name + '.DBF'));
    if (m.picturesPerPage) for (const p of fs.readdirSync(SAMPLES).filter(f => /^PIC.*\.(TIF|PCX|BMP)$/i.test(f))) files.push(path.join(SAMPLES, p));
    await page.check(m.flags === '/r' ? '#cyrillic' : '#latin');
    await page.setInputFiles('#fileInput', files);
    await page.waitForFunction(n => document.querySelectorAll('.page').length === n, m.pages, { timeout: 10000 });
    await page.waitForTimeout(500); // pictures are decoded asynchronously
    await page.emulateMedia({ media: 'print' });
    const pdf = path.join(tmp, name + '.pdf');
    await page.pdf({ path: pdf, format: 'A4', printBackground: true, preferCSSPageSize: true });
    await page.emulateMedia({ media: 'screen' });
    const dir = check ? path.join(tmp, name) : path.join(OUT, name);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    spawnSync('pdftoppm', ['-r', '100', '-gray', '-png', pdf, path.join(dir, 'page')], { stdio: 'inherit' });
    // pdftoppm names pages page-1.png / page-01.png: normalise to pageN.png
    for (const f of fs.readdirSync(dir)) { const n = /^page-0*(\d+)\.png$/.exec(f); if (n) fs.renameSync(path.join(dir, f), path.join(dir, 'page' + n[1] + '.png')); }
    const pages = fs.readdirSync(dir).filter(f => /^page\d+\.png$/.test(f)).length;
    if (pages !== m.pages) { console.log(`${name}: ${pages} pages, T602 printed ${m.pages}  <<<`); bad++; continue; }
    if (check) {
      for (let i = 1; i <= pages; i++) {
        const ref = path.join(OUT, name, `page${i}.png`);
        if (!fs.existsSync(ref)) { console.log(`${name} page ${i}: no stored reference`); bad++; continue; }
        const r = spawnSync('compare', ['-metric', 'AE', '-fuzz', '12%', ref, path.join(dir, `page${i}.png`), 'null:'], { encoding: 'utf8' });
        const diff = parseInt((r.stderr || '').trim(), 10);
        if (!(diff <= 50)) { console.log(`${name} page ${i}: ${diff} pixels differ`); bad++; }
      }
    } else console.log(`${name}: ${pages} page(s)`);
  }
  await browser.close(); server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  if (check) console.log(bad ? `${bad} difference(s)` : 'all pages match the stored references');
  process.exit(bad && check ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
