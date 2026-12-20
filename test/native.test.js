// The writers that need no browser: TrueType reader, fonts, layout (the page description), PDF, SVG and PNG.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { JSDOM } = require('jsdom');

const { T602Ttf } = require('../602ttf.js');
const { T602Fonts } = require('../602fonts.js');
const { T602Raster } = require('../602raster.js');
const { T602Png } = require('../602png.js');
const { sheets, toPdfBytes, toSvgPages, toPngPages } = require('../602export.js');

const SAMPLES = path.join(__dirname, '..', 'samples', 'tests');
const doc = n => fs.readFileSync(path.join(SAMPLES, n + '.602'));
const opts = { pictureDirs: [SAMPLES] };
const fonts = T602Fonts.load();
const hasPdftotext = spawnSync('pdftotext', ['-v']).status !== null && !spawnSync('pdftotext', ['-v']).error;

test('ttf: reads the subset fonts (cmap, widths, simple and composite outlines)', () => {
  const f = T602Ttf.parse(fs.readFileSync(path.join(__dirname, '..', 'fonts', 'native', 'IBMPlexMono-Regular.ttf')));
  assert.strictEqual(f.unitsPerEm, 1000);
  const A = f.glyphIndex(0x41);
  assert.ok(A > 0);
  assert.strictEqual(f.advance(A), 600);
  assert.strictEqual(f.outline(A).length, 2, 'A = outer contour + counter');
  const c = f.glyphIndex(0x10d);                           // c with caron is a composite glyph (c + the accent)
  assert.ok(c > 0);
  assert.ok(f.outline(c).length >= 2);
  assert.strictEqual(f.glyphIndex(0x4e00), 0, 'unknown character -> .notdef');
  const cmds = T602Ttf.pathOf(f.outline(A));
  assert.strictEqual(cmds[0][0], 'M');
  assert.strictEqual(cmds.filter(x => x[0] === 'Z').length, 2);
});

test('fonts: every character of every Text602 code page can be drawn; Plex first, DejaVu for what it lacks', () => {
  const chars = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fonts', 'native', 'chars.json'), 'utf8')).chars;
  assert.ok(chars.length > 250);
  for (const ch of chars) for (const style of [{}, { bold: true }, { italic: true }, { bold: true, italic: true }]) {
    assert.ok(fonts.resolve(ch.codePointAt(0), style), 'no glyph for ' + ch + ' ' + JSON.stringify(style));
  }
  assert.strictEqual(fonts.resolve(0x41, { bold: true }).key, 'plex-bold');
  assert.strictEqual(fonts.resolve(0x3c6).key, 'dejavu-regular');       // phi of the DOS table
  assert.strictEqual(fonts.resolve(0x4e00).key, 'plex-regular', 'an unknown character is drawn as a question mark');
});

test('layout: positions on the sheet follow the grid of the printout (T05STYLE)', () => {
  const s = sheets(doc('T05STYLE'), opts)[0], g = s.geometry;
  assert.strictEqual(s.widthMm, 210); assert.strictEqual(s.heightMm, 297);
  assert.ok(Math.abs(g.lh - 25.4 / 6) < 1e-9 && Math.abs(g.cell - 2.54) < 1e-9);
  const run = t => s.runs.find(r => r.text === t || r.text.startsWith(t + ' ') || r.text === t.trimEnd());
  const first = run('Normalni');
  assert.ok(Math.abs(first.x - 5 * g.cell) < 1e-6, 'left margin of 5 columns');
  const A = 1.3 * g.fs, base = 8 + 3 * g.lh + (g.lh - A) / 2 + 1.025 * g.fs;       // 3 rows of header, top 8 mm
  assert.ok(Math.abs(first.y - base) < 1e-6, first.y + ' vs ' + base);
  // doubled lines: the baseline of the doubled glyphs is one line below the baseline of a normal line of the same row (measured in T602 printouts)
  const high = s.runs.find(r => r.text === 'Vysoky radek'), after = s.runs.find(r => r.text === 'Normalni radek za vysokym'), big = s.runs.find(r => r.text === 'Velky radek');
  assert.strictEqual(high.sy, 2); assert.strictEqual(high.sx, 1);
  assert.strictEqual(big.sy, 2); assert.strictEqual(big.sx, 2);
  assert.ok(Math.abs((after.y - high.y) - g.lh) < 1e-6);
  const wide = s.runs.find(r => r.text.startsWith('Siroke'));
  assert.strictEqual(wide.sx, 2); assert.ok(Math.abs(wide.adv - 2 * g.cell) < 1e-9);
  // indexes keep the grid: raised by 0.40 and lowered by 0.20 of the font, in a smaller size, the characters stay one cell apart
  const norm = s.runs.find(r => r.text === 'Horni'), idx = s.runs.filter(r => r.text === 'index');
  assert.strictEqual(idx.length, 2);
  assert.ok(Math.abs(norm.y - idx[0].y - 0.40 * g.fs) < 1e-6);
  assert.ok(Math.abs(idx[1].y - norm.y - 0.20 * g.fs) < 1e-6);
  assert.ok(Math.abs(idx[0].size - 0.6 * g.fs) < 1e-9 && Math.abs(idx[0].adv - g.cell) < 1e-9);
  // underline of the "Podtrzene" line: one rule over the whole line
  assert.ok(s.rules.length >= 2);
  const podt = s.runs.find(r => r.text.startsWith('Podtrzene'));
  assert.ok(s.rules.some(r => Math.abs(r.x1 - podt.x) < 1e-6 && r.y > podt.y));
});

