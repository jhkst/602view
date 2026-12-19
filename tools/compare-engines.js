#!/usr/bin/env node
// Development tool: compares the PDF of the native writer (602pdf.js) with the PDF Chrome makes of the same HTML, word by word (positions from
// `pdftotext -bbox`). Needs Google Chrome or Chromium and poppler-utils. Not part of `npm test`.
//   node tools/compare-engines.js [--profiles clean,a4-paper,...] [--tol 1.0] [files...]       (default: samples/*.602 and samples/tests/*.602)
// Per document and profile it prints the number of pages and words, the text differences and the biggest distance (in points, 1 pt = 0.35 mm).
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const { toPdfBytes, toPdf } = require('../602export.js');
const { T602Profiles } = require('../602profiles.js');

const args = process.argv.slice(2);
let profiles = ['clean'], tol = 1.0;
const files = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--profiles') profiles = args[++i].split(',');
    else if (args[i] === '--tol') tol = parseFloat(args[++i]);
    else files.push(args[i]);
}
if (profiles[0] === 'all') profiles = T602Profiles.list().map(p => p.id);
const root = path.join(__dirname, '..');
if (!files.length) for (const d of ['samples', 'samples/tests']) for (const f of fs.readdirSync(path.join(root, d)).sort()) if (/\.602$/i.test(f)) files.push(path.join(root, d, f));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '602cmp-'));
function words(pdf) {
    const r = spawnSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.error) throw new Error('pdftotext (poppler-utils) is needed');
    const out = []; let page = 0;
    for (const line of r.stdout.split('\n')) {
        if (/<page /.test(line)) page++;
        const m = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*)<\/word>/.exec(line);
        if (m) out.push({ page, x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: m[5] });
    }
    // pdftotext cuts words at gaps; the two PDFs are cut differently where a wide or scaled run touches the next one, so neighbours that touch are joined
    out.sort((a, b) => a.page - b.page || a.y1 - b.y1);
    const lines = [];                                                         // cluster into lines (the baselines of fonts differ by a few tenths of a point)
    for (const w of out) {
        const l = lines[lines.length - 1];
        if (l && l.page === w.page && w.y1 - l.y1 < 1.0) l.words.push(w); else lines.push({ page: w.page, y1: w.y1, words: [w] });
    }
    const merged = [];
    for (const l of lines) {
        l.words.sort((a, b) => a.x0 - b.x0);
        for (const w of l.words) {
            const p = merged[merged.length - 1];
            if (p && p.page === w.page && Math.abs(p.y1 - w.y1) < 1.0 && w.x0 - p.x1 < 1.5 && w.x0 - p.x1 > -1.5) { p.t += w.t; p.x1 = w.x1; } else merged.push({ ...w });
        }
    }
    // a comma after a wide word is a word of its own in one PDF and part of the word in the other: compare the words without trailing punctuation
    return merged.map(w => ({ ...w, t: w.t.replace(/[.,;:]+$/, '') })).filter(w => w.t);
}
let bad = 0, total = 0;
const rows = [];
for (const file of files) {
    const data = fs.readFileSync(file);
    for (const profile of profiles) {
        total++;
        // the native writers embed IBM Plex Mono for every profile; Chrome would take the family of the profile (Courier ...) with other metrics,
        // so the comparison forces the family of the default profile on the profile that is compared
        const base = T602Profiles.get(profile), plex = T602Profiles.get(T602Profiles.DEFAULT).font.family;
        const prof = { ...base, font: { ...base.font, family: plex } };
        const opts = { profile: prof, pictureDirs: [path.dirname(file)], title: path.basename(file), cyrillic: /CYR/i.test(file) };
        const a = path.join(tmp, 'native.pdf'), b = path.join(tmp, 'chrome.pdf');
        try {
            fs.writeFileSync(a, toPdfBytes(data, opts));
            toPdf(data, b, { ...opts, engine: 'chrome' });
        } catch (e) { rows.push(`${path.basename(file).padEnd(16)} ${profile.padEnd(14)} ERROR ${e.message}`); bad++; continue; }
        const wa = words(a), wb = words(b);
        // pair every native word with the nearest word of the same text on the same page (the reading order of pdftotext differs for raised lines)
        let maxd = 0, textDiff = 0, worst = null;
        const pool = new Map();
        for (const w of wb) { const k = w.page + '|' + w.t; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(w); }
        for (const w of wa) {
            const list = pool.get(w.page + '|' + w.t) || [];
            let best = -1, bd = Infinity;
            list.forEach((c, i) => { const d = Math.abs(w.x0 - c.x0) + Math.abs(w.y1 - c.y1); if (d < bd) { bd = d; best = i; } });
            if (best < 0) { textDiff++; if (process.env.VERBOSE) console.log('   only native:', JSON.stringify(w.t), w.page, w.x0.toFixed(1), w.y1.toFixed(1)); if (!worst) worst = w.t; continue; }
            const c = list.splice(best, 1)[0], d = Math.max(Math.abs(w.x0 - c.x0), Math.abs(w.y1 - c.y1));
            if (d > maxd) { maxd = d; worst = w.t; }
        }
        for (const list of pool.values()) { textDiff += list.length; if (process.env.VERBOSE) for (const c of list) console.log('   only Chrome:', JSON.stringify(c.t), c.page, c.x0.toFixed(1), c.y1.toFixed(1)); }            // words only Chrome has
        const pa = Math.max(0, ...wa.map(w => w.page)), pb = Math.max(0, ...wb.map(w => w.page));
        const ok = pa === pb && wa.length === wb.length && !textDiff && maxd <= tol;
        if (!ok) bad++;
        rows.push(`${path.basename(file).padEnd(16)} ${profile.padEnd(14)} pages ${pa}/${pb} words ${wa.length}/${wb.length} textdiff ${textDiff} max ${maxd.toFixed(2)}pt${worst ? ' (' + worst.slice(0, 12) + ')' : ''} ${ok ? 'ok' : 'DIFFERENT'}`);
        console.log(rows[rows.length - 1]);
    }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${total - bad} of ${total} document/profile pairs agree (tolerance ${tol} pt)`);
process.exitCode = bad ? 1 : 0;
