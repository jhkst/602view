#!/usr/bin/env node
// Maintainer tool: a long fuzz run over the picture decoders and over the reader and writers.
//   node tools/fuzz.js [--pictures N] [--documents N] [--seed S] [--corpus DIR]
// N = mutations per input (default 300 pictures, 40 documents). --corpus DIR adds the .602 files found there (a private collection; nothing of
// them is printed, only counts and the kinds of errors). A case that hangs, throws something else than an ordinary Error or is slow is saved
// to the current directory as fuzz-fail-N.bin so it can be turned into a regression test. The short deterministic version is test/fuzz.test.js.
'use strict';
const fs = require('fs'), path = require('path');
const { T602Images } = require('../602images.js');
const E = require('../602export.js');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
let seed = +arg('seed', 1) >>> 0;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, ri = n => Math.floor(rnd() * n);
let fails = 0;
const save = (buf, why) => { const f = `fuzz-fail-${++fails}.bin`; fs.writeFileSync(f, buf); console.log('  saved', f, '-', why); };

function pictures(N) {
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'pictures');
  const stats = { pictures: 0, refused: 0 }; let slow = 0;
  for (const name of fs.readdirSync(dir).filter(f => /\.(bmp|pcx|dcx|gif|tga|tif)$/.test(f))) {
    const orig = fs.readFileSync(path.join(dir, name));
    for (let n = 0; n < N; n++) {
      const b = Buffer.from(orig), mode = ri(4);
      if (mode === 0) for (let i = 0, k = 1 + ri(4); i < k; i++) b[ri(b.length)] = ri(256);
      else if (mode === 1) for (let i = 0, k = 1 + ri(16); i < k; i++) b[ri(Math.min(b.length, 128))] = ri(256);
      else if (mode === 3) { const p = ri(b.length); b.fill(0xFF, p, Math.min(b.length, p + 1 + ri(8))); }
      const data = mode === 2 ? b.subarray(0, ri(b.length)) : b;
      fs.writeFileSync('fuzz-current.bin', data);                  // if the run hangs, this is the input
      const t = Date.now();
      try { T602Images.decode(name, new Uint8Array(data).buffer); stats.pictures++; }
      catch (e) { stats.refused++; if (e.constructor !== Error) save(data, name + ': ' + e.constructor.name + ' ' + e.message); }
      if (Date.now() - t > 500) { slow++; save(data, name + ': slow, ' + (Date.now() - t) + ' ms'); }
    }
  }
  console.log('pictures:', stats, 'slow:', slow);
}

function documents(N) {
  const roots = [path.join(__dirname, '..', 'samples'), path.join(__dirname, '..', 'samples', 'tests')];
  const inputs = [];
  for (const d of roots) for (const f of fs.readdirSync(d)) if (f.endsWith('.602')) inputs.push([f, fs.readFileSync(path.join(d, f))]);
  const corpus = arg('corpus', null);
  if (corpus) { const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.602$/i.test(e.name) && fs.statSync(p).size < 200000 && rnd() < 0.15) inputs.push(['corpus', fs.readFileSync(p)]); } }; walk(corpus); }
  const cmds = ['@PL', '@MT', '@MB', '@LM', '@RM', '@PO', '@LH', '@HE', '@FO', '@PN', '@CP', '@CT', '@OP', '@PG', '@TB', '@ST', '@NT', '@RP', '@DF', '.PI', '.PA'];
  const nums = ['0', '1', '-1', '99999', '4294967296', 'NaN', '', '1e9', '65535', 'x'];
  const kinds = new Map(); let runs = 0, slow = 0;
  const warn = process.emitWarning; process.emitWarning = () => {};
  for (const [name, orig] of inputs) {
    for (let n = 0; n < N; n++) {
      let b = Buffer.from(orig); const mode = ri(6);
      if (mode === 0) for (let i = 0, k = 1 + ri(8); i < k; i++) b[ri(b.length)] = ri(256);
      else if (mode === 1) { const p = ri(b.length); b = Buffer.concat([b.subarray(0, p), Buffer.from([ri(32)]), b.subarray(p)]); }
      else if (mode === 2) b = b.subarray(0, 1 + ri(b.length));
      else if (mode === 3) { const line = cmds[ri(cmds.length)] + ' ' + nums[ri(nums.length)] + ',' + nums[ri(nums.length)] + ',' + nums[ri(nums.length)] + '\r\n'; const p = ri(b.length); b = Buffer.concat([b.subarray(0, p), Buffer.from(line), b.subarray(p)]); }
      else if (mode === 4) { const p = ri(b.length), len = ri(200); b = Buffer.concat([b.subarray(0, p), b.subarray(p, p + len), b.subarray(p, p + len), b.subarray(p)]); }
      else for (let i = 0, k = 1 + ri(40); i < k; i++) { const p = ri(b.length); if (b[p] === 0x0D || b[p] === 0x0A || b[p] === 0x40) b[p] = ri(256); }
      fs.writeFileSync('fuzz-current.bin', b);
      const o = { cyrillic: rnd() < 0.3, profile: ['clean', 'a4-paper', 'epson9-draft', 'canon-lbp'][ri(4)], pictureDirs: [roots[1]] };
      const t = Date.now();
      try {
        const text = E.toText(b, o);
        if (/undefined|\[object/.test(text)) { kinds.set('undefined in text', (kinds.get('undefined in text') || 0) + 1); save(b, name + ': undefined in the text'); }
        if (n % 4 === 0) { const pdf = Buffer.from(E.toPdfBytes(b, o)).toString('latin1'); if (!/^%PDF-1\.4/.test(pdf) || !/%%EOF\s*$/.test(pdf)) save(b, name + ': PDF not well formed'); }
      } catch (e) { const k = e.constructor.name + ': ' + String(e.message).replace(/\d+/g, 'N').slice(0, 80); kinds.set(k, (kinds.get(k) || 0) + 1); if (kinds.get(k) === 1) save(b, name + ': ' + k); }
      runs++;
      if (Date.now() - t > 10000) { slow++; save(b, name + ': slow'); }
    }
  }
  process.emitWarning = warn;
  console.log('documents:', inputs.length, 'inputs,', runs, 'runs, slow (>10 s):', slow, kinds.size ? '\n  exceptions: ' + [...kinds].map(([k, v]) => v + ' x ' + k).join('; ') : '\n  no exception');
}

pictures(+arg('pictures', 300));
documents(+arg('documents', 40));
try { fs.unlinkSync('fuzz-current.bin'); } catch (e) { /* nothing to remove */ }
process.exit(fails ? 1 : 0);