// The gap behind a line is the line height in effect while the line was written (T602 printout of T09LH: every line of a 1.5 or 2 block is that
// far from the next one, the single spaced lines before and after are not).
function gapsOf(buf, firstWords) {
  const s = sheets(buf, opts)[0], g = s.geometry;
  const ys = firstWords.map(t => s.runs.find(r => r.text.startsWith(t)).y);
  return ys.slice(1).map((y, i) => +((y - ys[i]) / g.lh).toFixed(3));
}

test('layout: every line of an @LH 1.5 or 2 block is that high, the lines around it are single (T09LH, like the printout of T602)', () => {
  const t = '@PL 40\r\n@MT 3\r\n@MB 3\r\n';
  const body = (lh, n) => Array.from({ length: n }, (_, i) => 'L' + lh + 'n' + (i + 1)).join('\r\n') + '\r\n';
  const buf = Buffer.from(t + body(6, 2) + '@LH 4\r\n' + body(4, 3) + '@LH 3\r\n' + body(3, 3) + '@LH 6\r\n' + body(5, 2));
  // The text stands at the top of its line and the gap is below it (measured in T602, T21LH): the step to the next line is the @LH of the line above,
  // also where the @LH changes: 1, 1, 1.5, 1.5, 1.5, 2, 2, 2, 1.
  assert.deepStrictEqual(gapsOf(buf, ['L6n1', 'L6n2', 'L4n1', 'L4n2', 'L4n3', 'L3n1', 'L3n2', 'L3n3', 'L5n1', 'L5n2']),
    [1, 1, 1.5, 1.5, 1.5, 2, 2, 2, 1]);
});

// T21LH was printed by the original T602 (print/T21LH, 150 x 180 dpi: a line = 30 px). The bottoms of the glyphs of its 14 lines (words without descenders), measured in the printout, are
// 105 + [0, 58, 120, 180, 238, 285, 330, 360, 390, 420, 450, 509, 540, 570] px: the step from a line to the next one is 1.93 2.07 2.00 1.93 1.57 1.50 1.00 1.00
// 1.00 1.00 1.97 1.03 1.00 lines, in the model 2 2 2 2 1.5 1.5 1 1 1 1 2 1 1 (the printout is a raster of 9 dots per 30 px, so +-0.07 line).
test('layout: spacing and high lines of T21LH are where T602 printed them (gap of the line above, a high line is max(gap above, 2) lines below)', () => {
  const s = sheets(doc('T21LH'), opts)[0], g = s.geometry;
  const ys = ['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE', 'FFFF', 'GGGG', 'HHHH', 'IIII', 'JJJJ', 'KKKK', 'LLLL', 'MMMM', 'NNNN'].map(t => s.runs.find(r => r.text === t).y);
  const steps = ys.slice(1).map((y, i) => (y - ys[i]) / g.lh);
  const measured = [1.93, 2.07, 2.00, 1.93, 1.57, 1.50, 1.00, 1.00, 1.00, 1.00, 1.97, 1.03, 1.00];
  steps.forEach((st, i) => assert.ok(Math.abs(st - measured[i]) < 0.1, `step ${i + 1}: ${st.toFixed(2)} lines, T602 ${measured[i]}`));
  assert.deepStrictEqual(steps.map(x => +x.toFixed(2)), [2, 2, 2, 2, 1.5, 1.5, 1, 1, 1, 1, 2, 1, 1]);
});

