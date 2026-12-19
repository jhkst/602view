// Decoders for the picture formats Text602 (.PI) uses: TIFF, PCX and BMP, and for GIF, TGA and DCX (which Text602 took through its converter CNV602).
// Every decoder returns { width, height, rgba: Uint8ClampedArray } (width*height*4) or throws an Error.
// No dependencies; toBlobUrl() needs a browser (canvas).
const T602Images = (function () {
    'use strict';

    function fail(msg) { throw new Error(msg); }

    // ---------------------------------------------------------------- helpers
    function newImage(width, height) {
        if (!(width > 0 && height > 0) || width * height > 64e6) fail('bad picture size ' + width + 'x' + height);
        const rgba = new Uint8ClampedArray(width * height * 4);
        rgba.fill(255);
        return { width, height, rgba };
    }
    function put(img, x, y, r, g, b) {
        const o = (y * img.width + x) * 4;
        img.rgba[o] = r; img.rgba[o + 1] = g; img.rgba[o + 2] = b; img.rgba[o + 3] = 255;
    }

    // ---------------------------------------------------------------- PCX
    // ZSoft PCX v5: RLE, 1/2/4/8 bit per plane, 1-4 planes, 16 colour header palette or a 256 colour palette at the end.
    function decodePcx(buf) {
        const d = new Uint8Array(buf);
        if (d.length < 128 || d[0] !== 10) fail('not a PCX file');
        const bpp = d[3], planes = d[65];
        const w = (d[8] | d[9] << 8) - (d[4] | d[5] << 8) + 1;
        const h = (d[10] | d[11] << 8) - (d[6] | d[7] << 8) + 1;
        const bpl = d[66] | d[67] << 8; // bytes per plane per scan line
        if (d[2] !== 1) fail('unsupported PCX encoding');
        if (![1, 2, 4, 8].includes(bpp) || planes < 1 || planes > 4) fail('unsupported PCX format');
        // a damaged header must not make us allocate and walk hundreds of MB: one byte of data gives at most 63 bytes of a scan line
        if (!(w > 0 && h > 0) || bpl * planes * h > 63 * d.length) fail('damaged PCX file (the size does not fit the data)');
        const img = newImage(w, h);
        // palette
        let pal = null;
        if (bpp === 8 && planes === 1) {
            if (d.length >= 769 && d[d.length - 769] === 12) pal = d.subarray(d.length - 768);
            else pal = null; // grey
        } else if (bpp * planes <= 4) {
            pal = d.subarray(16, 64);
        }
        // RLE decode all scan lines
        const lineLen = bpl * planes;
        const raw = new Uint8Array(lineLen * h);
        let ip = 128, op = 0;
        const end = (bpp === 8 && planes === 1 && d.length >= 769 && d[d.length - 769] === 12) ? d.length - 769 : d.length;
        while (op < raw.length && ip < end) {
            let b = d[ip++];
            let run = 1;
            if ((b & 0xC0) === 0xC0) { run = b & 0x3F; b = d[ip++]; }
            for (let i = 0; i < run && op < raw.length; i++) raw[op++] = b;
        }
        const mono = bpp === 1 && planes === 1;
        for (let y = 0; y < h; y++) {
            const line = raw.subarray(y * lineLen, (y + 1) * lineLen);
            for (let x = 0; x < w; x++) {
                if (planes === 3 && bpp === 8) { put(img, x, y, line[x], line[bpl + x], line[2 * bpl + x]); continue; }
                // palette index from the bit planes
                let idx = 0;
                for (let p = 0; p < planes; p++) {
                    const bit = x * bpp;
                    const byte = line[p * bpl + (bit >> 3)];
                    const v = bpp === 8 ? byte : (byte >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
                    idx |= v << (p * bpp);
                }
                if (mono) { const c = idx ? 255 : 0; put(img, x, y, c, c, c); }       // the header palette is ignored, as Text602 does
                else if (pal) put(img, x, y, pal[idx * 3], pal[idx * 3 + 1], pal[idx * 3 + 2]);
                else put(img, x, y, idx, idx, idx);
            }
        }
        return img;
    }

    // ---------------------------------------------------------------- BMP
    // Windows BMP: 1/4/8/16/24/32 bit, uncompressed, RLE8, RLE4 and bit fields; headers of 12 (OS/2), 40, 108 and 124 bytes.
    function decodeBmp(buf, opts) {
        const d = new Uint8Array(buf);
        const v = new DataView(buf instanceof ArrayBuffer ? buf : d.buffer, d.byteOffset, d.byteLength);
        if (d.length < 26 || d[0] !== 0x42 || d[1] !== 0x4D) fail('not a BMP file');
        const dataOff = v.getUint32(10, true), hdr = v.getUint32(14, true);
        let w, h, bpp, comp = 0, entry = 4;
        if (hdr === 12) { w = v.getUint16(18, true); h = v.getUint16(20, true); bpp = v.getUint16(24, true); entry = 3; }
        else if (hdr >= 40) { w = v.getInt32(18, true); h = v.getInt32(22, true); bpp = v.getUint16(28, true); comp = v.getUint32(30, true); }
        else fail('unsupported BMP header');
        const topDown = h < 0; h = Math.abs(h);
        if (![1, 4, 8, 16, 24, 32].includes(bpp)) fail('unsupported BMP depth');
        if (![0, 1, 2, 3].includes(comp) || (comp === 1 && bpp !== 8) || (comp === 2 && bpp !== 4) || (comp === 3 && bpp < 16)) fail('unsupported BMP compression ' + comp);
        // sizes that do not fit the data (damaged header): refused before anything is allocated. An RLE pair gives at most 255 pixels.
        if (comp === 1 || comp === 2) { if (Math.abs(w) * h > d.length * 510) fail('damaged BMP file (the size does not fit the data)'); }
        else if (dataOff + (((Math.abs(w) * bpp + 31) >> 5) << 2) * (h - 1) + ((Math.abs(w) * bpp + 7) >> 3) > d.length) fail('truncated BMP file');
        const img = newImage(w, h);
        const palOff = 14 + hdr;
        const pal = opts && opts.t602 && bpp === 1 ? (i => i ? [255, 255, 255] : [0, 0, 0])
            : i => { const o = palOff + i * entry; return o + 2 < d.length ? [d[o + 2], d[o + 1], d[o]] : [0, 0, 0]; };
        const rowOf = y => topDown ? y : h - 1 - y;
        if (comp === 1 || comp === 2) {                                    // run length: indices, bottom up
            const idx = new Uint8Array(w * h).fill(0);
            let p = dataOff, x = 0, y = 0;
            while (p + 1 < d.length && y < h) {
                const n = d[p++], c = d[p++];
                if (n > 0) {
                    for (let i = 0; i < n && x < w; i++) idx[rowOf(y) * w + x++] = comp === 1 ? c : (i & 1 ? c & 15 : c >> 4);
                } else if (c === 0) { x = 0; y++; }
                else if (c === 1) break;
                else if (c === 2) { x += d[p++]; y += d[p++]; }
                else {
                    for (let i = 0; i < c; i++) {
                        const val = comp === 1 ? d[p + i] : (i & 1 ? d[p + (i >> 1)] & 15 : d[p + (i >> 1)] >> 4);
                        if (x < w) idx[rowOf(y) * w + x] = val; x++;
                    }
                    const bytes = comp === 1 ? c : (c + 1) >> 1;
                    p += bytes + (bytes & 1);
                }
            }
            for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const c = pal(idx[yy * w + xx]); put(img, xx, yy, c[0], c[1], c[2]); }
            return img;
        }
        const stride = ((w * bpp + 31) >> 5) << 2;
        let masks = null;
        if (comp === 3) {
            masks = [v.getUint32(14 + hdr, true), v.getUint32(18 + hdr, true), v.getUint32(22 + hdr, true)];
            if (hdr >= 56) masks = [v.getUint32(54, true), v.getUint32(58, true), v.getUint32(62, true)];
        } else if (bpp === 16) masks = [0x7C00, 0x03E0, 0x001F];
        const field = (val, mask) => { if (!mask) return 0; let sh = 0; while (!((mask >> sh) & 1)) sh++; const max = mask >>> sh; return Math.round(((val & mask) >>> sh) * 255 / max); };
        for (let y = 0; y < h; y++) {
            const row = dataOff + rowOf(y) * stride;
            for (let x = 0; x < w; x++) {
                if (bpp === 24 || (bpp === 32 && !masks)) {
                    const o = row + x * (bpp >> 3);
                    put(img, x, y, d[o + 2], d[o + 1], d[o]);
                } else if (bpp >= 16) {
                    const o = row + x * (bpp >> 3), val = bpp === 16 ? d[o] | d[o + 1] << 8 : (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
                    put(img, x, y, field(val, masks[0]), field(val, masks[1]), field(val, masks[2]));
                } else {
                    const bit = x * bpp;
                    const idx = (d[row + (bit >> 3)] >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
                    const c = pal(idx);
                    put(img, x, y, c[0], c[1], c[2]);
                }
            }
        }
        return img;
    }

    // ---------------------------------------------------------------- GIF
    // GIF87a / GIF89a, the first image, interlaced or not; a transparent colour stays white (paper).
    function decodeGif(buf) {
        const d = new Uint8Array(buf);
        const sig = String.fromCharCode(d[0], d[1], d[2], d[3], d[4], d[5]);
        if (sig !== 'GIF87a' && sig !== 'GIF89a') fail('not a GIF file');
        const W = d[6] | d[7] << 8, H = d[8] | d[9] << 8, flags = d[10];
        let p = 13, gct = null, trans = -1;
        if (flags & 0x80) { const n = 2 << (flags & 7); gct = d.subarray(p, p + 3 * n); p += 3 * n; }
        const img = newImage(W, H);
        const skipBlocks = () => { let n; while (p < d.length && (n = d[p++])) p += n; };
        while (p < d.length) {
            const b = d[p++];
            if (b === 0x21) {
                const label = d[p++];
                if (label === 0xF9 && d[p] >= 4) trans = (d[p + 1] & 1) ? d[p + 4] : -1;
                skipBlocks();
            } else if (b === 0x2C) {
                const left = d[p] | d[p + 1] << 8, top = d[p + 2] | d[p + 3] << 8, w = d[p + 4] | d[p + 5] << 8, h = d[p + 6] | d[p + 7] << 8, pk = d[p + 8];
                p += 9;
                let pal = gct;
                if (pk & 0x80) { const n = 2 << (pk & 7); pal = d.subarray(p, p + 3 * n); p += 3 * n; }
                if (!pal) fail('GIF without a palette');
                const minCode = d[p++];
                if (minCode < 2 || minCode > 11) fail('bad GIF');
                const data = []; let n;
                while (p < d.length && (n = d[p++])) { for (let i = 0; i < n; i++) data.push(d[p + i]); p += n; }
                // LZW, codes packed from the least significant bit
                const clear = 1 << minCode, eoi = clear + 1, out = new Uint8Array(w * h);
                const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
                let size = minCode + 1, next = eoi + 1, prev = -1, bits = 0, acc = 0, di = 0, o = 0, first = 0;
                while (o < out.length) {
                    while (bits < size && di < data.length) { acc |= data[di++] << bits; bits += 8; }
                    if (bits < size) break;
                    const code = acc & ((1 << size) - 1); acc >>>= size; bits -= size;
                    if (code === clear) { size = minCode + 1; next = eoi + 1; prev = -1; continue; }
                    if (code === eoi) break;
                    let c = code, sp = 0;
                    if (prev === -1) { if (code >= clear) break; out[o++] = code; prev = code; first = code; continue; }
                    if (code > next) fail('corrupt GIF data');              // a code beyond the next free table entry cannot be decoded (and would make a loop)
                    if (code === next) { stack[sp++] = first; c = prev; }
                    while (c >= clear) { if (sp > 4095) fail('corrupt GIF data'); stack[sp++] = suffix[c]; c = prefix[c]; }
                    first = c; stack[sp++] = c;
                    while (sp > 0 && o < out.length) out[o++] = stack[--sp];
                    if (next < 4096) { prefix[next] = prev; suffix[next] = first; next++; if (next === (1 << size) && size < 12) size++; }
                    prev = code;
                }
                const rows = [];                                       // row order of an interlaced image
                if (pk & 0x40) { for (const [s0, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s0; y < h; y += st) rows.push(y); } else for (let y = 0; y < h; y++) rows.push(y);
                for (let i = 0; i < h; i++) for (let x = 0; x < w; x++) {
                    const ci = out[i * w + x];
                    if (ci === trans || left + x >= W || top + rows[i] >= H) continue;
                    put(img, left + x, top + rows[i], pal[ci * 3] || 0, pal[ci * 3 + 1] || 0, pal[ci * 3 + 2] || 0);
                }
                return img;
            } else if (b === 0x3B) break;
            else fail('bad GIF');
        }
        fail('GIF without an image');
    }

    // ---------------------------------------------------------------- TGA
    // Truevision TGA: colour mapped (1, 9), true colour (2, 10) and grey (3, 11), RLE or not, 8/15/16/24/32 bit, any origin. (No magic number: found by name.)
    function decodeTga(buf) {
        const d = new Uint8Array(buf);
        if (d.length < 18) fail('not a TGA file');
        const idLen = d[0], cmType = d[1], type = d[2], cmFirst = d[3] | d[4] << 8, cmLen = d[5] | d[6] << 8, cmBits = d[7];
        const w = d[12] | d[13] << 8, h = d[14] | d[15] << 8, bpp = d[16], desc = d[17];
        if (![1, 2, 3, 9, 10, 11].includes(type)) fail('unsupported TGA type ' + type);
        if (![8, 15, 16, 24, 32].includes(bpp)) fail('unsupported TGA depth');
        const pix = (bpp + 7) >> 3, rle = type >= 9;
        let p = 18 + idLen;
        let cmap = null;
        if ((type === 1 || type === 9) && cmType !== 1) fail('TGA without a colour map');
        if (cmType === 1) {
            const e = (cmBits + 7) >> 3; cmap = [];
            for (let i = 0; i < cmLen; i++, p += e) cmap.push(colour(d, p, cmBits));
        }
        if (rle ? w * h > d.length * 128 : w * h * pix > d.length) fail('damaged TGA file (the size does not fit the data)');
        const img = newImage(w, h);
        const raw = new Uint8Array(w * h * pix);
        if (!rle) raw.set(d.subarray(p, p + raw.length));
        else {
            let o = 0;
            while (o < raw.length && p < d.length) {
                const hd = d[p++], n = (hd & 127) + 1;
                if (hd & 128) { for (let i = 0; i < n && o < raw.length; i++) for (let k = 0; k < pix; k++) raw[o++] = d[p + k]; p += pix; }
                else for (let i = 0; i < n * pix && o < raw.length; i++) raw[o++] = d[p++];
            }
        }
        const topLeft = !!(desc & 0x20), rightLeft = !!(desc & 0x10);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const o = (y * w + x) * pix, c = type === 1 || type === 9 ? (cmap[(pix === 1 ? raw[o] : raw[o] | raw[o + 1] << 8) - cmFirst] || [0, 0, 0, 255])
                : type === 3 || type === 11 ? (pix === 1 ? [raw[o], raw[o], raw[o], 255] : [raw[o], raw[o], raw[o], raw[o + 1]]) : colour(raw, o, bpp);
            const a = c[3] / 255, X = rightLeft ? w - 1 - x : x, Y = topLeft ? y : h - 1 - y;
            put(img, X, Y, Math.round(c[0] * a + 255 * (1 - a)), Math.round(c[1] * a + 255 * (1 - a)), Math.round(c[2] * a + 255 * (1 - a)));
        }
        return img;
        function colour(a, o, bits) {                                    // one pixel of 15/16/24/32 bit -> [r, g, b, alpha]
            if (bits === 24) return [a[o + 2], a[o + 1], a[o], 255];
            if (bits === 32) return [a[o + 2], a[o + 1], a[o], a[o + 3]];
            const v = a[o] | a[o + 1] << 8;
            return [((v >> 10) & 31) * 255 / 31 | 0, ((v >> 5) & 31) * 255 / 31 | 0, (v & 31) * 255 / 31 | 0, 255];
        }
    }

    // ---------------------------------------------------------------- DCX
    // A DCX file is a list of PCX pictures; the first one is shown.
    function decodeDcx(buf) {
        const d = new Uint8Array(buf);
        if (d.length < 8 || d[0] !== 0xB1 || d[1] !== 0x68 || d[2] !== 0xDE || d[3] !== 0x3A) fail('not a DCX file');
        const off = (d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24) >>> 0;
        if (!off || off >= d.length) fail('empty DCX file');
        return decodePcx(d.slice(off).buffer);
    }

    // ---------------------------------------------------------------- Deflate (RFC 1951, with the zlib wrapper of RFC 1950 when it is there)
    // For TIFF compression 8 and 32946. The output is cut at maxOut bytes (a strip never needs more); a damaged stream is an error.
    const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    function huffman(lengths) {                      // canonical code, as in zlib's puff: counts per length and the symbols in code order
        const count = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
        for (const l of lengths) count[l]++;
        const offs = new Uint16Array(16);
        for (let l = 1; l < 15; l++) offs[l + 1] = offs[l] + count[l];
        for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbol[offs[lengths[s]]++] = s;
        return { count, symbol };
    }
    let FIXED = null;
    function inflate(src, maxOut) {
        let p = 0, buf = 0, have = 0;
        if (src.length >= 2 && (src[0] & 15) === 8 && ((src[0] << 8 | src[1]) % 31) === 0 && !(src[1] & 32)) p = 2;      // zlib header
        const out = new Uint8Array(maxOut);
        let o = 0;
        const bits = n => {
            while (have < n) { if (p >= src.length) fail('truncated Deflate data'); buf |= src[p++] << have; have += 8; }
            const v = buf & ((1 << n) - 1);
            buf >>>= n; have -= n;
            return v;
        };
        const decode = h => {
            let code = 0, first = 0, index = 0;
            for (let len = 1; len <= 15; len++) {
                code |= bits(1);
                const c = h.count[len];
                if (code - c < first) return h.symbol[index + (code - first)];
                index += c; first = (first + c) << 1; code <<= 1;
            }
            return fail('damaged Deflate data (bad code)');
        };
        for (let last = 0; !last && o < maxOut;) {
            last = bits(1);
            const type = bits(2);
            if (type === 0) {                                    // stored
                buf = 0; have = 0;
                if (p + 4 > src.length) fail('truncated Deflate data');
                const len = src[p] | src[p + 1] << 8;
                if ((len ^ 0xFFFF) !== (src[p + 2] | src[p + 3] << 8)) fail('damaged Deflate data (stored block)');
                p += 4;
                if (p + len > src.length) fail('truncated Deflate data');
                const n = Math.min(len, maxOut - o);
                out.set(src.subarray(p, p + n), o); o += n; p += len;
                continue;
            }
            let lit, dist;
            if (type === 1) {
                if (!FIXED) {
                    const l = new Uint8Array(288);
                    l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
                    FIXED = { lit: huffman(l), dist: huffman(new Uint8Array(30).fill(5)) };
                }
                lit = FIXED.lit; dist = FIXED.dist;
            } else if (type === 2) {
                const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
                if (nlen > 286 || ndist > 30) fail('damaged Deflate data (too many codes)');
                const cl = new Uint8Array(19);
                for (let i = 0; i < ncode; i++) cl[CLORDER[i]] = bits(3);
                const ch = huffman(cl);
                const lengths = new Uint8Array(nlen + ndist);
                for (let i = 0; i < nlen + ndist;) {
                    const sym = decode(ch);
                    if (sym < 16) { lengths[i++] = sym; continue; }
                    let rep, val = 0;
                    if (sym === 16) { if (!i) fail('damaged Deflate data (repeat)'); val = lengths[i - 1]; rep = 3 + bits(2); }
                    else if (sym === 17) rep = 3 + bits(3);
                    else rep = 11 + bits(7);
                    if (i + rep > nlen + ndist) fail('damaged Deflate data (repeat)');
                    while (rep--) lengths[i++] = val;
                }
                lit = huffman(lengths.subarray(0, nlen)); dist = huffman(lengths.subarray(nlen));
            } else fail('damaged Deflate data (block type)');
            for (;;) {
                const sym = decode(lit);
                if (sym < 256) { if (o >= maxOut) return out; out[o++] = sym; continue; }
                if (sym === 256) break;
                const s = sym - 257;
                if (s >= 29) fail('damaged Deflate data (length code)');
                const len = LBASE[s] + bits(LEXT[s]);
                const ds = decode(dist);
                if (ds >= 30) fail('damaged Deflate data (distance code)');
                const dd = DBASE[ds] + bits(DEXT[ds]);
                if (dd > o) fail('damaged Deflate data (distance too far back)');
                for (let i = 0; i < len; i++) { if (o >= maxOut) return out; out[o] = out[o - dd]; o++; }
            }
        }
        return out.subarray(0, o);
    }

    // ---------------------------------------------------------------- WPG (WordPerfect Graphics, level 1)
    // Raster pictures only: record 0x0F (start), 0x0E (colour map), 0x0B (bitmap type 1: width, height, depth 1/2/4/8, RLE). Vector records are not drawn.
    function decodeWpg(buf) {
        const d = new Uint8Array(buf);
        if (d.length < 16 || d[0] !== 0xFF || d[1] !== 0x57 || d[2] !== 0x50 || d[3] !== 0x43) fail('not a WPG file');
        if (d[10] !== 1) fail('only WPG level 1 pictures are supported (this is level ' + d[10] + ')');
        const u16 = o => d[o] | d[o + 1] << 8;
        let p = (d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24) >>> 0;
        if (p < 16 || p >= d.length) fail('damaged WPG file');
        let pal = null, img = null;
        while (!img && p + 2 <= d.length) {
            const type = d[p++];
            let len = d[p++];
            if (len === 0xFF) {                                  // 0xFF: a 16 bit length follows, with the high bit set a 32 bit length (high word first)
                if (p + 2 > d.length) break;
                const w = u16(p); p += 2;
                if (w & 0x8000) { if (p + 2 > d.length) break; len = (w & 0x7FFF) * 65536 + u16(p); p += 2; } else len = w;
            }
            const end = p + len;
            if (end > d.length) fail('truncated WPG file');
            if (type === 0x0E && len >= 4) {                     // colour map: first index, count, then RGB
                const first = u16(p), n = u16(p + 2);
                pal = pal || [];
                for (let i = 0; i < n && p + 4 + i * 3 + 2 < end; i++) pal[first + i] = [d[p + 4 + i * 3], d[p + 5 + i * 3], d[p + 6 + i * 3]];
            } else if (type === 0x0B) {                          // bitmap type 1
                if (len < 10) fail('damaged WPG file');
                const w = u16(p), h = u16(p + 2), depth = u16(p + 4);
                if (![1, 2, 4, 8].includes(depth)) fail('unsupported WPG bit depth ' + depth);
                const rowBytes = (w * depth + 7) >> 3;
                img = newImage(w, h);
                if (rowBytes * h > len * 255 * 128) fail('damaged WPG file (the size does not fit the data)');
                const raw = new Uint8Array(rowBytes * h);
                let q = p + 10, x = 0, y = 0;
                while (y < h && q < end) {
                    if (x >= rowBytes) { x = 0; y++; if (y >= h) break; }
                    const c = d[q++], n = c & 0x7F;
                    if (c & 0x80) {
                        if (q >= end) break;
                        if (n) { const b = d[q++]; for (let i = 0; i < n; i++) { if (x >= rowBytes) { x = 0; y++; } if (y >= h) break; raw[y * rowBytes + x++] = b; } }
                        else {                                   // 0x80 n: the previous scanline again, n times
                            const times = d[q++];
                            if (x !== 0 || y === 0) fail('unsupported WPG line repeat');
                            for (let i = 0; i < times && y < h; i++, y++) raw.copyWithin(y * rowBytes, (y - 1) * rowBytes, y * rowBytes);
                        }
                    } else {
                        for (let i = 0; i < n && q < end; i++) { if (x >= rowBytes) { x = 0; y++; } if (y >= h) break; raw[y * rowBytes + x++] = d[q++]; }
                    }
                }
                const colour = v => pal && pal[v] ? pal[v] : (depth === 1 ? (v ? [255, 255, 255] : [0, 0, 0]) : [v * (255 / ((1 << depth) - 1)), v * (255 / ((1 << depth) - 1)), v * (255 / ((1 << depth) - 1))]);
                for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
                    const bit = xx * depth;
                    const v = depth === 8 ? raw[yy * rowBytes + xx] : (raw[yy * rowBytes + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
                    const c = colour(v);
                    put(img, xx, yy, c[0], c[1], c[2]);
                }
            } else if (type === 0x10) break;                     // end of the picture
            p = end;
        }
        if (!img) fail('no raster picture in this WPG file (vector pictures are not supported)');
        return img;
    }

    // ---------------------------------------------------------------- TIFF
    // Baseline TIFF: little/big endian, 1/4/8 bit grey or palette, 8 bit RGB, strips, compression none / PackBits / LZW /
    // CCITT (2 = modified Huffman, 3 = Group 3 1D and 2D, 4 = Group 4; FillOrder 2 too).
    function decodeTiff(buf) {
        const d = new Uint8Array(buf);
        const v = new DataView(buf instanceof ArrayBuffer ? buf : d.buffer, d.byteOffset, d.byteLength);
        if (d.length < 8) fail('not a TIFF file');
        const le = d[0] === 0x49 && d[1] === 0x49;
        if (!le && !(d[0] === 0x4D && d[1] === 0x4D)) fail('not a TIFF file');
        if (v.getUint16(2, le) !== 42) fail('not a TIFF file');
        const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
        const ifd = u32(4);
        if (ifd + 2 > d.length) fail('bad TIFF');
        const tags = {};
        const n = u16(ifd);
        if (ifd + 2 + n * 12 > d.length) fail('bad TIFF');
        const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
        const LISTS = new Set([258, 273, 279, 320]);          // the tags with many values we use (bits per sample, strip offsets and sizes, colour map); of the others the first is enough
        for (let i = 0; i < n; i++) {
            const e = ifd + 2 + i * 12;
            const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
            const size = (SIZE[type] || 1) * count;
            const at = size <= 4 ? e + 8 : u32(e + 8);
            if (at + Math.min(size, (SIZE[type] || 1)) > d.length) continue;      // the value lies outside the file (damaged): the tag is ignored
            const vals = [];
            for (let k = 0, last = LISTS.has(tag) ? Math.min(count, 70000, (d.length - at) / (SIZE[type] || 1)) : Math.min(count, 1); k < last; k++) {
                if (type === 3) vals.push(u16(at + k * 2));
                else if (type === 4) vals.push(u32(at + k * 4));
                else vals.push(d[at + k]);
            }
            tags[tag] = vals;
        }
        const one = (t, def) => (tags[t] && tags[t][0] !== undefined) ? tags[t][0] : def;
        const w = one(256), h = one(257);
        const bits = one(258, 1), comp = one(259, 1), photo = one(262, 1), spp = one(277, 1);
        const rps = one(278, h), planar = one(284, 1), fill = one(266, 1), pred = one(317, 1);
        if (!w || !h) fail('bad TIFF size');
        if (planar !== 1) fail('planar TIFF not supported');
        if (![1, 4, 8].includes(bits) || ![1, 3, 4].includes(spp)) fail('unsupported TIFF format');
        if (bits !== 8 && spp !== 1) fail('unsupported TIFF format');
        const fax = comp >= 2 && comp <= 4;
        if (!fax && ![1, 5, 8, 32773, 32946].includes(comp)) fail('unsupported TIFF compression ' + comp);
        if (fax && (bits !== 1 || spp !== 1)) fail('CCITT TIFF must be 1 bit');
        const t4 = one(292, 0);
        if (comp === 3 && (t4 & 2)) fail('CCITT uncompressed mode is not supported');
        const offs = tags[273] || [], counts = tags[279] || [];
        const rowBytes = (w * bits * spp + 7) >> 3;
        if ((comp === 1 && rowBytes * h > d.length) || (comp === 32773 && rowBytes * h > d.length * 64)) fail('damaged TIFF file (the size does not fit the data)');
        const raw = new Uint8Array(rowBytes * h);
        let rowAt = 0;
        for (let s = 0; s < offs.length && rowAt < h; s++) {
            const rows = Math.min(rps, h - rowAt);
            const want = rows * rowBytes;
            const src = d.subarray(offs[s], offs[s] + (counts[s] !== undefined ? counts[s] : d.length - offs[s]));
            let out;
            if (comp === 1) out = src.subarray(0, want);
            else if (comp === 32773) out = packBits(src, want);
            else if (comp === 8 || comp === 32946) out = inflate(src, want);
            else if (fax) out = ccitt(src, w, rows, comp, t4, fill === 2);
            else out = lzw(src, want);
            raw.set(out.subarray(0, want), rowAt * rowBytes);
            rowAt += rows;
        }
        if (pred === 2 && bits === 8) { // horizontal differencing
            for (let y = 0; y < h; y++) for (let x = spp; x < w * spp; x++) raw[y * rowBytes + x] = (raw[y * rowBytes + x] + raw[y * rowBytes + x - spp]) & 255;
        }
        const img = newImage(w, h);
        const cmap = tags[320];
        const lsbFirst = fill === 2 && !fax; // fax data is stored MSB first after decoding
        for (let y = 0; y < h; y++) {
            const row = y * rowBytes;
            for (let x = 0; x < w; x++) {
                if (spp >= 3) { put(img, x, y, raw[row + x * spp], raw[row + x * spp + 1], raw[row + x * spp + 2]); continue; }
                let val;
                if (bits === 8) val = raw[row + x];
                else {
                    const bit = x * bits;
                    const sh = lsbFirst ? (bit & 7) : 8 - bits - (bit & 7);
                    val = (raw[row + (bit >> 3)] >> sh) & ((1 << bits) - 1);
                }
                if (photo === 3 && cmap) {
                    const m = 1 << bits;
                    put(img, x, y, cmap[val] >> 8, cmap[m + val] >> 8, cmap[2 * m + val] >> 8);
                } else {
                    let g = bits === 8 ? val : Math.round(val * 255 / ((1 << bits) - 1));
                    if (photo === 0) g = 255 - g; // WhiteIsZero
                    put(img, x, y, g, g, g);
                }
            }
        }
        return img;
    }

    // ---------------------------------------------------------------- CCITT Group 3 / Group 4 (ITU-T T.4, T.6)
    // Output: rows of packed bits, MSB first, a black run = 1 bits, a white run = 0 bits (as libtiff does; the
    // PhotometricInterpretation of the file then decides which colour a 1 bit is).
    const WHITE_TERM = ['00110101', '000111', '0111', '1000', '1011', '1100', '1110', '1111', '10011', '10100', '00111', '01000',
        '001000', '000011', '110100', '110101', '101010', '101011', '0100111', '0001100', '0001000', '0010111', '0000011',
        '0000100', '0101000', '0101011', '0010011', '0100100', '0011000', '00000010', '00000011', '00011010', '00011011',
        '00010010', '00010011', '00010100', '00010101', '00010110', '00010111', '00101000', '00101001', '00101010', '00101011',
        '00101100', '00101101', '00000100', '00000101', '00001010', '00001011', '01010010', '01010011', '01010100', '01010101',
        '00100100', '00100101', '01011000', '01011001', '01011010', '01011011', '01001010', '01001011', '00110010', '00110011',
        '00110100'];
    const WHITE_MAKEUP = ['11011', '10010', '010111', '0110111', '00110110', '00110111', '01100100', '01100101', '01101000',
        '01100111', '011001100', '011001101', '011010010', '011010011', '011010100', '011010101', '011010110', '011010111',
        '011011000', '011011001', '011011010', '011011011', '010011000', '010011001', '010011010', '011000', '010011011'];
    const BLACK_TERM = ['0000110111', '010', '11', '10', '011', '0011', '0010', '00011', '000101', '000100', '0000100',
        '0000101', '0000111', '00000100', '00000111', '000011000', '0000010111', '0000011000', '0000001000', '00001100111',
        '00001101000', '00001101100', '00000110111', '00000101000', '00000010111', '00000011000', '000011001010',
        '000011001011', '000011001100', '000011001101', '000001101000', '000001101001', '000001101010', '000001101011',
        '000011010010', '000011010011', '000011010100', '000011010101', '000011010110', '000011010111', '000001101100',
        '000001101101', '000011011010', '000011011011', '000001010100', '000001010101', '000001010110', '000001010111',
        '000001100100', '000001100101', '000001010010', '000001010011', '000000100100', '000000110111', '000000111000',
        '000000100111', '000000101000', '000001011000', '000001011001', '000000101011', '000000101100', '000001011010',
        '000001100110', '000001100111'];
    const BLACK_MAKEUP = ['0000001111', '000011001000', '000011001001', '000001011011', '000000110011', '000000110100',
        '000000110101', '0000001101100', '0000001101101', '0000001001010', '0000001001011', '0000001001100', '0000001001101',
        '0000001110010', '0000001110011', '0000001110100', '0000001110101', '0000001110110', '0000001110111',
        '0000001010010', '0000001010011', '0000001010100', '0000001010101', '0000001011010', '0000001011011',
        '0000001100100', '0000001100101'];
    const EXT_MAKEUP = ['00000001000', '00000001100', '00000001101', '000000010010', '000000010011', '000000010100',
        '000000010101', '000000010110', '000000010111', '000000011100', '000000011101', '000000011110', '000000011111'];
    function codeMap(term, makeup) {
        const m = new Map();
        const add = (str, run) => m.set(str.length * 8192 + parseInt(str, 2), run);
        term.forEach((c, i) => add(c, i));
        makeup.forEach((c, i) => add(c, 64 * (i + 1)));
        EXT_MAKEUP.forEach((c, i) => add(c, 1792 + 64 * i));
        return m;
    }
    const WHITE_CODES = codeMap(WHITE_TERM, WHITE_MAKEUP);
    const BLACK_CODES = codeMap(BLACK_TERM, BLACK_MAKEUP);
    const REVERSED = (() => {
        const t = new Uint8Array(256);
        for (let i = 0; i < 256; i++) { let r = 0; for (let b = 0; b < 8; b++) if (i & (1 << b)) r |= 0x80 >> b; t[i] = r; }
        return t;
    })();

    // comp: 2 = modified Huffman (rows byte aligned, no EOL), 3 = Group 3 (EOL, T4Options bit 0 = 2D, bit 2 = fill bits),
    // 4 = Group 4 (2D only). lsb: FillOrder 2 (bits of every byte are in reverse order).
    function ccitt(src, w, rows, comp, t4options, lsb) {
        const rowBytes = (w + 7) >> 3;
        const out = new Uint8Array(rowBytes * rows);
        const data = lsb ? src.map(b => REVERSED[b]) : src;
        let pos = 0;                                  // bit position
        const total = data.length * 8;
        const bit = () => {
            if (pos >= total) fail('CCITT data ended');
            const b = (data[pos >> 3] >> (7 - (pos & 7))) & 1;
            pos++;
            return b;
        };
        const peek = at => at < total ? (data[at >> 3] >> (7 - (at & 7))) & 1 : -1;
        const run = codes => {
            let sum = 0;
            for (;;) {
                let code = 0, len = 0, v;
                while (v === undefined) {
                    if (++len > 13) fail('bad CCITT code');
                    code = (code << 1) | bit();
                    v = codes.get(len * 8192 + code);
                }
                sum += v;
                if (v < 64) return sum;
            }
        };
        // consumes an EOL (at least 11 zero bits, then a 1) if there is one at the current position
        const eol = () => {
            let z = 0;
            while (peek(pos + z) === 0) z++;
            if (z >= 11 && peek(pos + z) === 1) { pos += z + 1; return true; }
            return false;
        };
        let ref = [];                                 // changing elements of the previous row (w = end)
        const row1d = () => {
            const cur = [];
            let x = 0, black = 0;
            while (x < w) {
                x += run(black ? BLACK_CODES : WHITE_CODES);
                cur.push(Math.min(x, w));
                black ^= 1;
            }
            return cur;
        };
        const row2d = () => {
            const cur = [];
            const at = i => i < ref.length ? ref[i] : w;
            let a0 = -1, color = 0, bi = 0;
            while (a0 < w) {
                while (bi > 0 && at(bi - 1) > a0) bi--;
                while (at(bi) <= a0 && at(bi) < w) bi++;
                if ((bi & 1) !== color) bi++;
                const b1 = at(bi), b2 = at(bi + 1);
                let z = 0;
                while (bit() === 0) { if (++z > 7) fail('bad CCITT 2D code'); }
                if (z === 0) { cur.push(b1); a0 = b1; color ^= 1; }                      // V0
                else if (z === 1) { const a1 = b1 + (bit() ? 1 : -1); cur.push(a1); a0 = a1; color ^= 1; } // VR1 / VL1
                else if (z === 2) {                                                          // horizontal
                    const r1 = run(color ? BLACK_CODES : WHITE_CODES), r2 = run(color ? WHITE_CODES : BLACK_CODES);
                    const a1 = Math.max(a0, 0) + r1, a2 = a1 + r2;
                    cur.push(Math.min(a1, w), Math.min(a2, w)); a0 = a2;
                }
                else if (z === 3) a0 = b2;                                                   // pass
                else if (z === 4) { const a1 = b1 + (bit() ? 2 : -2); cur.push(a1); a0 = a1; color ^= 1; }
                else if (z === 5) { const a1 = b1 + (bit() ? 3 : -3); cur.push(a1); a0 = a1; color ^= 1; }
                else fail('unsupported CCITT code (extension or EOFB)');
            }
            return cur;
        };
        for (let y = 0; y < rows; y++) {
            let cur;
            if (comp === 4) cur = row2d();
            else {
                const hadEol = eol();
                let twoD = false;
                if (comp === 3 && (t4options & 1) && hadEol) twoD = bit() === 0;
                cur = twoD ? row2d() : row1d();
                if (comp === 2) pos = (pos + 7) & ~7;
            }
            // render: change elements alternate white->black, black->white
            const base = y * rowBytes;
            for (let i = 0; i < cur.length; i += 2) {
                const x0 = Math.max(cur[i], 0), x1 = Math.min(i + 1 < cur.length ? cur[i + 1] : w, w);
                for (let x = x0; x < x1; x++) out[base + (x >> 3)] |= 0x80 >> (x & 7);
            }
            ref = cur;
        }
        return out;
    }

    function packBits(src, want) {
        const out = new Uint8Array(want);
        let i = 0, o = 0;
        while (i < src.length && o < want) {
            const n = (src[i++] << 24) >> 24;
            if (n >= 0) { for (let k = 0; k <= n && o < want; k++) out[o++] = src[i++]; }
            else if (n !== -128) { const b = src[i++]; for (let k = 0; k < 1 - n && o < want; k++) out[o++] = b; }
        }
        return out;
    }

    // TIFF LZW (MSB first, early change)
    function lzw(src, want) {
        const out = new Uint8Array(want);
        let o = 0, bitPos = 0, width = 9, next = 258;
        const table = new Array(4096);
        for (let i = 0; i < 256; i++) table[i] = [i];
        let prev = null;
        const total = src.length * 8;
        while (bitPos + width <= total && o < want) {
            let code = 0;
            for (let k = 0; k < width; k++) { const b = bitPos + k; code = (code << 1) | ((src[b >> 3] >> (7 - (b & 7))) & 1); }
            bitPos += width;
            if (code === 257) break;
            if (code === 256) { width = 9; next = 258; prev = null; continue; }
            let entry;
            if (code < next && table[code]) entry = table[code];
            else if (prev) entry = prev.concat(prev[0]);
            else break;
            for (let k = 0; k < entry.length && o < want; k++) out[o++] = entry[k];
            if (prev && next < 4096) table[next++] = prev.concat(entry[0]);
            prev = entry;
            if (next >= 4095) width = 12; else if (next >= 2047) width = 12; else if (next >= 1023) width = 11; else if (next >= 511) width = 10; else width = 9;
        }
        return out;
    }

    // ---------------------------------------------------------------- API
    function kind(name) {
        const m = /\.([a-z0-9]+)$/i.exec(name || '');
        return m ? m[1].toLowerCase() : '';
    }
    // A damaged or cut-off file makes a decoder read beyond its data (RangeError, TypeError): that is reported as an ordinary error with a clear message.
    // opts.t602: the way Text602 3.1 reads a 1 bit BMP (measured): the palette is ignored, bit 1 is white. (A 1 bit PCX or DCX is read that way always:
    // the header palette is not looked at, bit 1 is white; so a PCX with the opposite bit polarity, as ImageMagick writes it, comes out inverted there too.)
    function decode(name, buf, opts) {
        try { return decodeUnchecked(name, buf, opts); }
        catch (e) {
            if (e instanceof RangeError || e instanceof TypeError) fail('damaged or truncated picture (' + kind(name).toUpperCase() + ')');
            throw e;
        }
    }
    function decodeUnchecked(name, buf, opts) {
        const k = kind(name);
        const d = new Uint8Array(buf);
        // trust the content more than the extension
        if (d[0] === 10 && d.length > 128) return decodePcx(buf);
        if (d[0] === 0x42 && d[1] === 0x4D) return decodeBmp(buf, opts);
        if ((d[0] === 0x49 && d[1] === 0x49) || (d[0] === 0x4D && d[1] === 0x4D)) return decodeTiff(buf);
        if (d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46) return decodeGif(buf);
        if (d[0] === 0xB1 && d[1] === 0x68 && d[2] === 0xDE && d[3] === 0x3A) return decodeDcx(buf);
        if (d[0] === 0xFF && d[1] === 0x57 && d[2] === 0x50 && d[3] === 0x43) return decodeWpg(buf);
        if (k === 'tga') return decodeTga(buf);                      // TGA has no signature
        fail('unknown picture format ' + (k || '?'));
    }
    // What the original Text602 3.1 does with a picture (measured in its editor, docs/FORMAT.md): it shows 1 bit pictures only.
    // t602Shows(name, buf) -> null when Text602 shows the picture, else the reason (what Text602 says or does) as a short text.
    function t602Shows(name, buf) {
        const d = new Uint8Array(buf), k = kind(name);
        const u16 = (o, le) => le ? d[o] | d[o + 1] << 8 : d[o] << 8 | d[o + 1];
        const u32 = (o, le) => le ? (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0 : (d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3]) >>> 0;
        const COLOUR = 'Text602 does not work with colour pictures';
        const pcx = (o) => (d[o] === 10 && d.length > o + 66) ? (d[o + 3] * d[o + 65] === 1 ? null : COLOUR) : 'not a PCX file';
        if (d[0] === 0x42 && d[1] === 0x4D) {                                   // BMP: 1 bit and the 40 byte header only
            const hdr = u32(14, true), bpp = hdr === 12 ? u16(24, true) : u16(28, true);
            if (bpp > 1) return COLOUR;
            return hdr === 40 && u32(30, true) === 0 ? null : 'Text602 cannot read this BMP header';
        }
        if (d[0] === 10 && d.length > 128) return pcx(0);
        if (d[0] === 0xB1 && d[1] === 0x68 && d[2] === 0xDE && d[3] === 0x3A) return pcx(u32(4, true));
        if ((d[0] === 0x49 && d[1] === 0x49) || (d[0] === 0x4D && d[1] === 0x4D)) {   // TIFF: 1 bit, and a compression it reads
            const le = d[0] === 0x49, ifd = u32(4, le);
            let bits = 1, spp = 1, comp = 1;
            const n = u16(ifd, le);
            for (let i = 0; i < n; i++) {
                const e = ifd + 2 + i * 12, tag = u16(e, le), type = u16(e + 2, le), val = type === 3 ? u16(e + 8, le) : u32(e + 8, le);
                if (tag === 258) bits = val; else if (tag === 277) spp = val; else if (tag === 259) comp = val;
            }
            if (bits > 1 || spp > 1) return comp === 1 ? 'Text602 reads only 1 bit pictures (it would show noise)' : 'Text602: "Špatný TIF soubor s obrázkem"';
            return [1, 2, 3, 4, 5, 32773].includes(comp) ? null : 'Text602 shows a black rectangle for this TIFF compression';
        }
        if (d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46) return 'Text602 shows no GIF picture';
        if (d[0] === 0xFF && d[1] === 0x57 && d[2] === 0x50 && d[3] === 0x43) {      // WPG: a 1 bit raster picture is shown, a deeper one gives the colour message
            let p = (d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24) >>> 0;
            while (p + 2 <= d.length) {
                const t = d[p++]; let len = d[p++];
                if (len === 0xFF) { const w = d[p] | d[p + 1] << 8; p += 2; if (w & 0x8000) { len = (w & 0x7FFF) * 65536 + (d[p] | d[p + 1] << 8); p += 2; } else len = w; }
                if (t === 0x0B) return len >= 6 && (d[p + 4] | d[p + 5] << 8) === 1 ? null : COLOUR;
                if (t === 0x10) break;
                p += len;
            }
            return 'Text602 does not show this WPG picture';
        }
        if (k === 'tga') return COLOUR;
        return 'Text602 does not show this kind of picture';
    }

    // formats browsers cannot show on their own
    function needsDecoder(name) { return /\.(tiff?|pcx|dcx|tga|wpg)$/i.test(name || ''); }

    // browser only: decoded picture -> blob URL (PNG)
    function toBlobUrl(img) {
        return new Promise((resolve, reject) => {
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            c.getContext('2d').putImageData(new ImageData(img.rgba, img.width, img.height), 0, 0);
            c.toBlob(b => b ? resolve(URL.createObjectURL(b)) : reject(new Error('toBlob failed')), 'image/png');
        });
    }

    return { decode, t602Shows, decodePcx, decodeBmp, decodeTiff, decodeGif, decodeTga, decodeDcx, decodeWpg, inflate, needsDecoder, toBlobUrl, packBits, lzw, ccitt, CCITT_TABLES: { WHITE_CODES, BLACK_CODES } };
})();

if (typeof module !== 'undefined') module.exports = { T602Images };
