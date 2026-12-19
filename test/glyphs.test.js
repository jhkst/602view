// Ground truth: glyph hashes cut from screenshots of the ORIGINAL T602.EXE 3.1 running in
// DOSBox-X (tools/dos/*). Within one mode (charset x latin/cyrillic) two bytes must show the
// same glyph exactly when our table maps them to the same Unicode character.
const test = require('node:test');
const assert = require('node:assert');
const { Charset, CharsetMode, CharsetTable } = require('../602reader.js');
const glyphs = require('./fixtures/t602-glyphs.json');

const csName = { [Charset.KEYBCS2]: 'KEYBCS2', [Charset.LATIN2]: 'LATIN2', [Charset.KOI8CS]: 'KOI8CS' };
const modeName = { [CharsetMode.LATIN]: 'latin', [CharsetMode.CYRILLIC]: 'cyrillic' };
// Glyph pairs that look alike on screen but are different characters in the table
// Positions that T602 draws with an editor placeholder glyph (dot or similar) and that our tables
// render as a space. Documented, not (yet) mapped. 0xFE/0xFF are hard space / unused.
const PLACEHOLDER = {
  latin_KEYBCS2: [189, 209, 210, 211, 212, 213, 214, 215, 254, 255],
  latin_LATIN2: [151, 177, 178, 182, 184, 185, 186, 187, 254, 255],
  latin_KOI8CS: [140, 153, 154, 155, 156, 157, 158, 159, 254, 255],
  cyrillic_KEYBCS2: [189, 254, 255],
  cyrillic_LATIN2: [151, 254, 255],
  cyrillic_KOI8CS: [140, 254, 255],
};

for (const mode of [CharsetMode.LATIN, CharsetMode.CYRILLIC]) {
  for (const cs of [Charset.KEYBCS2, Charset.LATIN2, Charset.KOI8CS]) {
    const key = modeName[mode] + '_' + csName[cs];
    test('glyph/char consistency ' + key, () => {
      const t = [...CharsetTable[mode][cs]];
      const g = glyphs[key];
      const byGlyph = {}, byChar = {};
      const problems = [];
      for (let b = 0x7f; b <= 0xff; b++) {
        if (b === 0x8d) continue; // soft line-break code: editor draws it specially
        const ch = t[b - 127];
        const gl = g[b] || null;
        if (!gl) continue; // 0x7F not captured
        const hx = b.toString(16);
        if (gl === 'blank' && ch !== ' ') problems.push(hx + ': blank on screen but ' + ch);
        if (gl !== 'blank' && ch === ' ' && !PLACEHOLDER[key].includes(b)) problems.push(hx + ': glyph on screen but table says space');
        (byGlyph[gl] = byGlyph[gl] || []).push([hx, ch]);
        (byChar[ch] = byChar[ch] || []).push([hx, gl]);
      }
      for (const [gl, list] of Object.entries(byGlyph)) {
        const chars = new Set(list.map(x => x[1]));
        const lookalike = mode === CharsetMode.CYRILLIC && [...chars].sort().join('') === 'ŔŘ'; // /r font has no Ŕ, draws Ř
        if (chars.size > 1 && gl !== 'blank' && !lookalike) problems.push('same glyph, different chars: ' + JSON.stringify(list));
      }
      for (const [ch, list] of Object.entries(byChar)) {
        const gls = new Set(list.map(x => x[1]));
        if (gls.size > 1 && ch !== ' ') problems.push('same char, different glyphs: ' + ch + ' ' + JSON.stringify(list));
      }
      assert.deepStrictEqual(problems, []);
    });
  }
}

test('table sizes', () => {
  for (const m of Object.values(CharsetTable)) for (const t of Object.values(m)) assert.strictEqual([...t].length, 129);
});

// ---- what T602 PRINTS (EPS9 draft, GL0..2.602 printed by the original T602 3.1; tools/dos/printglyphs.py)
// The editor draws placeholder glyphs for some positions; on paper they come out blank. Two positions print a faint
// sparse dot pattern (a placeholder drawn in the print font): we keep a space there.
const printed = require('./fixtures/t602-print-glyphs.json');
const FAINT = { latin_KEYBCS2: [0xbe], latin_LATIN2: [], latin_KOI8CS: [0x99], cyr_KEYBCS2: [0xbe], cyr_LATIN2: [], cyr_KOI8CS: [] };
for (const [mode, prefix] of [[CharsetMode.LATIN, 'latin_'], [CharsetMode.CYRILLIC, 'cyr_']])
for (const cs of [Charset.KEYBCS2, Charset.LATIN2, Charset.KOI8CS]) {
  const key = prefix + csName[cs];
  // cyr_*: printed with T602 /r and the AZBUKA driver (EPSR9_DG.DST, font DRFRG9.FON)
  test('printout agrees with the table ' + key, () => {
    const t = [...CharsetTable[mode][cs]];
    const g = printed[key];
    const problems = [], byG = {}, byC = {};
    for (let b = 0x80; b <= 0xff; b++) {
      if (b === 0x8d) continue;
      const ch = t[b - 127], gl = g[b];
      if (gl === 'blank' && ch !== ' ') problems.push(b.toString(16) + ': blank on paper but table has ' + ch);
      if (gl !== 'blank' && ch === ' ' && !FAINT[key].includes(b)) problems.push(b.toString(16) + ': printed glyph but table has a space');
      if (gl !== 'blank' && !FAINT[key].includes(b)) { (byG[gl] = byG[gl] || []).push(ch); (byC[ch] = byC[ch] || []).push(gl); }
    }
    for (const l of Object.values(byG)) if (new Set(l).size > 1) problems.push('same printed glyph, different chars: ' + l.join(''));
    for (const [ch, l] of Object.entries(byC)) if (new Set(l).size > 1) problems.push('same char, different printed glyphs: ' + ch);
    assert.deepStrictEqual(problems, []);
  });
}