test('layout: the first line of a page is at the same place with every @LH', () => {
  const first = lh => sheets(Buffer.from('@PL 20\r\n@MT 3\r\n@MB 3\r\n@LH ' + lh + '\r\nAAAA\r\nBBBB\r\n'), opts)[0].runs.find(r => r.text === 'AAAA').y;
  assert.ok(Math.abs(first(6) - first(4)) < 1e-9 && Math.abs(first(6) - first(3)) < 1e-9);
});

test('layout: an @LH in the header of the document (every Text602 1.00 file has @LH 4) applies to all lines and to all pages', () => {
  const buf = Buffer.from('@PL 12\r\n@MT 2\r\n@MB 2\r\n@LH  4\r\n' + Array.from({ length: 12 }, (_, i) => 'R' + (i + 1)).join('\r\n') + '\r\n');
  const all = sheets(buf, opts);
  assert.ok(all.length >= 2, 'one page holds fewer lines with 1.5 spacing');
  for (const s of all) {
    const rs = s.runs.filter(r => /^R\d+$/.test(r.text)), g = s.geometry;
    for (let i = 1; i < rs.length; i++) assert.ok(Math.abs((rs[i].y - rs[i - 1].y) / g.lh - 1.5) < 1e-6, 'page of ' + rs.length + ' lines, line ' + i);
  }
});

test('layout: elite and condensed shrink the characters and the pitch, user fonts of the profile are drawn (T13FONTS)', () => {
  const s = sheets(doc('T13FONTS'), { ...opts, profile: 'canon-lbp' })[0], g = s.geometry;
  const elite = s.runs.find(r => r.text.startsWith('Elite')), cond = s.runs.find(r => r.text.startsWith('Zhusteny'));
  assert.ok(Math.abs(elite.adv - g.cell * 10 / 12) < 1e-9);
  assert.ok(Math.abs(cond.adv - g.cell * 10 / 17.14) < 1e-9);
  assert.ok(Math.abs(elite.size - g.fs * 10 / 12) < 1e-9);
  assert.ok(s.runs.some(r => r.shadowOf), 'user font 1 of the Canon profile has a shadow');
  assert.ok(s.runs.some(r => r.stroke), 'user font 3 is an outline');
  assert.ok(s.rects.length >= 2, 'user fonts 4 and 5 have a background');
  assert.ok(s.runs.some(r => r.sy === 2 && r.sx === 2), 'user font 2 is drawn twice as large');
});

test('pdf: well-formed (xref offsets, page tree, embedded fonts) and the page count of the document', () => {
  for (const [name, pages] of [['T05STYLE', 1], ['T06PAGES', 3], ['T15PICT', 2]]) {
    const pdf = Buffer.from(toPdfBytes(doc(name), opts)), txt = pdf.toString('latin1');
    assert.ok(txt.startsWith('%PDF-1.4\n') && txt.endsWith('%%EOF\n'));
    const start = +/startxref\n(\d+)\n%%EOF/.exec(txt)[1];
    assert.strictEqual(txt.slice(start, start + 4), 'xref');
    const n = +/xref\n0 (\d+)\n/.exec(txt.slice(start))[1];
    const entries = txt.slice(start).split('\n').slice(2, 2 + n);
    entries.forEach((e, i) => { if (i === 0) return; assert.match(e, /^\d{10} 00000 n $/); const off = +e.slice(0, 10); assert.ok(txt.startsWith(`${i} 0 obj\n`, off), `object ${i} at ${off}`); });
    assert.strictEqual(+/\/Count (\d+)/.exec(txt)[1], pages);
    assert.strictEqual((txt.match(/\/Type \/Page /g) || []).length, pages);
    assert.ok((txt.match(/\/FontFile2 /g) || []).length >= 1, 'fonts are embedded');
    assert.match(txt, /\/MediaBox \[0 0 595\.276 841\.89\]/);
  }
});

