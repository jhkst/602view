const test = require('node:test');
const assert = require('node:assert');
const { render, toBuf, RecordingWriter } = require('./helpers');
const { FontStyle, T602Reader } = require('../602reader.js');

const styles = w => w.calls.filter(c => c[0] === 'style').map(c => c[1]);
const cmds = (w, n) => w.calls.filter(c => c[0] === n);

test('plain ascii lines, LF and CRLF', () => {
  assert.ok(render('ab\ncd').text.includes('ab\n'));
  assert.ok(render('ab\ncd').text.includes('cd'));
  assert.strictEqual(render('ab\r\ncd\r\n').text, render('ab\ncd\n').text);
});

test('Kamenicky decoding of Czech letters', () => {
  assert.strictEqual(render([0x80, 0x87, 0x91, 0x9f, 0xa4, 0xa6]).text.trim(), 'ČčžťňŮ');
});

test('single-line box drawing characters', () => {
  assert.strictEqual(render([0xda, 0xc4, 0xbf]).text.trim(), '┌─┐');
});

test('@CT 1 switches to Latin2 (cp852) for following lines', () => {
  const w = render('@CT 1\n' + '\x9f\n', {});
  assert.ok(w.text.includes('č'));
});

test('bold toggles style and does not leak into other commands', () => {
  const w = render('a\x02b\x02c');
  assert.deepStrictEqual(styles(w), [FontStyle.BOLD, FontStyle.BOLD]);
  assert.strictEqual(w.text.trim(), 'abc');
});

test('0xFE is a non-breaking space', () => {
  assert.strictEqual(render('a\xfeb').text.trim(), 'a b');
});

test('@MT / @MB / @PL are forwarded as numbers', () => {
  const w = render('@MT 4\n@MB 5\n@PL 60\nx');
  assert.deepStrictEqual(cmds(w, 'setMarginTop')[0], ['setMarginTop', 4]);
  assert.deepStrictEqual(cmds(w, 'setMarginBottom')[0], ['setMarginBottom', 5]);
  assert.deepStrictEqual(cmds(w, 'setPageLength')[0], ['setPageLength', 60]);
});

test('.PA starts a new page', () => {
  assert.strictEqual(cmds(render('a\n.pa\nb'), 'newPage').length, 1);
});

test('unknown @XX command falls back to text', () => {
  assert.ok(render('@ZZ 1').text.includes('@ZZ 1'));
});

test('lines starting with "." are never printed by T602 (measured), even without a command word', () => {
  for (const l of ['. text', '...', '.', '.5 km', '.,', '.XYZ unknown']) {
    let w;
    assert.doesNotThrow(() => { w = render(l + '\nx'); });
    assert.ok(!w.text.includes(l.slice(0, 2)), l);
    assert.ok(w.text.includes('x'));
  }
});

test('an unknown @command is printed as text by T602 (measured)', () => {
  for (const l of ['@ZZ 5 unknown', '@ x not a command', '@lh 6', '@XX']) assert.ok(render(l + '\nx').text.includes(l), l);
});

test('@PG switches the page number on again after @OP; nothing else does', () => {
  const calls = src => { const w = render(src); return w.calls.filter(c => /PageNumber/.test(c[0])).map(c => c[0]); };
  assert.deepStrictEqual(calls('@OP\nabc'), ['setPrintOmitPageNumber']);
  assert.deepStrictEqual(calls('@OP\n@PG\nabc'), ['setPrintOmitPageNumber', 'setPrintPageNumber']);
  assert.deepStrictEqual(calls('@OP\n.KP\n@XX\n.XYZ\nabc'), ['setPrintOmitPageNumber']);
});

test('.KP is a known (ignored) dot command', () => {
  const w = render('.KP 3\nabc');
  assert.ok(!w.text.includes('.KP'));
});

test('empty input and lone CR/LF do not throw', () => {
  for (const b of ['', '\n', '\r\n', '\r', '\n\n\n']) assert.doesNotThrow(() => render(b));
});

