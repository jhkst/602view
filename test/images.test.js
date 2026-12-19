const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { T602Images: I } = require('../602images.js');

const ab = u8 => Uint8Array.from(u8).buffer;
const px = (img, x, y) => [...img.rgba.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)];

// ---- tiny encoders, only for the tests
function tiff({ w, h, bits = 1, photo = 1, comp = 1, spp = 1, le = true, strips = [Uint8Array.of()], rps, cmap, fill }) {
  const u16 = n => le ? [n & 255, n >> 8] : [n >> 8, n & 255];
  const u32 = n => le ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255] : [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const entries = [];
  const extra = [];
  const tag = (t, ty, c, v) => entries.push([t, ty, c, v]);
  const nTags = 10 + (cmap ? 1 : 0) + (fill ? 1 : 0);
  const ifdSize = 2 + nTags * 12 + 4;
  let base = 8 + ifdSize;
  const dataOffs = [], counts = [];
  let data = [];
  for (const s of strips) { dataOffs.push(base + data.length); counts.push(s.length); data = data.concat([...s]); }
  base += data.length;
  const arr = (vals, ty) => { // stored out of line when it does not fit into 4 bytes
    if (vals.length * (ty === 3 ? 2 : 4) <= 4) return null;
    const at = base + extra.length; for (const v of vals) extra.push(...(ty === 3 ? u16(v) : u32(v))); return at;
  };
  const so = arr(dataOffs, 4), sc = arr(counts, 4);
  tag(256, 3, 1, u16(w).concat([0, 0])); tag(257, 3, 1, u16(h).concat([0, 0]));
  tag(258, 3, 1, u16(bits).concat([0, 0])); tag(259, 3, 1, u16(comp).concat([0, 0]));
  tag(262, 3, 1, u16(photo).concat([0, 0])); tag(273, 4, strips.length, so === null ? u32(dataOffs[0]) : u32(so));
  tag(277, 3, 1, u16(spp).concat([0, 0])); tag(278, 3, 1, u16(rps || h).concat([0, 0]));
  tag(279, 4, strips.length, sc === null ? u32(counts[0]) : u32(sc)); tag(284, 3, 1, u16(1).concat([0, 0]));
  if (fill) tag(266, 3, 1, u16(fill).concat([0, 0]));
  if (cmap) { const at = base + extra.length; for (const v of cmap) extra.push(...u16(v)); tag(320, 3, cmap.length, u32(at)); }
  entries.sort((a, b) => a[0] - b[0]);
  const ifd = [...u16(entries.length)];
  for (const [t, ty, c, v] of entries) ifd.push(...u16(t), ...u16(ty), ...u32(c), ...v);
  ifd.push(0, 0, 0, 0);
  return ab([...(le ? [0x49, 0x49] : [0x4D, 0x4D]), ...u16(42), ...u32(8), ...ifd, ...data, ...extra]);
}

test('TIFF 1 bit uncompressed, BlackIsZero and WhiteIsZero', () => {
  const rows = Uint8Array.of(0b10100000, 0b01010000); // 4x2
  const black = I.decode('a.tif', tiff({ w: 4, h: 2, photo: 1, strips: [rows] }));
  assert.deepStrictEqual([px(black, 0, 0), px(black, 1, 0), px(black, 0, 1), px(black, 1, 1)],
    [[255, 255, 255], [0, 0, 0], [0, 0, 0], [255, 255, 255]]);
  const white = I.decode('a.tif', tiff({ w: 4, h: 2, photo: 0, strips: [rows] }));
  assert.deepStrictEqual([px(white, 0, 0), px(white, 1, 0)], [[0, 0, 0], [255, 255, 255]]);
});

test('TIFF big endian, several strips, 8 bit grey', () => {
  const t = tiff({ w: 3, h: 4, bits: 8, le: false, rps: 2, strips: [Uint8Array.of(0, 10, 20, 30, 40, 50), Uint8Array.of(60, 70, 80, 90, 100, 110)] });
  const img = I.decode('a.tif', t);
  assert.deepStrictEqual([img.width, img.height], [3, 4]);
  assert.deepStrictEqual([px(img, 0, 0)[0], px(img, 2, 1)[0], px(img, 0, 2)[0], px(img, 2, 3)[0]], [0, 50, 60, 110]);
});

