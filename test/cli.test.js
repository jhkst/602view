const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { encodePng, findChrome } = require('../602export.js');

const BIN = path.join(__dirname, '..', 'bin', '602view.js');
const SAMPLES = path.join(__dirname, '..', 'samples', 'tests');
const manifest = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'manifest.json'), 'utf8'));
const run = (args, input) => spawnSync('node', [BIN, ...args], { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
const sample = n => path.join(SAMPLES, n + '.602');

test('text: pages, styles come out as plain text, header/footer and page numbers are kept', () => {
  const r = run([sample('T06PAGES')]);
  assert.strictEqual(r.status, 0);
  const pages = r.stdout.split('\f');
  assert.strictEqual(pages.length, manifest.T06PAGES.pages);
  assert.match(pages[0], /Hlavicka - strana 5/);
  assert.match(pages[1], /Hlavicka - strana 6/);
  assert.match(pages[0], /~ patka 5\/\? ~/);
  assert.match(pages[0], /Radek 1: Příliš žluťoučký kůň úpěl ďábelské ódy\./);
});

test('text: automatic page number at the bottom, none with @OP', () => {
  assert.match(run([sample('T07AUTO')]).stdout.split('\f')[0], /\n\s+1\n?$/);
  assert.doesNotMatch(run([sample('T08OP')]).stdout.split('\f')[0], /\n\s+1\n?$/);
});

test('text: --margin, --page-separator, - reads standard input, -o writes a file', () => {
  const plain = run([sample('T09LH')]).stdout.split('\n').find(l => l.startsWith('LH 6'));
  const indented = run([sample('T09LH'), '--margin', '4']).stdout.split('\n').find(l => l.includes('LH 6'));
  assert.strictEqual(indented, '    ' + plain);
  assert.strictEqual(run([sample('T06PAGES'), '--page-separator', '=====\\n']).stdout.split('=====\n').length, manifest.T06PAGES.pages);
  assert.strictEqual(run(['-'], fs.readFileSync(sample('T05STYLE'))).stdout, run([sample('T05STYLE')]).stdout);
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cli-')), 'x.txt');
  assert.strictEqual(run([sample('T05STYLE'), '-o', out]).status, 0);
  assert.strictEqual(fs.readFileSync(out, 'utf8'), run([sample('T05STYLE')]).stdout);
});

test('text: a profile without diacritics, Cyrillic mode, pictures as markers', () => {
  assert.match(run([sample('T05STYLE'), '-p', 'ascii-plain']).stdout, /Normalni text Prilis zlutoucky kun upel dabelske ody\./);
  const cyr = run([sample('T04CYR'), '-c']).stdout, lat = run([sample('T04CYR')]).stdout;
  assert.notStrictEqual(cyr, lat);
  assert.match(cyr, /Ё/);
  const pic = run([sample('T15PICT')]).stdout;
  assert.match(pic, /\[PIC1\.TIF\]/);
  assert.strictEqual(pic.split('\f').length, manifest.T15PICT.pages);
});

test('html: self-contained, one .page per T602 page, fonts and pictures embedded', () => {
  for (const name of ['T06PAGES', 'T10CP', 'T15PICT']) {
    const h = run([sample(name), '-f', 'html']).stdout;
    assert.match(h, /^<!DOCTYPE html>/);
    assert.strictEqual((h.match(/class="c602 page/g) || []).length, manifest[name].pages, name);
    assert.match(h, /data:font\/woff2;base64,/);
    assert.match(h, /data-t602-profile="clean"/);
    assert.doesNotMatch(h, /src="(?!data:)/, 'no external pictures');
  }
  const h = run([sample('T15PICT'), '-f', 'html']).stdout;
  assert.strictEqual((h.match(/<img /g) || []).length, 5);
  assert.strictEqual((h.match(/data:image\/png;base64,/g) || []).length, 4); // TIF, PCX, G4 TIF and the inverse TIF are decoded to PNG
  assert.strictEqual((h.match(/data:image\/bmp;base64,/g) || []).length, 1);   // BMP is embedded as it is
  assert.doesNotMatch(h, /class="[^"]*placeholder/);
  const small = run([sample('T05STYLE'), '-f', 'html', '--no-embed-fonts']).stdout;
  assert.ok(small.length < 40000 && !/data:font/.test(small));
});

test('html: a missing picture gives the framed placeholder, -p chooses the profile', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-'));
  fs.copyFileSync(sample('T15PICT'), path.join(dir, 'T15PICT.602'));
  const h = run([path.join(dir, 'T15PICT.602'), '-f', 'html', '-p', 'a4-paper']).stdout;
  assert.strictEqual((h.match(/class="[^"]*picture placeholder/g) || []).length, 5);
  assert.match(h, /data-t602-profile="a4-paper"/);
  assert.match(run([sample('T05STYLE'), '-f', 'html', '-p', 'canon-lbp']).stdout, /data-t602-profile="canon-lbp"/);
});

test('--pictures finds the pictures in another directory, wide and big text keep a width', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-'));
  fs.copyFileSync(sample('T15PICT'), path.join(dir, 'doc.602'));
  const h = run([path.join(dir, 'doc.602'), '-f', 'html', '-d', SAMPLES]).stdout;
  assert.strictEqual((h.match(/<img /g) || []).length, 5);
  const w = run([sample('T05STYLE'), '-f', 'html']).stdout;
  assert.match(w, /wideFont[^>]*style="width: ?[\d.]+em/);
  assert.doesNotMatch(w, /width: ?0(px|em)/);
});

test('errors: exit codes and messages', () => {
  assert.strictEqual(run(['nope.602']).status, 66);
  let r = run(['-p', 'xx', sample('T05STYLE')]);
  assert.strictEqual(r.status, 1); assert.match(r.stderr, /unknown profile "xx"/);
  r = run(['--bogus', sample('T05STYLE')]); assert.strictEqual(r.status, 1); assert.match(r.stderr, /unknown option --bogus/);
  r = run([sample('T05STYLE'), '-f', 'pdf']); assert.strictEqual(r.status, 1); assert.match(r.stderr, /needs -o/);
  r = run([sample('T05STYLE'), '-f', 'docx']); assert.strictEqual(r.status, 1);
  assert.strictEqual(run([]).status, 2);
});

test('--help, --version, --list-profiles', () => {
  assert.match(run(['--help']).stdout, /Usage: 602view/);
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+\n$/);
  const l = run(['--list-profiles']).stdout.split('\n').filter(Boolean);
  assert.ok(l.length >= 10 && l[0].startsWith('clean'));
  assert.strictEqual(l.filter(x => /default/.test(x)).length, 1);
});

test('PNG encoder writes a valid file (signature, CRCs, pixels)', () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255]);
  const png = encodePng({ width: 2, height: 2, rgba });
  assert.deepStrictEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  const idat = [];
  const crcOf = b => { let crc = -1; for (const x of b) { crc ^= x; for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1; } return (crc ^ -1) >>> 0; };
  while (o < png.length) {
    const len = png.readUInt32BE(o), type = png.toString('latin1', o + 4, o + 8), data = png.subarray(o + 8, o + 8 + len);
    assert.strictEqual(png.readUInt32BE(o + 8 + len), crcOf(png.subarray(o + 4, o + 8 + len)), type + ' crc');
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  assert.deepStrictEqual([...raw], [0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 10, 20, 30, 255]);
});

