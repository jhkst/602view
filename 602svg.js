'use strict';
// SVG writer: one self-contained SVG per sheet (units are millimetres, 210 x 297 mm). The glyphs are outlines (paths), so the file needs no installed
// fonts and looks the same everywhere; every text run carries its text in aria-label / <title>-less groups so tools can still read it.
//   const svg = T602Svg.page(sheet, { title: 'letter.602' });         // string
const T602Svg = (() => {
    const { T602Ttf } = require('./602ttf.js');
    const n = v => (Math.round(v * 1000) / 1000).toString();
    const q = v => (+v.toPrecision(8)).toString();        // scales need more digits than millimetres
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    // font units -> an SVG path (y flipped by the use transform)
    function glyphPath(font, gid) {
        return T602Ttf.pathOf(font.outline(gid)).map(c => c[0] + c.slice(1).map(v => Math.round(v * 10) / 10).join(' ')).join('');
    }

    function page(sheet, options = {}) {
        const defs = new Map();                        // 'face:gid' -> id
        const defsOut = [];
        const body = [];
        const defFor = (run, gid) => {
            const key = run.face + ':' + gid;
            if (!defs.has(key)) { const id = 'g' + defs.size; defs.set(key, id); defsOut.push(`<path id="${id}" d="${glyphPath(run.font, gid)}"/>`); }
            return defs.get(key);
        };
        if (sheet.background) body.push(`<rect width="${n(sheet.widthMm)}" height="${n(sheet.heightMm)}" fill="${sheet.background}"/>`);
        for (const r of sheet.rects) body.push(`<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${r.color}"/>`);
        let clip = 0;
        for (const im of sheet.images) {
            if (im.placeholder || !im.src) {
                body.push(`<rect x="${n(im.x)}" y="${n(im.y)}" width="${n(im.w)}" height="${n(im.h)}" fill="none" stroke="#595959" stroke-width="0.18" stroke-dasharray="0.7 0.7"/>`);
                if (im.label) body.push(`<text x="${n(im.x + 1)}" y="${n(im.y + 2.6)}" font-family="monospace" font-size="2.2" fill="#595959">${esc(im.label)}</text>`);
                continue;
            }
            const id = 'c' + clip++, cx = im.x + im.w / 2, cy = im.y + im.h / 2, swap = im.rotation === 90 || im.rotation === 270;
            const iw = swap ? im.h : im.w, ih = swap ? im.w : im.h;
            defsOut.push(`<clipPath id="${id}"><rect x="${n(im.x)}" y="${n(im.y)}" width="${n(im.w)}" height="${n(im.h)}"/></clipPath>`);
            body.push(`<g clip-path="url(#${id})"><rect x="${n(im.x)}" y="${n(im.y)}" width="${n(im.w)}" height="${n(im.h)}" fill="#fff"/>` +
                `<image x="${n(cx - iw / 2)}" y="${n(cy - ih / 2)}" width="${n(iw)}" height="${n(ih)}" preserveAspectRatio="none" href="${esc(im.src)}"` +
                `${im.rotation ? ` transform="rotate(${im.rotation} ${n(cx)} ${n(cy)})"` : ''}${im.inverse ? ' style="filter:invert(1)"' : ''}/></g>`);
        }
        for (const r of sheet.rules) body.push(`<rect x="${n(r.x1)}" y="${n(r.y - r.thickness / 2)}" width="${n(r.x2 - r.x1)}" height="${n(r.thickness)}" fill="${r.color}"/>`);
        for (const r of sheet.runs) {
            if (!r.font || !r.text) continue;
            const upem = r.font.unitsPerEm, k = r.size / upem;
            const uses = [];
            let i = 0;
            for (const ch of r.text) {
                const cp = ch.codePointAt(0), gid = r.font.glyphIndex(cp) || r.font.glyphIndex(0x3F);
                if (ch !== ' ') {
                    // the glyph is 0.6 em wide in all our fonts; the run advance may differ (elite, condensed, ...), the glyph is centred in its cell
                    const x = r.x + i * r.adv;
                    uses.push(`<use href="#${defFor(r, gid)}" x="${n(x / (k * r.sx))}" y="0"/>`);
                }
                i++;
            }
            if (!uses.length) continue;
            const stroke = r.stroke ? ` stroke="${r.stroke.color}" stroke-width="${q(r.stroke.width / (k * Math.max(r.sx, r.sy)))}"` : '';
            const fill = r.color ? r.color : 'none';
            body.push(`<g aria-label="${esc(r.text)}" fill="${fill}"${stroke} transform="translate(0 ${n(r.y)}) scale(${q(k * r.sx)} ${q(-k * r.sy)})">${uses.join('')}</g>`);
        }
        return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${n(sheet.widthMm)}mm" height="${n(sheet.heightMm)}mm" viewBox="0 0 ${n(sheet.widthMm)} ${n(sheet.heightMm)}">\n` +
            (options.title ? `<title>${esc(options.title)}</title>\n` : '') + `<rect width="${n(sheet.widthMm)}" height="${n(sheet.heightMm)}" fill="#fff"/>\n<defs>${defsOut.join('')}</defs>\n${body.join('\n')}\n</svg>\n`;
    }
    return { page };
})();
if (typeof module !== 'undefined') module.exports = { T602Svg };