test('TIFF PackBits and LSB-first fill order', () => {
  // 8x1 at 8 bit: literal run of 3 (0,1,2) + repeat run of 5 x 9  => 8 pixels
  const packed = Uint8Array.of(2, 0, 1, 2, (256 - 4) & 255, 9);
  const img = I.decode('a.tif', tiff({ w: 8, h: 1, bits: 8, comp: 32773, strips: [packed] }));
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map(x => px(img, x, 0)[0]), [0, 1, 2, 9, 9, 9, 9, 9]);
  const lsb = I.decode('a.tif', tiff({ w: 8, h: 1, fill: 2, strips: [Uint8Array.of(0b00000001)] }));
  assert.deepStrictEqual([px(lsb, 0, 0)[0], px(lsb, 1, 0)[0]], [255, 0]); // first pixel is the lowest bit (1 = white)
});

test('TIFF palette colour and RGB', () => {
  const cmap = new Array(768).fill(0); cmap[1] = 65535; cmap[256 + 1] = 0; cmap[512 + 1] = 32768; // index 1 = (255,0,128)
  const p = I.decode('a.tif', tiff({ w: 2, h: 1, bits: 8, photo: 3, cmap, strips: [Uint8Array.of(0, 1)] }));
  assert.deepStrictEqual([px(p, 0, 0), px(p, 1, 0)], [[0, 0, 0], [255, 0, 128]]);
  const rgb = I.decode('a.tif', tiff({ w: 1, h: 1, bits: 8, photo: 2, spp: 3, strips: [Uint8Array.of(1, 2, 3)] }));
  assert.deepStrictEqual(px(rgb, 0, 0), [1, 2, 3]);
});

test('TIFF LZW decodes the example from the TIFF 6.0 specification', () => {
  // codes 256 7 258 8 8 258 6 6 257, 9 bits each, MSB first  ->  7 7 7 8 8 7 7 6 6
  const codes = [256, 7, 258, 8, 8, 258, 6, 6, 257];
  let bits = ''; for (const c of codes) bits += c.toString(2).padStart(9, '0');
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const bytes = Uint8Array.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  assert.deepStrictEqual([...I.lzw(bytes, 9)], [7, 7, 7, 8, 8, 7, 7, 6, 6]);
  const img = I.decode('a.tif', tiff({ w: 9, h: 1, bits: 8, comp: 5, strips: [bytes] }));
  assert.deepStrictEqual([...Array(9).keys()].map(x => px(img, x, 0)[0]), [7, 7, 7, 8, 8, 7, 7, 6, 6]);
});

test('TIFF with unsupported compression (JPEG in TIFF) is reported, not drawn wrong', () => {
  assert.throws(() => I.decode('a.tif', tiff({ w: 8, h: 1, comp: 7, strips: [Uint8Array.of(0)] })), /compression 7/);
});

// ---- PCX
function pcx({ w, h, bpp = 1, planes = 1, lines, pal16, pal256 }) {
  const bpl = ((w * bpp + 7) >> 3) + (((w * bpp + 7) >> 3) & 1);
  const head = new Uint8Array(128);
  head.set([10, 5, 1, bpp]); head[8] = (w - 1) & 255; head[9] = (w - 1) >> 8; head[10] = (h - 1) & 255; head[11] = (h - 1) >> 8;
  head[65] = planes; head[66] = bpl & 255; head[67] = bpl >> 8;
  if (pal16) head.set(pal16, 16);
  const body = [];
  for (const line of lines) { // RLE: runs of equal bytes, and any byte >= 0xC0 must be escaped
    let i = 0;
    while (i < line.length) {
      let run = 1; while (i + run < line.length && line[i + run] === line[i] && run < 63) run++;
      if (run > 1 || line[i] >= 0xC0) body.push(0xC0 | run, line[i]); else body.push(line[i]);
      i += run;
    }
  }
  return ab([...head, ...body, ...(pal256 ? [12, ...pal256] : [])]);
}

