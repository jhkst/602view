// A short deterministic fuzz run (the same inputs every time): random byte changes, cut-off files and inserted commands must never hang or
// throw anything but an ordinary Error, and what comes out must be well formed. The first run of a longer fuzz (hundreds of thousands of
// mutations, see tools/fuzz.js) found a GIF that made the LZW decoder loop for ever and a damaged TIFF that took seconds.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { T602Images } = require('../602images.js');
const { toText, toPdfBytes } = require('../602export.js');

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('fuzz: damaged pictures end quickly, with a picture or an ordinary Error', () => {
  const dir = path.join(__dirname, 'fixtures', 'pictures');
  const rnd = rng(20260101), ri = n => Math.floor(rnd() * n);
  let ok = 0, refused = 0, worst = 0;
  for (const name of fs.readdirSync(dir).filter(f => /\.(bmp|pcx|dcx|gif|tga|tif)$/.test(f))) {
    const orig = fs.readFileSync(path.join(dir, name));
    for (let n = 0; n < 40; n++) {
      const b = Buffer.from(orig), mode = ri(4);
      if (mode === 0) for (let i = 0, k = 1 + ri(4); i < k; i++) b[ri(b.length)] = ri(256);
      else if (mode === 1) for (let i = 0, k = 1 + ri(12); i < k; i++) b[ri(Math.min(b.length, 128))] = ri(256);
      else if (mode === 3) { const p = ri(b.length); b.fill(0xFF, p, Math.min(b.length, p + 1 + ri(8))); }
      const data = new Uint8Array(mode === 2 ? b.subarray(0, ri(b.length)) : b).buffer;
      const t = Date.now();
      try {
        const im = T602Images.decode(name, data);
        assert.ok(im.width > 0 && im.height > 0 && im.rgba.length === im.width * im.height * 4, name + ': a consistent picture');
        ok++;
      } catch (e) {
        assert.strictEqual(e.constructor, Error, name + ': ' + e.constructor.name + ' ' + e.message);
        refused++;
      }
      worst = Math.max(worst, Date.now() - t);
    }
  }
  assert.ok(ok > 100 && refused > 100, `both outcomes happen (${ok} pictures, ${refused} refused)`);
  assert.ok(worst < 1500, 'the slowest decode took ' + worst + ' ms');
});

test('fuzz: damaged documents are read and written without an exception, to text and to a well formed PDF', () => {
  const dir = path.join(__dirname, '..', 'samples', 'tests');
  const rnd = rng(77), ri = n => Math.floor(rnd() * n);
  const cmds = ['@PL', '@MT', '@MB', '@LM', '@RM', '@PO', '@LH', '@HE', '@FO', '@PN', '@CP', '@CT', '@OP', '@PG', '@TB', '@NT', '@RP', '@DF', '.PI', '.PA'];
  const nums = ['0', '1', '-1', '99999', '4294967296', 'NaN', '', '65535', 'x'];
  const docs = fs.readdirSync(dir).filter(f => /^T(0[1-9]|1[0-7])/.test(f) && f.endsWith('.602')).slice(0, 12);
  assert.ok(docs.length >= 8);
  let runs = 0;
  const warn = process.emitWarning; process.emitWarning = () => {};            // a form without its data file warns; not the point here
  try {
    for (const name of docs) {
      const orig = fs.readFileSync(path.join(dir, name));
      for (let n = 0; n < 6; n++) {
        let b = Buffer.from(orig); const mode = ri(5);
        if (mode === 0) for (let i = 0, k = 1 + ri(8); i < k; i++) b[ri(b.length)] = ri(256);
        else if (mode === 1) { const p = ri(b.length); b = Buffer.concat([b.subarray(0, p), Buffer.from([ri(32)]), b.subarray(p)]); }
        else if (mode === 2) b = b.subarray(0, 1 + ri(b.length));
        else if (mode === 3) { const line = cmds[ri(cmds.length)] + ' ' + nums[ri(nums.length)] + ',' + nums[ri(nums.length)] + ',' + nums[ri(nums.length)] + '\r\n'; const p = ri(b.length); b = Buffer.concat([b.subarray(0, p), Buffer.from(line), b.subarray(p)]); }
        else { const p = ri(b.length), len = ri(200); b = Buffer.concat([b.subarray(0, p), b.subarray(p, p + len), b.subarray(p, p + len), b.subarray(p)]); }
        const o = { cyrillic: n % 3 === 0, pictureDirs: [dir] };
        const text = toText(b, o);
        assert.ok(!/undefined|\[object/.test(text), name + ': no undefined in the text');
        if (n % 3 === 0) {
          const pdf = Buffer.from(toPdfBytes(b, o)).toString('latin1');
          assert.ok(/^%PDF-1\.4/.test(pdf) && /%%EOF\s*$/.test(pdf), name + ': a well formed PDF');
          assert.ok(!/\bNaN\b|Infinity/.test(pdf.replace(/\/Length[^\n]*/g, '').replace(/stream[\s\S]*?endstream/g, '')), name + ': no NaN in the PDF');
        }
        runs++;
      }
    }
  } finally { process.emitWarning = warn; }
  assert.ok(runs >= 48);
});