test('every possible byte value is survivable', () => {
  const all = Array.from({ length: 256 }, (_, i) => i).filter(i => i !== 10 && i !== 0);
  for (const mode of [0, 1]) assert.doesNotThrow(() => render([...all, 10, ...all], { mode }));
});

test('0xAD 0x8D (formatting hyphen) renders as a hyphen', () => {
  assert.strictEqual(render('slo\xad\x8d\nvo').text.trim().split('\n')[0], 'slo-');
});

test('tab character is forwarded to the writer', () => {
  assert.strictEqual(render('a\tb').calls.filter(c => c[0] === 'tab').length, 1);
});

test('.PI parses file, height, width, left margin, rotation and inverse (format written by T602 3.1)', () => {
  const w = render('.PI IBMPC.TIF,5,20,0\n.PI A.BMP,10,40,3,90\n.PI B.PCX,2,8,0,0,i\n@PI X.TIF,4,10,1\n');
  const pics = w.calls.filter(c => c[0] === 'writePicture').map(c => c[1]);
  assert.deepStrictEqual(pics, [
    { file: 'IBMPC.TIF', height: 5, width: 20, left: 0, rotation: 0, inverse: false },
    { file: 'A.BMP', height: 10, width: 40, left: 3, rotation: 90, inverse: false },
    { file: 'B.PCX', height: 2, width: 8, left: 0, rotation: 0, inverse: true },
    { file: 'X.TIF', height: 4, width: 10, left: 1, rotation: 0, inverse: false },
  ]);
});

// ---- invalid .PI lines (T602 3.1: "Chybný příkaz pro vložení obrázku .PI" and printing stops; the viewer shows no picture and goes on)
test('an invalid .PI line shows no picture and is not printed; the following text is not moved', () => {
  const warned = [];
  const pics = src => {
    const w = RecordingWriter.make(); const r = new T602Reader(toBuf(src));
    r.log = { warn: m => warned.push(m), debug() {}, info() {}, log() {} };
    r.render(w);
    return w;
  };
  for (const bad of ['.PI X.TIF,5,20', '.PI X.TIF,abc,20,0', '.PI X.TIF,5,20,x', '.PI X.TIF,0,20,0', '.PI X.TIF,5,0,0', '.PI X.TIF,5,-3,0', '.PI X.TIF', '.PI']) {
    const w = pics('before\n' + bad + '\nafter\n');
    assert.strictEqual(w.calls.filter(c => c[0] === 'writePicture').length, 0, bad);
    assert.strictEqual(w.text, '\nbefore\nafter', bad);
  }
  assert.strictEqual(warned.length, 8);
  assert.match(warned[0], /Invalid \.PI command/);
});

test('a rotation Text602 does not know is taken as 0, a valid .PI is drawn', () => {
  const pic = src => render(src).calls.filter(c => c[0] === 'writePicture').map(c => c[1]);
  assert.deepStrictEqual(pic('.PI X.TIF,5,20,0,45\n').map(x => x.rotation), [0]);
  assert.deepStrictEqual(pic('.PI X.TIF,3,20,0\n').map(x => x.height), [3]);
  assert.deepStrictEqual(pic('.PI X.TIF, 3, 20, 0\n').map(x => x.height), [3]);
});

// ---- control bytes the editor never writes (measured in T602 3.1: they are not printed, not even as a blank; 7F prints as a blank)
test('control bytes 00 05-08 0B 0C 0E 1B 1C 1E 1F print nothing and do not break the line; 7F is a blank', () => {
  for (const b of [0x00, 0x05, 0x06, 0x07, 0x08, 0x0b, 0x0c, 0x0e, 0x1b, 0x1c, 0x1e, 0x1f]) {
    const w = RecordingWriter.make(); const r = new T602Reader(toBuf(Buffer.concat([Buffer.from('aa'), Buffer.from([b]), Buffer.from('bb end\r\nnext\r\n')])));
    r.log = { warn() {}, debug() {}, info() {}, log() {} };
    r.render(w);
    assert.strictEqual(w.text, '\naabb end\nnext', 'byte ' + b.toString(16));
  }
  assert.strictEqual(render('aa\x7fbb').text, '\naa bb');
});