test('PCX 1 bit RLE', () => {
  const img = I.decode('a.pcx', pcx({ w: 8, h: 2, lines: [[0b10101010, 0], [0xFF, 0]] }));
  assert.deepStrictEqual([px(img, 0, 0)[0], px(img, 1, 0)[0], px(img, 7, 1)[0]], [255, 0, 255]);
});

test('PCX 8 bit with 256 colour palette, 24 bit planes and 4 colour (16 colour header palette)', () => {
  const pal = new Array(768).fill(0); pal.splice(3 * 7, 3, 200, 100, 50);
  const a = I.decode('a.pcx', pcx({ w: 2, h: 1, bpp: 8, lines: [[7, 0]], pal256: pal }));
  assert.deepStrictEqual(px(a, 0, 0), [200, 100, 50]);
  const b = I.decode('a.pcx', pcx({ w: 2, h: 1, bpp: 8, planes: 3, lines: [[10, 11, 20, 21, 30, 31]] }));
  assert.deepStrictEqual([px(b, 0, 0), px(b, 1, 0)], [[10, 20, 30], [11, 21, 31]]);
  const pal16 = new Array(48).fill(0); pal16.splice(3 * 1, 3, 255, 0, 0); // colour 1 = red
  const c = I.decode('a.pcx', pcx({ w: 8, h: 1, bpp: 1, planes: 4, pal16, lines: [[0xFF, 0, 0, 0, 0, 0, 0, 0]] })); // plane 0 all set -> colour 1
  assert.deepStrictEqual(px(c, 3, 0), [255, 0, 0]);
});

// ---- BMP
test('BMP 24 bit bottom-up with row padding, and 1 bit with palette', () => {
  const head = (w, h, bpp, dataOff, colors) => {
    const b = Buffer.alloc(54); b.write('BM'); b.writeUInt32LE(dataOff, 10); b.writeUInt32LE(40, 14);
    b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(bpp, 28); b.writeUInt32LE(colors, 46); return b;
  };
  // 1x2, rows padded to 4 bytes, bottom row first: red then blue (stored B,G,R)
  const d24 = Buffer.concat([head(1, 2, 24, 54, 0), Buffer.from([0, 0, 255, 0]), Buffer.from([255, 0, 0, 0])]);
  const a = I.decode('a.bmp', ab(d24));
  assert.deepStrictEqual([px(a, 0, 0), px(a, 0, 1)], [[0, 0, 255], [255, 0, 0]]); // top row = last stored row = blue... (R,G,B)
  const d1 = Buffer.concat([head(8, 1, 1, 62, 2), Buffer.from([0, 0, 0, 0, 255, 255, 255, 0]), Buffer.from([0b10000000, 0, 0, 0])]);
  const b = I.decode('a.bmp', ab(d1));
  assert.deepStrictEqual([px(b, 0, 0)[0], px(b, 1, 0)[0]], [255, 0]);
});

test('decode() trusts the content, rejects garbage', () => {
  assert.throws(() => I.decode('x.tif', ab([1, 2, 3, 4, 5, 6, 7, 8, 9])), /unknown picture format/);
  assert.throws(() => I.decode('x.pcx', ab([10, 5, 1, 1])), /unknown picture format/);
  assert.strictEqual(I.needsDecoder('A.TIF'), true);
  assert.strictEqual(I.needsDecoder('a.pcx'), true);
  assert.strictEqual(I.needsDecoder('a.bmp'), false);
});

