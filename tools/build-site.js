#!/usr/bin/env node
'use strict';
// Builds the static site for GitHub Pages into dist/site (nothing to compile; copies files):
//   /index.html         landing page (site/index.html) with a gallery made from samples/tests/print-viewer
//   /app/               the viewer (index.html, 602*.js, 602.css, fonts/) with samples/ (examples that the viewer offers)
// The printouts of the ORIGINAL T602 (samples/tests/print) are not published unless --with-t602-prints is given: they are
// drawn with Software602's printer fonts and the licence terms were not checked.
// Usage: node tools/build-site.js [outdir] [--with-t602-prints]
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const withOriginal = args.includes('--with-t602-prints');
const out = path.resolve(args.find(a => !a.startsWith('--')) || path.join(ROOT, 'dist', 'site'));

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const copyDir = (from, to, filter = () => true) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
        const f = path.join(from, e.name), t = path.join(to, e.name);
        if (e.isDirectory()) copyDir(f, t, filter); else if (filter(f)) copy(f, t);
    }
};

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// the viewer
const app = path.join(out, 'app');
for (const f of ['index.html', '602.css', '602reader.js', '602domWriter.js', '602profiles.js', '602images.js', '602merge.js', '602view.webmanifest', 'icon.svg']) copy(path.join(ROOT, f), path.join(app, f));
copyDir(path.join(ROOT, 'fonts'), path.join(app, 'fonts'));
fs.rmSync(path.join(app, 'fonts', 'native'), { recursive: true, force: true });      // the TrueType cuts are for the PDF/SVG writers of Node, not for the browser app
copy(path.join(ROOT, 'samples', 'demo.602'), path.join(app, 'samples', 'demo.602'));
copyDir(path.join(ROOT, 'samples', 'tests'), path.join(app, 'samples', 'tests'), f => {
    const rel = path.relative(path.join(ROOT, 'samples', 'tests'), f);
    if (rel.startsWith('print' + path.sep)) return withOriginal;          // printouts of the original T602
    if (rel.endsWith('.template.json') || rel === 'README.md') return false;
    return true;
});

// landing page with the gallery
const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples', 'tests', 'index.json'), 'utf8'));
const pick = [['T05STYLE', 1], ['T06PAGES', 1], ['T04CYR', 1], ['T10CP', 1], ['T15PICT', 1], ['T14BOX', 1]];
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const figures = pick.map(([name, page]) => {
    const t = index.find(x => x.name === name);
    const img = `app/samples/tests/print-viewer/${name}/page${page}.png`;
    if (!fs.existsSync(path.join(out, img))) throw new Error('missing ' + img + ' (run npm run render-samples)');
    const q = 'doc=samples/tests/' + name + '.602' + (t.flags === '/r' ? '&cyr=1' : '');
    return `<figure><a class="img" href="app/?${q}"><img loading="lazy" src="${img}" alt="${esc(t.title.en)}"></a>` +
        `<figcaption><b lang="en">${esc(t.title.en)}</b><b lang="cs">${esc(t.title.cs)}</b> <span style="opacity:.7">${name}.602</span></figcaption></figure>`;
}).join('\n      ');
const html = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8').replace('<!--GALLERY-->', figures);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
for (const f of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) copy(path.join(ROOT, f), path.join(out, f));

let files = 0, bytes = 0;
(function count(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) count(f); else { files++; bytes += fs.statSync(f).size; } } })(out);
console.log(`site written to ${out}: ${files} files, ${(bytes / 1024).toFixed(0)} kB` + (withOriginal ? ' (with the printouts of the original T602)' : ''));