test('pdf: A4 pages as many as T602 printed (the program\'s own writer, no browser)', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cli-')), 'x.pdf');
  const r = run([sample('T06PAGES'), '-o', out]);
  assert.strictEqual(r.status, 0, r.stderr);
  const pdf = fs.readFileSync(out, 'latin1');
  assert.ok(pdf.startsWith('%PDF'));
  assert.strictEqual((pdf.match(/\/Type \/Page /g) || []).length, manifest.T06PAGES.pages);
  assert.match(pdf, /\/MediaBox \[0 0 595\.276 841\.89\]/);
});

test('pdf with --engine chrome: the same number of pages (needs Chrome, skipped without it)', { skip: !findChrome() && 'no Chrome/Chromium' }, () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cli-')), 'x.pdf');
  const r = run([sample('T06PAGES'), '-o', out, '--engine', 'chrome']);
  assert.strictEqual(r.status, 0, r.stderr);
  const pdf = fs.readFileSync(out, 'latin1');
  assert.ok(pdf.startsWith('%PDF'));
  assert.strictEqual((pdf.match(/\/Type\s*\/Page[^s]/g) || []).length, manifest.T06PAGES.pages);
  assert.match(pdf, /\/MediaBox\s*\[\s*0\s+0\s+594\.\d+\s+841\.\d+/);
});

