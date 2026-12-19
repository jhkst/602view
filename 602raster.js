'use strict';
// Rasteriser for the native PNG output: draws the sheets of 602layout.js into an RGBA bitmap, anti-aliased (exact area coverage, the method
// of font-rs / stb_truetype), without a browser or pdftoppm.   const img = T602Raster.render(sheet, { dpi: 100 });   // { width, height, rgba }
const T602Raster = (() => {
    const { T602Ttf } = require('./602ttf.js');
    const MM = 25.4;

    function colorOf(c, fallback = [0, 0, 0]) {
        const m = /^#([0-9a-f]{6})$/i.exec(c || '');
        if (!m) return fallback;
        const v = parseInt(m[1], 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    // quadratic outline commands (font units) -> closed polylines in pixels
    function flatten(cmds, tx, ty, pxPerMm) {
        const polys = []; let cur = null, px = 0, py = 0;
        for (const c of cmds) {
            if (c[0] === 'M') { cur = []; polys.push(cur); const [x, y] = tx(c[1], c[2]); cur.push(x, y); px = c[1]; py = c[2]; }
            else if (c[0] === 'L') { const [x, y] = tx(c[1], c[2]); cur.push(x, y); px = c[1]; py = c[2]; }
            else if (c[0] === 'Q') {
                const [x0, y0] = tx(px, py), [x1, y1] = tx(c[1], c[2]), [x2, y2] = tx(c[3], c[4]);
                const len = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1);
                const steps = Math.max(2, Math.min(24, Math.ceil(Math.sqrt(len) * 1.6)));
                for (let i = 1; i <= steps; i++) {
                    const t = i / steps, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t;
                    cur.push(a * x0 + b * x1 + d * x2, a * y0 + b * y1 + d * y2);
                }
                px = c[3]; py = c[4];
            }
        }
        return polys;
    }

    class Canvas {
        constructor(w, h, background) {
            this.w = w; this.h = h; this.rgba = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < w * h; i++) { this.rgba[i * 4] = background[0]; this.rgba[i * 4 + 1] = background[1]; this.rgba[i * 4 + 2] = background[2]; this.rgba[i * 4 + 3] = 255; }
        }
        // polys: array of flat [x0,y0,x1,y1,...] closed polylines; all of them are drawn into one coverage mask (nonzero-ish: |sum| clamped to 1)
        fill(polys, color, alpha = 1) {
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const p of polys) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
            if (!(x1 > x0 || y1 > y0)) return;
            const bx = Math.max(0, Math.floor(x0) - 1), by = Math.max(0, Math.floor(y0) - 1), ex = Math.min(this.w, Math.ceil(x1) + 1), ey = Math.min(this.h, Math.ceil(y1) + 1);
            const bw = ex - bx, bh = ey - by;
            if (bw <= 0 || bh <= 0) return;
            const A = new Float32Array((bw + 3) * bh);
            const stride = bw + 3;
            const line = (ax, ay, bx2, by2) => {
                ax -= bx; bx2 -= bx; ay -= by; by2 -= by;
                if (ay === by2) return;
                let dir = 1;
                if (ay > by2) { dir = -1; [ax, bx2] = [bx2, ax]; [ay, by2] = [by2, ay]; }
                const dxdy = (bx2 - ax) / (by2 - ay);
                let x = ax;
                if (ay < 0) { x -= ay * dxdy; ay = 0; }
                const yEnd = Math.min(bh, Math.ceil(by2));
                for (let y = Math.floor(ay); y < yEnd; y++) {
                    const row = y * stride;
                    const dy = Math.min(y + 1, by2) - Math.max(y, ay);
                    const xn = x + dxdy * dy, d = dy * dir;
                    let lo = Math.min(x, xn), hi = Math.max(x, xn);
                    lo = Math.min(Math.max(lo, 0), bw + 1); hi = Math.min(Math.max(hi, 0), bw + 1);
                    const lof = Math.floor(lo), loi = lof, hic = Math.ceil(hi), hii = hic;
                    if (hii <= loi + 1) {
                        const xmf = 0.5 * (lo + hi) - lof;
                        A[row + loi] += d - d * xmf; A[row + loi + 1] += d * xmf;
                    } else {
                        const s = 1 / (hi - lo), x0f = lo - lof, a0 = 0.5 * s * (1 - x0f) * (1 - x0f), x1f = hi - hic + 1, am = 0.5 * s * x1f * x1f;
                        A[row + loi] += d * a0;
                        if (hii === loi + 2) A[row + loi + 1] += d * (1 - a0 - am);
                        else {
                            const a1 = s * (1.5 - x0f);
                            A[row + loi + 1] += d * (a1 - a0);
                            for (let xi = loi + 2; xi < hii - 1; xi++) A[row + xi] += d * s;
                            const a2 = a1 + (hii - loi - 3) * s;
                            A[row + hii - 1] += d * (1 - a2 - am);
                        }
                        A[row + hii] += d * am;
                    }
                    x = xn;
                }
            };
            for (const p of polys) {
                const n = p.length / 2;
                for (let i = 0; i < n; i++) { const j = (i + 1) % n; line(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]); }
            }
            for (let y = 0; y < bh; y++) {
                let acc = 0;
                for (let x = 0; x < bw; x++) {
                    acc += A[y * stride + x];
                    const a = Math.min(1, Math.abs(acc)) * alpha;
                    if (a < 0.002) continue;
                    const o = ((by + y) * this.w + bx + x) * 4;
                    this.rgba[o] += (color[0] - this.rgba[o]) * a; this.rgba[o + 1] += (color[1] - this.rgba[o + 1]) * a; this.rgba[o + 2] += (color[2] - this.rgba[o + 2]) * a;
                }
            }
        }
        rect(x, y, w, h, color) { this.fill([[x, y, x + w, y, x + w, y + h, x, y + h]], color); }
        // picture: stretched to the box (as Text602 does), turned by `rotation`, optionally inverted
        picture(box, pic, rotation, inverse) {
            const { x, y, w, h } = box, swap = rotation === 90 || rotation === 270;
            const aw = swap ? h : w, ah = swap ? w : h, fw = aw, fh = ah;
            const cx = x + w / 2, cy = y + h / 2, th = rotation * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
            const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(this.w, Math.ceil(x + w)), y0 = Math.max(0, Math.floor(y)), y1 = Math.min(this.h, Math.ceil(y + h));
            const S = 3;
            for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
                let r = 0, g = 0, b = 0, inBox = 0;
                for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
                    const X = px + (sx + 0.5) / S, Y = py + (sy + 0.5) / S;
                    if (X < x || X >= x + w || Y < y || Y >= y + h) continue;
                    inBox++;
                    const dx = X - cx, dy = Y - cy, u = dx * c + dy * sn + fw / 2, v = -dx * sn + dy * c + fh / 2;
                    let pr = 255, pg = 255, pb = 255;
                    if (u >= 0 && u < fw && v >= 0 && v < fh) {
                        const ix = Math.min(pic.width - 1, Math.floor(u / fw * pic.width)), iy = Math.min(pic.height - 1, Math.floor(v / fh * pic.height)), o = (iy * pic.width + ix) * 4, al = pic.rgba[o + 3] / 255;
                        pr = pic.rgba[o] * al + 255 * (1 - al); pg = pic.rgba[o + 1] * al + 255 * (1 - al); pb = pic.rgba[o + 2] * al + 255 * (1 - al);
                        if (inverse) { pr = 255 - pr; pg = 255 - pg; pb = 255 - pb; }
                    }
                    r += pr; g += pg; b += pb;
                }
                if (!inBox) continue;
                const o = (py * this.w + px) * 4, f = inBox / (S * S);
                this.rgba[o] += ((r / inBox) - this.rgba[o]) * f; this.rgba[o + 1] += ((g / inBox) - this.rgba[o + 1]) * f; this.rgba[o + 2] += ((b / inBox) - this.rgba[o + 2]) * f;
            }
        }
    }

    function strokePolys(polys, width) {          // every segment of the (closed) outlines as a rectangle; all of the same orientation
        const out = [], h = width / 2;
        for (const p of polys) {
            const n = p.length / 2;
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n, ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
                if (len < 1e-6) continue;
                const ux = dx / len * h, uy = dy / len * h, nx = -uy, ny = ux;
                out.push([ax - ux + nx, ay - uy + ny, bx + ux + nx, by + uy + ny, bx + ux - nx, by + uy - ny, ax - ux - nx, ay - uy - ny]);
            }
        }
        return out;
    }

    function render(sheet, options = {}) {
        const dpi = options.dpi || 100, k = dpi / MM;
        const W = Math.round(sheet.widthMm * k), H = Math.round(sheet.heightMm * k);
        const cv = new Canvas(W, H, colorOf(sheet.background, [255, 255, 255]));
        for (const r of sheet.rects) cv.rect(r.x * k, r.y * k, r.w * k, r.h * k, colorOf(r.color));
        for (const im of sheet.images) {
            const box = { x: im.x * k, y: im.y * k, w: im.w * k, h: im.h * k };
            if (im.picture && im.picture.rgba) { cv.picture(box, im.picture, im.rotation || 0, im.inverse); continue; }
            // no picture (not found, or a format this writer cannot draw): a dashed-looking frame
            const t = Math.max(1, dpi / 100), col = [89, 89, 89];
            cv.rect(box.x, box.y, box.w, t, col); cv.rect(box.x, box.y + box.h - t, box.w, t, col); cv.rect(box.x, box.y, t, box.h, col); cv.rect(box.x + box.w - t, box.y, t, box.h, col);
        }
        for (const r of sheet.rules) cv.rect(r.x1 * k, (r.y - r.thickness / 2) * k, (r.x2 - r.x1) * k, Math.max(r.thickness * k, 0.8), colorOf(r.color));
        for (const run of sheet.runs) {
            if (!run.font || !run.text) continue;
            const upem = run.font.unitsPerEm, s = run.size / upem, polys = [];
            let i = 0;
            for (const ch of run.text) {
                if (ch !== ' ') {
                    const gid = run.font.glyphIndex(ch.codePointAt(0)) || run.font.glyphIndex(0x3F), ox = run.x + i * run.adv;
                    polys.push(...flatten(T602Ttf.pathOf(run.font.outline(gid)), (gx, gy) => [(ox + gx * s * run.sx) * k, (run.y - gy * s * run.sy) * k], k));
                }
                i++;
            }
            if (!polys.length) continue;
            if (run.color) cv.fill(polys, colorOf(run.color));
            if (run.stroke) cv.fill(strokePolys(polys, Math.max(run.stroke.width * k, 0.8)), colorOf(run.stroke.color));
        }
        return { width: W, height: H, rgba: new Uint8Array(cv.rgba.buffer) };
    }
    return { render };
})();
if (typeof module !== 'undefined') module.exports = { T602Raster };
