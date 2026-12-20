// Documents written by the editor Text602 1.00 itself (typed and saved in the original in an emulator, samples/v100). A 1.00 file has no @CT, @LM, @RM or @TB
// (the program does not know them), but always @PL @MT @MB @HM @FM @PO @OP and @LH, whose number is padded: "@LH  4".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../602export.js');

const file = n => fs.readFileSync(path.join(__dirname, '..', 'samples', 'v100', n + '.602'));
const pages = n => E.render(file(n)).pages;

test('1.00 files: the header lines of the editor, no @CT, the characters are KEYBCS2 (Kamenicky) like the default of the viewer', () => {
  for (const n of ['V1_LETTER', 'V1_HEADFOOT', 'V1_STYLES']) {
    const head = file(n).toString('latin1').split('\r\n').filter(l => l.startsWith('@')).map(l => l.slice(0, 3));
    assert.ok(!head.includes('@CT') && !head.includes('@LM') && !head.includes('@RM'), n);
    assert.deepStrictEqual(head.slice(0, 7), ['@PL', '@MT', '@MB', '@HM', '@FM', '@PO', '@OP'], n);
    assert.strictEqual(file(n)[file(n).length - 1], 0x1A, 'ends with the end of file mark');
  }
  // the keys of the Czech row 1234567890 are bytes 88 A8 87 A9 91 98 A0 A1 82 = ě š č ř ž ý á í é
  assert.ok(E.toText(file('V1_STYLES')).includes('Ceske znaky: +ěščřžýáíé'));
});

test('1.00 files: header and footer, page length 40 with 2 lines margin, soft line ends of the automatic formatting', () => {
  const t = E.toText(file('V1_HEADFOOT'));
  assert.ok(t.includes('Hlavicka strana 1') && t.includes('Paticka dokumentu'));
  assert.ok(t.indexOf('Hlavicka strana 1') < t.indexOf('Dopis z verze') && t.indexOf('Dopis z verze') < t.indexOf('Paticka dokumentu'));
  const lines = t.split('\n').filter(l => l.trim());
  assert.ok(lines.some(l => /Dlouhy odstavec\s+se zalamuje automaticky pri\s+psani a vypada$/.test(l)), 'the line was wrapped where the editor wrapped it (0x8D 0x0A)');
  assert.ok(lines.some(l => /^takto:\s+Lorem ipsum/.test(l)));
});

test('1.00 files: the styles are toggles (bold 0x02, italic 0x04, underline 0x13, upper 0x14, lower 0x16) like in 3.1', () => {
  const html = pages('V1_STYLES')[0].outerHTML;
  for (const [text, cls] of [['tucne', 'bold'], ['kurziva', 'italic'], ['horni', 'upperIndex'], ['dolni', 'lowerIndex'], ['podtrzene', 'underline']]) {
    const re = new RegExp('<span class="[^"]*' + cls + '[^"]*"[^>]*>[^<]*' + text);
    assert.ok(re.test(html), text + ' has the style ' + cls);
  }
  assert.ok(!/<span class="[^"]*(bold|underline)[^"]*"[^>]*>[^<]*(Normalni|Konec)/.test(html), 'the text around is plain');
});

test('1.00 files: @LH 4 is the default of every new file: the lines are 1.5 high (the original printed them 46 px apart, @LH 6 30 px, @LH 3 61 px at 150 dpi)', () => {
  const html = pages('V1_LETTER')[0].outerHTML;
  assert.ok((html.match(/lineHeight4/g) || []).length >= 6, 'every line of the letter carries the mark');
});