test('svg and png come out page by page, without a browser', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-'));
  let r = run([sample('T06PAGES'), '-o', path.join(dir, 'p.svg')]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['p-1.svg', 'p-2.svg', 'p-3.svg']);
  assert.match(fs.readFileSync(path.join(dir, 'p-1.svg'), 'utf8'), /^<\?xml[^>]*>\s*<svg [^>]*viewBox="0 0 210 297"/);
  r = run([sample('T06PAGES'), '-o', path.join(dir, 'q.png'), '--dpi', '50']);
  assert.strictEqual(r.status, 0, r.stderr);
  const png = fs.readFileSync(path.join(dir, 'q-1.png'));
  assert.deepStrictEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.strictEqual(png.readUInt32BE(16), 413);                          // 210 mm at 50 dpi
  r = run([sample('T06PAGES'), '-o', path.join(dir, 'x.pdf'), '--engine', 'netscape']);
  assert.strictEqual(r.status, 1); assert.match(r.stderr, /--engine is native or chrome/);
});

test('a 602Text (OLE2) document is refused with a message and exit code 1', () => {
  const r = run(['-'], Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]));
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /not a Text602 text file.*602Text/);
  assert.strictEqual(r.stdout, '');
});

test('cli: --t602-pictures keeps a 1 bit picture and turns a colour one into the placeholder, with a warning', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't602pic-')), fx = path.join(__dirname, 'fixtures', 'pictures');
  fs.copyFileSync(path.join(fx, 'q1_g4.tif'), path.join(dir, 'MONO.TIF')); fs.copyFileSync(path.join(fx, 'q.tga'), path.join(dir, 'COLOUR.TGA'));
  fs.writeFileSync(path.join(dir, 'D.602'), '@CT 0\r\nmono\r\n.PI MONO.TIF,5,20,0\r\n\r\n\r\n\r\n\r\n\r\n\r\ncolour\r\n.PI COLOUR.TGA,5,20,0\r\n');
  const run = extra => cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', '602view.js'), path.join(dir, 'D.602'), '-f', 'svg', '-o', path.join(dir, 'o'), ...extra], { encoding: 'utf8' });
  const all = run([]), only = run(['--t602-pictures']);
  assert.strictEqual(all.status, 0); assert.strictEqual(only.status, 0);
  assert.strictEqual((fs.readFileSync(path.join(dir, 'o-1.svg'), 'utf8').match(/<image /g) || []).length, 1, 'with the option one picture is left');
  assert.match(only.stderr, /COLOUR\.TGA is not shown \(Text602 does not work with colour pictures\)/);
  run([]); assert.strictEqual((fs.readFileSync(path.join(dir, 'o-1.svg'), 'utf8').match(/<image /g) || []).length, 2, 'without it both');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pictures: a .PI line that names a DOS path (C:\\OBR\\LOGO.TIF, ..\\x\\LOGO.TIF, ../x/LOGO.TIF) finds the file by its name, in the given directory only', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { sheets } = require('../602export.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't602path-'));
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'pictures', 'q1_g4.tif'), path.join(dir, 'LOGO.TIF'));
  const s = sheets(Buffer.from('@CT 0\r\n.PI C:\\OBR\\LOGO.TIF,5,20,0\r\n.PI ..\\x\\logo.tif,5,20,0\r\n.PI ../x/LOGO.TIF,5,20,0\r\n.PI NOPE.TIF,5,20,0\r\n.PI ..\\..\\etc\\passwd,5,20,0\r\n'), { pictureDirs: [dir] })[0];
  assert.deepStrictEqual(s.images.map(i => !i.placeholder), [true, true, true, false, false]);
  fs.rmSync(dir, { recursive: true, force: true });
});