test('pdf: the text can be extracted (needs pdftotext, skipped without it)', { skip: !hasPdftotext && 'no pdftotext' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nat-')), f = path.join(dir, 'a.pdf');
  fs.writeFileSync(f, toPdfBytes(doc('T05STYLE'), opts));
  const r = spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
  assert.match(r.stdout, /Normalni text Příliš žluťoučký kůň úpěl ďábelské ódy\./);
  assert.match(r.stdout, /Tucne: Příliš žluťoučký kůň úpěl ďábelské ódy\./);
  fs.writeFileSync(f, toPdfBytes(doc('T04CYR'), { ...opts, cyrillic: true }));
  const k = spawnSync('pdftotext', [f, '-'], { encoding: 'utf8' }).stdout;
  assert.match(k, /[а-я]{3}/, 'Cyrillic text comes back as text');
});

// all content of a PDF with the Flate streams inflated (for looking at the drawing operators)
function inflated(bytes) {
  const buf = Buffer.from(bytes), out = [];
  let o = 0;
  while ((o = buf.indexOf('stream\n', o)) >= 0) {
    const end = buf.indexOf('\nendstream', o), head = buf.toString('latin1', Math.max(0, o - 200), o);
    if (/FlateDecode/.test(head.slice(head.lastIndexOf('<<')))) { try { out.push(zlib.inflateSync(buf.subarray(o + 7, end)).toString('latin1')); } catch (e) { /* binary data */ } }
    o = end + 10;
  }
  return out.join('\n');
}

test('pdf: pictures are embedded as images, a missing one is drawn as a dashed frame', () => {
  const pdf = toPdfBytes(doc('T15PICT'), opts), txt = Buffer.from(pdf).toString('latin1');
  assert.ok((txt.match(/\/Subtype \/Image/g) || []).length >= 3);
  assert.ok((inflated(pdf).match(/ Do Q/g) || []).length >= 4);
  const none = toPdfBytes(doc('T15PICT'), { pictureDirs: [] });
  assert.strictEqual((Buffer.from(none).toString('latin1').match(/\/Subtype \/Image/g) || []).length, 0);
  assert.match(inflated(none), /\[2 2\] 0 d/);
});

test('pdf: text is shown with the embedded fonts and the profile effects become drawing operators', () => {
  const plain = inflated(toPdfBytes(doc('T05STYLE'), opts));
  assert.match(plain, /BT \/F1 12 Tf /);
  assert.match(plain, / Tj ET/);
  const fx = inflated(toPdfBytes(doc('T13FONTS'), { ...opts, profile: 'canon-lbp' }));
  assert.match(fx, / 1 Tr /, 'outline text with no fill (user font 3)');
  assert.match(fx, / re f/, 'filled backgrounds (user fonts 4, 5)');
});

test('svg: well-formed, one text group per run, outlines instead of fonts', () => {
  const svgs = toSvgPages(doc('T06PAGES'), opts);
  assert.strictEqual(svgs.length, 3);
  const dom = new JSDOM(svgs[0], { contentType: 'image/svg+xml' });
  const svg = dom.window.document.documentElement;
  assert.strictEqual(svg.getAttribute('viewBox'), '0 0 210 297');
  assert.strictEqual(svg.getAttribute('width'), '210mm');
  const s = sheets(doc('T06PAGES'), opts)[0];
  assert.strictEqual(svg.querySelectorAll('g[aria-label]').length, s.runs.length);
  assert.ok(svg.querySelectorAll('defs path').length > 10);
  assert.ok([...svg.querySelectorAll('g[aria-label]')].some(g => /Hlavicka - strana 5/.test(g.getAttribute('aria-label'))));
  assert.ok(!/font-family/.test(svgs[0]), 'no font needed');
});