// ---- real T602 sample pictures (same drawing as TIF, PCX and BMP): all decoders must agree
const dir = process.env.T602_CORPUS && path.join(process.env.T602_CORPUS, 'S602', 'T602_31');
test('real IBMPC.TIF / .PCX / .BMP decode to the same picture', { skip: !(dir && fs.existsSync(path.join(dir, 'IBMPC.TIF'))) }, () => {
  const load = n => { const b = fs.readFileSync(path.join(dir, n)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const [t, p, b] = ['IBMPC.TIF', 'IBMPC.PCX', 'IBMPC.BMP'].map(n => I.decode(n, load(n)));
  for (const i of [t, p, b]) assert.deepStrictEqual([i.width, i.height], [160, 105]);
  assert.deepStrictEqual(Buffer.from(t.rgba), Buffer.from(b.rgba));
  assert.deepStrictEqual(Buffer.from(p.rgba), Buffer.from(b.rgba));
  let dark = 0; for (let k = 0; k < b.rgba.length; k += 4) if (b.rgba[k] < 128) dark++;
  assert.ok(dark > 3000 && dark < 9000, 'a drawing, not a blank or inverted picture');
});

// ---- CCITT fax TIFF. Fixtures are synthetic pictures (text-like shapes, a circle, noise, a 2700 px wide row that needs the
// 1792..2560 make-up codes) written by libtiff (via Pillow / ImageMagick), so the decoder is checked against an encoder that
// is not ours. Expected result: test/fixtures/ccitt/<name>.p4 (PBM, 1 = ink).
const CC = path.join(__dirname, 'fixtures', 'ccitt');
function readP4(name) {
  const b = fs.readFileSync(path.join(CC, name + '.p4'));
  let i = 0, nl = 0;
  while (nl < 2) if (b[i++] === 10) nl++;
  const [w, h] = b.subarray(0, i).toString().split('\n')[1].split(' ').map(Number);
  return { w, h, data: b.subarray(i) };
}
function inkMismatches(img, ex, invert = false) {
  let bad = 0;
  for (let y = 0; y < ex.h; y++) for (let x = 0; x < ex.w; x++) {
    const e = (ex.data[y * ((ex.w + 7) >> 3) + (x >> 3)] >> (7 - (x & 7))) & 1;
    const ink = img.rgba[(y * img.width + x) * 4] < 128 ? 1 : 0;
    if ((invert ? 1 - ink : ink) !== e) bad++;
  }
  return bad;
}
const toAB = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const CCITT_FILES = {
  small_group4: 'small', small_group3: 'small', small_tiff_ccitt: 'small', small_im_faxlsb: 'small', small_im_g4lsb: 'small',
  small_g3t4_1: 'small', small_g3t4_5: 'small', small_im_faxstrips: 'small', wide_group4: 'wide', wide_group3: 'wide',
  noise_group4: 'noise', noise_group3: 'noise',
};
for (const [file, ref] of Object.entries(CCITT_FILES)) {
  test('CCITT TIFF ' + file + ' decodes exactly', () => {
    const img = I.decodeTiff(toAB(fs.readFileSync(path.join(CC, file + '.tif'))));
    const ex = readP4(ref);
    assert.deepStrictEqual([img.width, img.height], [ex.w, ex.h]);
    assert.strictEqual(inkMismatches(img, ex), 0);
  });
}

test('CCITT: PhotometricInterpretation WhiteIsZero turns the picture around', () => {
  const buf = Buffer.from(fs.readFileSync(path.join(CC, 'small_group4.tif')));
  const le = buf[0] === 0x49;
  const n = buf.readUInt16LE(buf.readUInt32LE(4));
  let patched = false;
  for (let i = 0; i < n; i++) {
    const e = buf.readUInt32LE(4) + 2 + i * 12;
    if (buf.readUInt16LE(e) === 262) { buf.writeUInt16LE(0, e + 8); patched = true; }
  }
  assert.ok(le && patched);
  const img = I.decodeTiff(toAB(buf));
  assert.strictEqual(inkMismatches(img, readP4('small'), true), 0);
});

test('CCITT tables are prefix free and complete up to the EOL prefix', () => {
  for (const m of Object.values(I.CCITT_TABLES)) {
    const codes = [...m.keys()].map(k => (k % 8192).toString(2).padStart(Math.floor(k / 8192), '0'));
    assert.strictEqual(codes.length, 104);
    for (const a of codes) for (const b of codes) if (a !== b) assert.ok(!b.startsWith(a), a + ' is a prefix of ' + b);
    const kraft = codes.reduce((s, c) => s + 2 ** -c.length, 0);
    assert.ok(Math.abs(kraft - (1 - 2 ** -8)) < 1e-12); // only 00000000... (EOL) is missing
  }
});

test('CCITT: damaged or truncated data is reported, not drawn wrong', () => {
  const buf = fs.readFileSync(path.join(CC, 'small_group4.tif'));
  assert.throws(() => I.decodeTiff(toAB(buf.subarray(0, 200))));
});

// ---- GIF, TGA, DCX and compressed / OS/2 BMP: the same picture in other formats must give exactly the same pixels (truth: ImageMagick's q.png)
{
  const { T602Png } = require('../602png.js');
  const dir = path.join(__dirname, 'fixtures', 'pictures');
  const load = n => new Uint8Array(fs.readFileSync(path.join(dir, n))).buffer;
  const truth = n => T602Png.decode(fs.readFileSync(path.join(dir, n)));
  const same = (name, truthName) => test(`pictures: ${name} decodes to exactly ${truthName}`, () => {
    const got = I.decode(name, load(name)), want = truth(truthName);
    assert.strictEqual(got.width, want.width); assert.strictEqual(got.height, want.height);
    for (let i = 0; i < want.rgba.length; i += 4) if (got.rgba[i] !== want.rgba[i] || got.rgba[i + 1] !== want.rgba[i + 1] || got.rgba[i + 2] !== want.rgba[i + 2]) assert.fail(`pixel ${(i / 4) % want.width},${Math.floor(i / 4 / want.width)} of ${name}`);
  });
  for (const n of ['q.gif', 'q_interlaced.gif', 'q.tga', 'q_rle.tga', 'q_cmap.tga', 'q_rle8.bmp', 'q_os2.bmp', 'q.dcx']) same(n, 'q.png');
  same('q_gray.tga', 'qgray.png');
  // WPG (level 1, written by ImageMagick) and Deflate TIFF (written by libtiff): the same pixels
  same('q.wpg', 'q.png'); same('q1.wpg', 'q1.png');
  same('q8_zip.tif', 'qgray.png'); same('q_zip.tif', 'q.png'); same('q_zip_pred.tif', 'q.png'); same('q1_zip.tif', 'q1.png');
  test('pictures: TIFF compression 32946 (the old tag of Deflate) is read like 8', () => {
    const b = new Uint8Array(fs.readFileSync(path.join(dir, 'q_zip.tif')));
    const le = b[0] === 0x49, v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const ifd = v.getUint32(4, le); let patched = 0;
    for (let i = 0, n = v.getUint16(ifd, le); i < n; i++) { const e = ifd + 2 + i * 12; if (v.getUint16(e, le) === 259) { v.setUint16(e + 8, 32946, le); patched++; } }
    assert.strictEqual(patched, 1);
    const got = I.decode('x.tif', b.buffer), want = truth('q.png');
    assert.deepStrictEqual(Array.from(got.rgba), Array.from(want.rgba).map((x, i) => i % 4 === 3 ? 255 : x));
  });
  test('pictures as Text602 reads them: the palette of a 1 bit BMP is ignored (bit 1 is white); a 1 bit PCX is always read that way (measured in Text602 3.1)', () => {
    const want = truth('q1.png'), inv = Array.from(want.rgba).map((x, i) => i % 4 === 3 ? 255 : 255 - x);
    const px = img => Array.from(img.rgba);
    // the same BMP with the two palette entries swapped: honoured normally, ignored the way Text602 does it
    const bmp = new Uint8Array(fs.readFileSync(path.join(dir, 'q1.bmp')));
    for (let i = 0; i < 4; i++) { const t = bmp[54 + i]; bmp[54 + i] = bmp[58 + i]; bmp[58 + i] = t; }
    assert.deepStrictEqual(px(I.decode('x.bmp', bmp.buffer)), inv, 'the palette is used');
    assert.deepStrictEqual(px(I.decode('x.bmp', bmp.buffer, { t602: true })), Array.from(want.rgba), 'bit 1 stays white');
    // a PCX ignores its palette always: swapping it changes nothing
    const pcx = new Uint8Array(fs.readFileSync(path.join(dir, 'q1.pcx'))), plain = px(I.decode('q1.pcx', pcx.buffer.slice(pcx.byteOffset, pcx.byteOffset + pcx.length)));
    for (let i = 0; i < 3; i++) { const t = pcx[16 + i]; pcx[16 + i] = pcx[19 + i]; pcx[19 + i] = t; }
    assert.deepStrictEqual(px(I.decode('q1.pcx', pcx.buffer.slice(pcx.byteOffset, pcx.byteOffset + pcx.length), { t602: true })), plain);
    // a DCX (PCX pages behind a table) ignores the palette of its page the same way (printed by Text602 from two DCX files that differ only in it: the same picture)
    const dcx = new Uint8Array(fs.readFileSync(path.join(dir, 'q1.dcx')));
    const at = dcx[4] | dcx[5] << 8;                      // offset of the first page, its PCX header palette starts 16 bytes in
    const dcxPlain = px(I.decode('q1.dcx', dcx.buffer.slice(dcx.byteOffset, dcx.byteOffset + dcx.length)));
    for (let i = 0; i < 3; i++) { const t = dcx[at + 16 + i]; dcx[at + 16 + i] = dcx[at + 19 + i]; dcx[at + 19 + i] = t; }
    assert.deepStrictEqual(px(I.decode('q1.dcx', dcx.buffer.slice(dcx.byteOffset, dcx.byteOffset + dcx.length))), dcxPlain);
    // other formats are not changed by the flag
    assert.deepStrictEqual(px(I.decode('q1_g4.tif', load('q1_g4.tif'), { t602: true })), Array.from(want.rgba));
    assert.deepStrictEqual(px(I.decode('q.gif', load('q.gif'), { t602: true })), px(I.decode('q.gif', load('q.gif'))));
  });
  test('pictures: a WPG with a repeated scanline (0x80 n) and a damaged WPG', () => {
    // 8 x 3, 1 bit: rows ff 00 ff, the middle row is the first one repeated
    const rec = (t, data) => [t, data.length, ...data];
    const bitmap = [8, 0, 3, 0, 1, 0, 75, 0, 75, 0, 1, 0xff, 0x80, 1, 1, 0x00];
    const file = Uint8Array.from([0xFF, 0x57, 0x50, 0x43, 16, 0, 0, 0, 1, 0x16, 1, 0, 0, 0, 0, 0, ...rec(0x0F, [1, 0, 8, 0, 3, 0]), ...rec(0x0B, bitmap), 0x10, 0]);
    const img = I.decode('a.wpg', file.buffer);
    const rows = [0, 1, 2].map(y => img.rgba[y * 8 * 4]);
    assert.deepStrictEqual(rows, [255, 255, 0], 'rows: white, white (repeat), black');
    for (const cut of [5, 17, 30, file.length - 3]) assert.throws(() => I.decode('a.wpg', file.slice(0, cut).buffer), e => e.constructor === Error, 'cut at ' + cut);
  });
  test('pictures: Deflate (inflate) gives back what zlib made, in stored, fixed and dynamic blocks', () => {
    const zlib = require('zlib');
    let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const samples = [Buffer.alloc(0), Buffer.from('a'), Buffer.alloc(70000, 7), Buffer.from('abcabcabcabcabcabc'.repeat(500)),
      Buffer.from(Array.from({ length: 5000 }, () => Math.floor(rnd() * 256))), Buffer.from(Array.from({ length: 30000 }, () => Math.floor(rnd() * 4)))];
    for (const s of samples) for (const opt of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: zlib.constants.Z_FIXED }, { level: 6, windowBits: 9 }]) {
      const z = zlib.deflateSync(s, opt);
      assert.deepStrictEqual(Buffer.from(I.inflate(z, s.length + 10)), s, s.length + ' bytes, ' + JSON.stringify(opt));
      assert.deepStrictEqual(Buffer.from(I.inflate(zlib.deflateRawSync(s, opt), s.length + 10)), s, 'raw ' + s.length);
    }
    const z = zlib.deflateSync(Buffer.alloc(1000, 1));
    assert.strictEqual(I.inflate(z, 10).length, 10, 'cut at maxOut');
    assert.throws(() => I.inflate(z.subarray(0, 8), 1000), /truncated|damaged/);
    for (let i = 0; i < 300; i++) { const bad = Buffer.from(z); bad[2 + (i % (bad.length - 2))] ^= 1 << (i % 8); try { I.inflate(bad, 1000); } catch (e) { assert.strictEqual(e.constructor, Error); } }
  });
  // hand made RLE with absolute runs (padded to a word), delta moves and the end markers; truth = ImageMagick's decoding (skipped pixels are palette 0, white)
  same('q_rle8_abs.bmp', 'q_rle8_abs_truth.png');
  same('q_rle4_abs.bmp', 'q_rle4_abs_truth.png');
  same('q_rle4.bmp', 'q16.png');
  test('pictures: TGA is found by its name only (it has no signature); a damaged GIF or DCX is refused with a message', () => {
    assert.throws(() => I.decode('x.bin', load('q.tga')), /unknown picture format/);
    assert.throws(() => I.decode('x.gif', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x2C]).buffer), /./);
    assert.throws(() => I.decode('x.dcx', new Uint8Array([0xB1, 0x68, 0xDE, 0x3A, 0, 0, 0, 0]).buffer), /empty DCX/);
    assert.ok(I.needsDecoder('A.TGA') && I.needsDecoder('b.dcx') && !I.needsDecoder('c.gif'));
  });
}

