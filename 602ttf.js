'use strict';
// A small TrueType reader (no dependencies): character -> glyph, advance widths, glyph outlines (simple and composite glyphs).
// Used by the native writers (PDF, SVG, PNG). It reads the subset fonts of fonts/native; it does not do hinting or layout.
//   const font = T602Ttf.parse(buffer);  font.unitsPerEm;  font.glyphIndex(0x41);  font.advance(gid);  font.outline(gid)
// outline(gid) -> array of contours, each an array of points {x, y, on} in font units (y up); quadratic curves, as in the file.
const T602Ttf = (() => {
    function parse(input) {
        const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
        const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const tag = o => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
        if (tag(0) !== '\0\x01\0\0' && tag(0) !== 'true') throw new Error('not a TrueType font (outlines of type glyf are needed)');
        const tables = {};
        for (let i = 0, n = dv.getUint16(4); i < n; i++) {
            const o = 12 + i * 16;
            tables[tag(o)] = { offset: dv.getUint32(o + 8), length: dv.getUint32(o + 12) };
        }
        for (const need of ['head', 'maxp', 'hhea', 'hmtx', 'cmap', 'loca', 'glyf']) if (!tables[need]) throw new Error('font without table ' + need);
        const head = tables.head.offset, unitsPerEm = dv.getUint16(head + 18), locaLong = dv.getInt16(head + 50) === 1;
        const numGlyphs = dv.getUint16(tables.maxp.offset + 4);
        const hhea = tables.hhea.offset, ascent = dv.getInt16(hhea + 4), descent = dv.getInt16(hhea + 6), numHMetrics = dv.getUint16(hhea + 34);
        const bbox = { xMin: dv.getInt16(head + 36), yMin: dv.getInt16(head + 38), xMax: dv.getInt16(head + 40), yMax: dv.getInt16(head + 42) };

        // ---- cmap: formats 4 and 12 of a Unicode table
        const cmap = new Map();
        {
            const base = tables.cmap.offset;
            let best = null;
            for (let i = 0, n = dv.getUint16(base + 2); i < n; i++) {
                const platform = dv.getUint16(base + 4 + i * 8), enc = dv.getUint16(base + 6 + i * 8), off = base + dv.getUint32(base + 8 + i * 8);
                const format = dv.getUint16(off);
                const score = (platform === 3 && enc === 10 && format === 12) ? 4 : (platform === 0 && format === 12) ? 3 : (platform === 3 && enc === 1 && format === 4) ? 2 : (platform === 0 && format === 4) ? 1 : 0;
                if (score && (!best || score > best.score)) best = { score, off, format };
            }
            if (!best) throw new Error('font without a Unicode cmap');
            const o = best.off;
            if (best.format === 4) {
                const segX2 = dv.getUint16(o + 6), ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
                for (let s = 0; s < segX2 / 2; s++) {
                    const end = dv.getUint16(ends + s * 2), start = dv.getUint16(starts + s * 2), delta = dv.getInt16(deltas + s * 2), ro = dv.getUint16(ranges + s * 2);
                    for (let c = start; c <= end && c !== 0xFFFF; c++) {
                        let g;
                        if (ro === 0) g = (c + delta) & 0xFFFF;
                        else { const p = ranges + s * 2 + ro + (c - start) * 2; g = dv.getUint16(p); if (g) g = (g + delta) & 0xFFFF; }
                        if (g) cmap.set(c, g);
                    }
                }
            } else {
                for (let g = 0, n = dv.getUint32(o + 12), p = o + 16; g < n; g++, p += 12) {
                    const start = dv.getUint32(p), end = dv.getUint32(p + 4), gid = dv.getUint32(p + 8);
                    for (let c = start; c <= end; c++) cmap.set(c, gid + (c - start));
                }
            }
        }

        const advances = new Uint16Array(numGlyphs);
        for (let g = 0, p = tables.hmtx.offset, last = 0; g < numGlyphs; g++) {
            if (g < numHMetrics) { last = dv.getUint16(p + g * 4); }
            advances[g] = last;
        }
        const glyphOffset = g => {
            const l = tables.loca.offset;
            return locaLong ? [dv.getUint32(l + g * 4), dv.getUint32(l + g * 4 + 4)] : [dv.getUint16(l + g * 2) * 2, dv.getUint16(l + g * 2 + 2) * 2];
        };

        const cache = new Map();
        function outline(gid, depth = 0) {
            if (cache.has(gid)) return cache.get(gid);
            const result = [];
            if (gid >= 0 && gid < numGlyphs && depth < 8) {
                const [a, b] = glyphOffset(gid);
                if (b > a) {
                    let p = tables.glyf.offset + a;
                    const nContours = dv.getInt16(p);
                    p += 10;
                    if (nContours >= 0) {
                        const ends = []; for (let i = 0; i < nContours; i++) { ends.push(dv.getUint16(p)); p += 2; }
                        const nPoints = nContours ? ends[nContours - 1] + 1 : 0;
                        p += 2 + dv.getUint16(p);                                   // instructions
                        const flags = [];
                        while (flags.length < nPoints) {
                            const f = dv.getUint8(p++); flags.push(f);
                            if (f & 8) { let r = dv.getUint8(p++); while (r-- > 0) flags.push(f); }
                        }
                        const coords = (shortBit, sameBit) => {
                            const out = []; let v = 0;
                            for (let i = 0; i < nPoints; i++) {
                                const f = flags[i];
                                if (f & shortBit) { const d = dv.getUint8(p++); v += (f & sameBit) ? d : -d; }
                                else if (!(f & sameBit)) { v += dv.getInt16(p); p += 2; }
                                out.push(v);
                            }
                            return out;
                        };
                        const xs = coords(2, 16), ys = coords(4, 32);
                        let start = 0;
                        for (const end of ends) {
                            const c = [];
                            for (let i = start; i <= end; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
                            result.push(c); start = end + 1;
                        }
                    } else {                                                          // composite glyph
                        let more = true;
                        while (more) {
                            const flags = dv.getUint16(p), sub = dv.getUint16(p + 2); p += 4;
                            let dx, dy;
                            if (flags & 1) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); p += 4; } else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
                            if (!(flags & 2)) { dx = 0; dy = 0; }                      // point matching is not supported
                            let a11 = 1, a12 = 0, a21 = 0, a22 = 1;
                            const f2 = () => { const v = dv.getInt16(p) / 16384; p += 2; return v; };
                            if (flags & 8) { a11 = a22 = f2(); } else if (flags & 0x40) { a11 = f2(); a22 = f2(); } else if (flags & 0x80) { a11 = f2(); a12 = f2(); a21 = f2(); a22 = f2(); }
                            for (const c of outline(sub, depth + 1)) result.push(c.map(pt => ({ x: pt.x * a11 + pt.y * a21 + dx, y: pt.x * a12 + pt.y * a22 + dy, on: pt.on })));
                            more = !!(flags & 0x20);
                        }
                    }
                }
            }
            cache.set(gid, result);
            return result;
        }

        return {
            data: buf, unitsPerEm, ascent, descent, bbox, numGlyphs, tables,
            glyphIndex: cp => cmap.get(cp) || 0,
            has: cp => cmap.has(cp),
            advance: gid => advances[gid] || 0,
            outline,
            chars: () => [...cmap.keys()],
        };
    }

    // Quadratic outline -> a list of path commands in font units: ['M', x, y] ['L', x, y] ['Q', cx, cy, x, y] ['Z']
    function pathOf(contours) {
        const cmds = [];
        for (const c of contours) {
            if (!c.length) continue;
            let pts = c.slice();
            // start on an on-curve point (or the middle of two off-curve points)
            const s = pts.findIndex(p => p.on);
            let start;
            if (s < 0) { start = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2, on: true }; }
            else { start = pts[s]; pts = pts.slice(s + 1).concat(pts.slice(0, s)); }
            cmds.push(['M', start.x, start.y]);
            let prev = null;
            for (const p of pts) {
                if (p.on) { if (prev) { cmds.push(['Q', prev.x, prev.y, p.x, p.y]); prev = null; } else cmds.push(['L', p.x, p.y]); }
                else { if (prev) cmds.push(['Q', prev.x, prev.y, (prev.x + p.x) / 2, (prev.y + p.y) / 2]); prev = p; }
            }
            if (prev) cmds.push(['Q', prev.x, prev.y, start.x, start.y]);
            cmds.push(['Z']);
        }
        return cmds;
    }

    return { parse, pathOf };
})();

if (typeof module !== 'undefined') module.exports = { T602Ttf };