test('svg: pictures are images turned and clipped to their box (T15PICT)', () => {
  const svgs = toSvgPages(doc('T15PICT'), opts), joined = svgs.join('\n');
  assert.ok((joined.match(/<image /g) || []).length >= 4);
  assert.match(joined, /rotate\(90 /);
  assert.match(joined, /filter:invert\(1\)/);
  assert.match(joined, /<clipPath /);
});

function decodeInk(png) { const im = T602Png.decode(png); return im; }
const inkBox = (im, x0 = 0, y0 = 0, x1 = im.width, y1 = im.height, thr = 160) => {
  let minx = 1e9, miny = 1e9, maxx = -1, maxy = -1, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (im.rgba[(y * im.width + x) * 4] < thr) { n++; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  return { n, minx, maxx, miny, maxy };
};

test('png: A4 at the asked resolution, white paper, text where the layout puts it', () => {
  const pngs = toPngPages(doc('T05STYLE'), { ...opts, dpi: 100 });
  assert.strictEqual(pngs.length, 1);
  const im = decodeInk(pngs[0]);
  assert.strictEqual(im.width, 827); assert.strictEqual(im.height, 1169);
  assert.deepStrictEqual([...im.rgba.subarray(0, 4)], [255, 255, 255, 255]);
  const s = sheets(doc('T05STYLE'), opts)[0], px = 100 / 25.4;
  const b = inkBox(im);
  const left = Math.min(...s.runs.map(r => r.x)) * px, top = Math.min(...s.runs.map(r => r.y - 0.8 * r.size * r.sy)) * px;
  assert.ok(b.n > 3000);
  assert.ok(Math.abs(b.minx - left) < 4, `left ink ${b.minx} vs ${left}`);
  assert.ok(Math.abs(b.miny - top) < 6, `top ink ${b.miny} vs ${top}`);
  // the first line sits on its baseline: ink above it, none far below
  const base = Math.round(s.runs.find(r => r.text.startsWith('Normalni')).y * px);
  assert.ok(inkBox(im, 0, base - 12, 827, base + 1).n > 100);
  assert.strictEqual(inkBox(im, 0, 0, Math.floor(left) - 2, 1169).n, 0, 'the left margin of 5 columns stays empty');
  assert.strictEqual(inkBox(im, 0, 0, 827, Math.floor(top) - 3).n, 0, 'the header rows above the first line stay empty');
});

test('png: the picture lands in its box, a picture turned by 90 degrees fits the box (T15PICT)', () => {
  const im = decodeInk(toPngPages(doc('T15PICT'), { ...opts, dpi: 100 })[0]);
  const s = sheets(doc('T15PICT'), opts)[0], px = 100 / 25.4;
  for (const pic of s.images) {
    const x0 = Math.floor(pic.x * px), y0 = Math.floor(pic.y * px), x1 = Math.ceil((pic.x + pic.w) * px), y1 = Math.ceil((pic.y + pic.h) * px);
    const b = inkBox(im, x0 - 2, y0 - 2, x1 + 2, y1 + 2);
    assert.ok(b.n > 50, 'ink in the box of ' + pic.label);
    assert.ok(b.minx >= x0 - 2 && b.maxx <= x1 + 2 && b.miny >= y0 - 2 && b.maxy <= y1 + 2);
  }
  assert.ok(s.images.some(p => p.rotation === 90));
});

test('png: a picture is stretched over the whole box, as Text602 does (no aspect ratio kept), also when turned', () => {
  // 2x1 picture: left half black, right half white; box 60 x 10 mm (much wider than the picture)
  const pic = { width: 2, height: 1, rgba: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) };
  const sheet = { widthMm: 80, heightMm: 30, background: '#ffffff', rects: [], rules: [], runs: [], images: [{ x: 10, y: 10, w: 60, h: 10, rotation: 0, picture: pic }] };
  const k = 100 / 25.4, dark = (im, xmm, ymm) => im.rgba[(Math.round(ymm * k) * im.width + Math.round(xmm * k)) * 4] < 128;
  let im = T602Raster.render(sheet, { dpi: 100 });
  assert.ok(dark(im, 12, 15) && dark(im, 38, 15), 'black over the left half, up to its very edge');
  assert.ok(!dark(im, 42, 15) && !dark(im, 68, 15), 'white over the right half, up to its very edge');
  assert.ok(dark(im, 12, 11) && dark(im, 12, 19), 'and over the whole height');
  sheet.images[0].rotation = 90;                          // stretched to the swapped box, then turned: left half goes to the top
  im = T602Raster.render(sheet, { dpi: 100 });
  assert.ok(dark(im, 40, 11) !== dark(im, 40, 19), 'the halves lie one above the other');
  assert.ok(dark(im, 12, 15) === dark(im, 68, 15), 'the same along the box');
});

test('png: the profile effects are drawn (inverse and outline of the Canon profile)', () => {
  const s = sheets(doc('T13FONTS'), { ...opts, profile: 'canon-lbp' })[0];
  const im = T602Raster.render(s, { dpi: 100 }), px = 100 / 25.4;
  const dark = s.rects.find(r => r.color === '#000000');
  assert.ok(dark, 'black background of user font 5');
  const cx = Math.round((dark.x + dark.w / 2) * px), cy = Math.round((dark.y + dark.h / 2) * px);
  let n = 0; for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) n += im.rgba[(y * im.width + x) * 4] < 120 ? 1 : 0;
  assert.ok(n > 5, 'dark box');
  assert.ok(s.runs.filter(r => r.stroke).length >= 1);
});

