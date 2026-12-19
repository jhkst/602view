'use strict';
// Minimal PNG reader for the pictures that reach the native writers (8 bit gray, gray+alpha, RGB, RGBA and palette; not interlaced) and a writer.
const T602Png = (() => {
    const zlib = typeof require === 'function' ? require('zlib') : null;
    function decode(bytes) {
        const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        if (b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4E || b[3] !== 0x47) throw new Error('not a PNG');
        let o = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
        const idat = [];
        while (o + 8 <= b.length) {
            const len = dv.getUint32(o), name = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), d = o + 8;
            if (name === 'IHDR') { w = dv.getUint32(d); h = dv.getUint32(d + 4); depth = b[d + 8]; type = b[d + 9]; interlace = b[d + 12]; }
            else if (name === 'PLTE') palette = b.subarray(d, d + len);
            else if (name === 'tRNS') trns = b.subarray(d, d + len);
            else if (name === 'IDAT') idat.push(b.subarray(d, d + len));
            else if (name === 'IEND') break;
            o = d + len + 4;
        }
        if (depth !== 8 || interlace) throw new Error('unsupported PNG (8 bit, not interlaced only)');
        const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
        if (!channels) throw new Error('unsupported PNG colour type');
        const raw = zlib.inflateSync(Buffer.concat(idat.map(x => Buffer.from(x))));
        const stride = w * channels, rgba = new Uint8Array(w * h * 4);
        let prev = new Uint8Array(stride), line = new Uint8Array(stride);
        for (let y = 0; y < h; y++) {
            const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
            for (let i = 0; i < stride; i++) {
                const a = i >= channels ? line[i - channels] : 0, up = prev[i], c = i >= channels ? prev[i - channels] : 0;
                let v = src[i];
                if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
                else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c); }
                line[i] = v & 255;
            }
            for (let x = 0; x < w; x++) {
                const q = (y * w + x) * 4;
                if (type === 0) { rgba[q] = rgba[q + 1] = rgba[q + 2] = line[x]; rgba[q + 3] = 255; }
                else if (type === 2) { rgba[q] = line[x * 3]; rgba[q + 1] = line[x * 3 + 1]; rgba[q + 2] = line[x * 3 + 2]; rgba[q + 3] = 255; }
                else if (type === 3) { const i = line[x]; rgba[q] = palette[i * 3]; rgba[q + 1] = palette[i * 3 + 1]; rgba[q + 2] = palette[i * 3 + 2]; rgba[q + 3] = trns && i < trns.length ? trns[i] : 255; }
                else if (type === 4) { rgba[q] = rgba[q + 1] = rgba[q + 2] = line[x * 2]; rgba[q + 3] = line[x * 2 + 1]; }
                else { rgba[q] = line[x * 4]; rgba[q + 1] = line[x * 4 + 1]; rgba[q + 2] = line[x * 4 + 2]; rgba[q + 3] = line[x * 4 + 3]; }
            }
            [prev, line] = [line, prev];
        }
        return { width: w, height: h, rgba };
    }
    function crc32(buf) {
        let c, crc = 0xffffffff;
        for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
        return (crc ^ 0xffffffff) >>> 0;
    }
    function encode(img) {          // { width, height, rgba } -> PNG bytes
        const { width: w, height: h, rgba } = img;
        const raw = Buffer.alloc((w * 4 + 1) * h);
        for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
        const chunk = (type, data) => {
            const out = Buffer.alloc(12 + data.length);
            out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
            out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
            return out;
        };
        const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
        return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
    }
    // Any picture the native writers get (a data URI): { width, height, rgba } or { jpeg: bytes, width, height }, or null when we cannot read it
    function fromDataUri(uri) {
        const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(uri || '');
        if (!m) return null;
        const bytes = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'latin1');
        try {
            if (m[1] === 'image/png') return decode(bytes);
            if (m[1] === 'image/jpeg') {
                for (let i = 2; i + 9 < bytes.length;) {
                    if (bytes[i] !== 0xFF) { i++; continue; }
                    const mk = bytes[i + 1];
                    if (mk >= 0xC0 && mk <= 0xCF && mk !== 0xC4 && mk !== 0xC8 && mk !== 0xCC) return { jpeg: new Uint8Array(bytes), height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7), components: bytes[i + 9] };
                    i += 2 + bytes.readUInt16BE(i + 2);
                }
            }
            if ((m[1] === 'image/bmp' || m[1] === 'image/gif') && typeof require === 'function') { const { T602Images } = require('./602images.js'); const im = T602Images.decode('x.' + (m[1] === 'image/gif' ? 'gif' : 'bmp'), new Uint8Array(bytes).buffer); if (im) return { width: im.width, height: im.height, rgba: im.rgba }; }
        } catch (e) { return null; }
        return null;
    }
    return { decode, encode, fromDataUri };
})();
if (typeof module !== 'undefined') module.exports = { T602Png };