// ---- 1A ends the document (measured in T602 3.1: nothing behind it is printed, not even the rest of the line)
test('1A ends the document: the rest of the line and every following line are dropped', () => {
  assert.strictEqual(render('before\r\nmid\x1adle\r\nafter\r\n').text, '\nbefore\nmid');
  assert.strictEqual(render('before\r\n\x1a\r\nafter1\r\nafter2\r\n').text, '\nbefore');
  assert.strictEqual(render('before\r\none\x1atwo three\r\nafter\r\n').text, '\nbefore\none');
  assert.strictEqual(render('before\r\nlast\r\n\x1a').text, render('before\r\nlast\r\n').text);   // the usual end mark of a file changes nothing
});

// ---- 0x8D (T602 3.1, verified by printing samples/tests/T12SPEC.602 with the original)
test('0x8D LF (soft line end) is not printed, 0x8D in the middle or before CR LF is printed as its table character', () => {
  const lines = s => render(s).text.split('\n').slice(1);
  assert.deepStrictEqual(lines('Mekky\x8d\nkonec'), ['Mekky', 'konec']);
  assert.deepStrictEqual(lines('a\x8db\nc'), ['aĺb', 'c']);        // KEYBCS2: 0x8D = ĺ
  assert.deepStrictEqual(lines('Tvrdy\x8d\r\nconec'), ['Tvrdyĺ', 'conec']);
});

test('0xAD 0x8D: hyphen at a soft line end, hyphen plus the 0x8D character elsewhere', () => {
  const lines = s => render(s).text.split('\n').slice(1);
  assert.deepStrictEqual(lines('pomlc\xad\x8d\nka'), ['pomlc-', 'ka']);
  assert.deepStrictEqual(lines('Formato\xad\x8dvaci\nx'), ['Formato-ĺvaci', 'x']);
  assert.deepStrictEqual(lines('a\xad\x8d\r\nb'), ['a-ĺ', 'b']);
});

test('files that are certainly not Text602 are recognised and refused with a clear message', () => {
  const { NotT602Error, identifyForeignFormat } = require('../602reader.js');
  const cases = { ole2: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0], zip: [0x50, 0x4b, 0x03, 0x04, 0, 0], rtf: Buffer.from('{\\rtf1\\ansi x'), pdf: Buffer.from('%PDF-1.4\n') };
  for (const [kind, bytes] of Object.entries(cases)) {
    assert.strictEqual(identifyForeignFormat(toBuf(bytes)).kind, kind);
    assert.throws(() => render(bytes), e => e instanceof NotT602Error && e.kind === kind && /not a Text602 text file/.test(e.message));
  }
  assert.match((() => { try { render(cases.ole2); } catch (e) { return e.message; } })(), /602Text/);
});

test('Text602 text is never mistaken for a foreign format, whatever it starts with', () => {
  const { identifyForeignFormat } = require('../602reader.js');
  for (const text of ['@CT 1\r\nabc', 'abc', '', 'P', 'PK', '{', '%', '\r\n', '.PA\r\n']) assert.strictEqual(identifyForeignFormat(toBuf(text)), null, JSON.stringify(text));
  assert.doesNotThrow(() => render('PK is not a zip header without 03 04'));
});

test('@CT outside 0..2 (measured in Text602 3.1): 3 and 9 print like 2, a negative or non numeric value like 0', () => {
  const { toText } = require('../602export.js');
  const body = Buffer.from([0x80, 0x9A, 0xA5, 0xB0, 0xE0, 0xFD]);
  const txt = ct => toText(Buffer.concat([Buffer.from('@CT ' + ct + '\r\n'), body, Buffer.from('\r\n')]), { leftColumns: 0 });
  assert.strictEqual(txt(3), txt(2)); assert.strictEqual(txt(9), txt(2));
  assert.strictEqual(txt('x'), txt(0)); assert.strictEqual(txt(-1), txt(0));
  assert.notStrictEqual(txt(0), txt(1)); assert.notStrictEqual(txt(1), txt(2));
});