test('png: reader and writer round trip, JPEG sizes are read from the header', () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 1, 2, 3, 0]);
  const back = T602Png.decode(T602Png.encode({ width: 2, height: 2, rgba }));
  assert.deepStrictEqual([...back.rgba], [...rgba]);
  assert.strictEqual(T602Png.fromDataUri('data:text/plain,hello'), null);
  const jpeg = Buffer.from('ffd8ffc00011080010002003011100021101031101ffd9', 'hex');
  const j = T602Png.fromDataUri('data:image/jpeg;base64,' + jpeg.toString('base64'));
  assert.strictEqual(j.width, 32); assert.strictEqual(j.height, 16); assert.strictEqual(j.components, 3);
});

test('all samples draw in every profile without a failure and with sensible numbers', () => {
  for (const f of fs.readdirSync(SAMPLES).filter(n => /\.602$/i.test(n))) {
    const data = fs.readFileSync(path.join(SAMPLES, f));
    for (const profile of ['clean', 'canon-lbp', 'ascii-plain']) {
      const list = sheets(data, { ...opts, profile, cyrillic: /CYR/i.test(f) });
      assert.ok(list.length >= 1, f);
      for (const s of list) for (const r of s.runs) {
        assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y) && r.size > 0 && r.adv > 0, f + ' ' + JSON.stringify(r.text));
        assert.ok(r.y > 0 && r.y < 297 + 30, f + ' baseline ' + r.y);
      }
    }
  }
});

test('render: leaves no global state behind and no container of a document that could not be read', () => {
  const { render } = require('../602export.js');
  const before = { doc: global.document, warn: console.warn, debug: console.debug, ls: global.LineHeight, fs: global.FontStyle, gcs: global.getComputedStyle };
  const r = render(Buffer.from('@CT 0\r\nahoj\r\n.NOSUCH 1\r\n@ZZ 3\r\n'));
  const body = r.document.body;
  assert.ok(body.contains(r.container));
  r.dispose();
  assert.ok(!body.contains(r.container), 'dispose removes the container');
  const n = body.children.length;
  assert.throws(() => render(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0, 0, 0])), /not a Text602/);
  assert.strictEqual(body.children.length, n, 'the container of the failed render is gone');
  assert.strictEqual(global.document, before.doc); assert.strictEqual(console.warn, before.warn); assert.strictEqual(console.debug, before.debug);
  assert.strictEqual(global.LineHeight, before.ls); assert.strictEqual(global.FontStyle, before.fs); assert.strictEqual(global.getComputedStyle, before.gcs);
});

test('security: markup in names, headers and the document text never becomes an element of the HTML, SVG or PDF output', () => {
  const { JSDOM } = require('jsdom');
  const { toHtml, toSvgPages, toPdfBytes } = require('../602export.js');
  const evil = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const doc = Buffer.from(`@CT 0\r\n@HE ${evil} #\r\n@FO </title><svg onload=alert(3)>\r\n.PI ${evil}.TIF,5,20,0\r\n.PI a&b<c>.BMP,3,10,0\r\ntext ${evil}\r\n`);
  const html = new JSDOM(toHtml(doc, { title: evil, pictureDirs: [] })).window.document;
  assert.strictEqual(html.querySelectorAll('img, script, svg, iframe, object, embed, link[rel=import]').length, 0, 'no element made of the data');
  assert.ok(![...html.querySelectorAll('*')].some(e => [...e.attributes].some(a => /^on/i.test(a.name))), 'no event handler attribute');
  assert.strictEqual(html.title, evil, 'the title is text');
  const svg = new JSDOM(toSvgPages(doc, { title: evil, pictureDirs: [] })[0], { contentType: 'image/svg+xml' }).window.document;
  assert.strictEqual(svg.querySelectorAll('script, foreignObject, img, iframe').length, 0);
  assert.ok(![...svg.querySelectorAll('*')].some(e => [...e.attributes].some(a => /^on/i.test(a.name))));
  const pdf = Buffer.from(toPdfBytes(doc, { title: 'a)(\\ ' + evil, pictureDirs: [] })).toString('latin1');
  assert.ok(/\/Title \(a\\\)\\\(\\\\ /.test(pdf), 'parentheses and backslash of the title are escaped');
});