// ---- which pictures the original Text602 3.1 shows (measured in its editor, docs/FORMAT.md): 1 bit pictures only
{
  const dir = path.join(__dirname, 'fixtures', 'pictures');
  const why = n => I.t602Shows(n, new Uint8Array(fs.readFileSync(path.join(dir, n))).buffer);
  test('Text602 verdict: 1 bit BMP, PCX, DCX and TIFF (G4) are shown', () => {
    for (const n of ['q1.bmp', 'q1.pcx', 'q1.dcx', 'q1_g4.tif', 'q1.wpg']) assert.strictEqual(why(n), null, n);
  });
  test('Text602 verdict: colour, GIF, TGA, PNG, Deflate TIFF and deep TIFF are not shown, with a reason', () => {
    for (const n of ['q.dcx', 'q_rle8.bmp', 'q_os2.bmp', 'q.tga', 'q.gif', 'q.png', 'q1_zip.tif', 'q8.tif']) assert.match(why(n) || '', /Text602/, n);
    assert.match(why('q.dcx'), /colour/); assert.match(why('q.wpg'), /colour/); assert.match(why('q.gif'), /GIF/); assert.match(why('q1_zip.tif'), /black rectangle/); assert.match(why('q8.tif'), /1 bit/);
  });
}

// ---- damaged pictures: found by fuzzing (random byte changes, truncation); every one must end quickly with an ordinary error or a picture
{
  const fx = n => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'pictures', n))).buffer;
  test('damaged pictures: a GIF whose LZW codes loop is refused (it used to hang), a cut-off file gives a clear message', () => {
    const t = Date.now();
    assert.throws(() => I.decode('x.gif', fx('bad_lzw_loop.gif')), /corrupt GIF/);
    for (const n of ['q.tga', 'q1_g4.tif', 'q8.tif', 'q_rle8.bmp', 'q1.bmp', 'q1.pcx', 'q.dcx']) {
      const whole = new Uint8Array(fx(n));
      for (const cut of [4, 11, 30, 60, Math.floor(whole.length / 2)]) {
        try { I.decode(n, whole.slice(0, cut).buffer); } catch (e) { assert.strictEqual(e.constructor, Error, n + ' cut at ' + cut + ': ' + e.constructor.name); }
      }
    }
    assert.ok(Date.now() - t < 3000, 'all quick');
  });
  test('damaged pictures: a size in the header that does not fit the data is refused before anything big is allocated', () => {
    const t = Date.now();
    const set = (n, offs, bytes) => { const b = new Uint8Array(fx(n)).slice(); offs.forEach((o, i) => { b[o] = bytes[i]; }); return b.buffer; };
    assert.throws(() => I.decode('x.bmp', set('q1.bmp', [18, 19, 20, 21, 22, 23, 24, 25], [0xFF, 0x1F, 0, 0, 0xFF, 0x1F, 0, 0])), /BMP/);      // 8191 x 8191
    assert.throws(() => I.decode('x.pcx', set('q1.pcx', [8, 9, 10, 11], [0xFF, 0x1F, 0xFF, 0x1F])), /PCX|picture size/);
    assert.throws(() => I.decode('x.tga', set('q.tga', [12, 13, 14, 15], [0xFF, 0x1F, 0xFF, 0x1F])), /TGA|picture size/);
    assert.ok(Date.now() - t < 1000, 'quick');
  });
}
