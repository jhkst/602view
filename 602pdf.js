'use strict';
// A PDF writer without a browser or a library: takes the sheets of 602layout.js and writes a PDF 1.4 file. The fonts are embedded
// (TrueType, Type 0 / Identity-H, with a ToUnicode map so the text can be selected and searched), pictures as Flate (or JPEG) images.
//   const bytes = T602Pdf.build(sheets, { title: 'letter.602' });     // Uint8Array
const T602Pdf = (() => {
    const zlib = require('zlib');
    const PT = 72 / 25.4;                        // points per millimetre
    const f = n => (Math.round(n * 1000) / 1000).toString().replace(/^-0$/, '0');
    const hex2 = n => n.toString(16).padStart(4, '0');
    const esc = s => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7E]/g, c => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'));

    function rgb(color) {
        const m = /^#([0-9a-f]{6})$/i.exec(color || '#000000') || ['', '000000'];
        const n = parseInt(m[1], 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => f(v)).join(' ');
    }

    function build(sheets, options = {}) {
        const objects = [null];                                  // objects[i] = Buffer for object i (1-based)
        const add = body => { objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')); return objects.length - 1; };
        const reserve = () => { objects.push(null); return objects.length - 1; };
        const set = (id, body) => { objects[id] = Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'); };
        const stream = (dict, data, compress = true) => {
            const body = compress ? zlib.deflateSync(data) : Buffer.from(data);
            return Buffer.concat([Buffer.from(`<< ${dict}${compress ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')]);
        };

        // ---- fonts: one Type 0 font per face key that is used
        const fontObjs = new Map();                              // key -> { id, name, usedGids: Map(gid -> unicode) }
        const fontFor = face => {
            if (!fontObjs.has(face.key)) fontObjs.set(face.key, { id: reserve(), name: 'F' + (fontObjs.size + 1), font: face.font, key: face.key, used: new Map() });
            return fontObjs.get(face.key);
        };
        const imageObjs = [];                                    // { id, name }

        const pageIds = [], pagesId = reserve();
        for (const sheet of sheets) {
            const W = sheet.widthMm * PT, H = sheet.heightMm * PT;
            const X = mm => mm * PT, Y = mm => H - mm * PT;
            const ops = [];
            const pageImages = [];
            if (sheet.background) ops.push(`${rgb(sheet.background)} rg 0 0 ${f(W)} ${f(H)} re f`);
            for (const r of sheet.rects) ops.push(`${rgb(r.color)} rg ${f(X(r.x))} ${f(Y(r.y + r.h))} ${f(r.w * PT)} ${f(r.h * PT)} re f`);
            for (const im of sheet.images) {
                const bx = X(im.x), bw = im.w * PT, bh = im.h * PT, by = Y(im.y + im.h);
                if (im.placeholder || !im.picture) {
                    ops.push(`q 0.5 w [2 2] 0 d 0.35 0.35 0.35 RG ${f(bx)} ${f(by)} ${f(bw)} ${f(bh)} re S Q`);
                    continue;
                }
                let obj = imageObjs.find(o => o.picture === im.picture && o.inverse === im.inverse);
                if (!obj) {
                    const p = im.picture;
                    let id;
                    if (p.jpeg) id = add(stream(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace ${p.components === 1 ? '/DeviceGray' : '/DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode`, p.jpeg, false));
                    else {
                        const n = p.width * p.height, rgbData = Buffer.alloc(n * 3), alpha = Buffer.alloc(n);
                        let hasAlpha = false;
                        for (let i = 0; i < n; i++) {
                            for (let k = 0; k < 3; k++) rgbData[i * 3 + k] = im.inverse ? 255 - p.rgba[i * 4 + k] : p.rgba[i * 4 + k];
                            alpha[i] = p.rgba[i * 4 + 3]; if (alpha[i] !== 255) hasAlpha = true;
                        }
                        const mask = hasAlpha ? add(stream(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceGray /BitsPerComponent 8`, alpha)) : null;
                        id = add(stream(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8${mask ? ` /SMask ${mask} 0 R` : ''}`, rgbData));
                    }
                    obj = { id, name: 'Im' + (imageObjs.length + 1), picture: p, inverse: im.inverse };
                    imageObjs.push(obj);
                }
                pageImages.push(obj);
                // stretched to the box like Text602 does, no aspect ratio kept (the box of a picture turned by 90 or 270 degrees is swapped, then turned)
                const swap = im.rotation === 90 || im.rotation === 270;
                const aw = swap ? bh : bw, ah = swap ? bw : bh;
                const fw = aw, fh = ah;
                const phi = -im.rotation * Math.PI / 180, c = Math.cos(phi), sn = Math.sin(phi);
                const a = fw * c, b = fw * sn, cc = -fh * sn, d = fh * c, cx = bx + bw / 2, cy = by + bh / 2;
                ops.push(`q 1 1 1 rg ${f(bx)} ${f(by)} ${f(bw)} ${f(bh)} re f ${f(bx)} ${f(by)} ${f(bw)} ${f(bh)} re W n ${f(a)} ${f(b)} ${f(cc)} ${f(d)} ${f(cx - 0.5 * a - 0.5 * cc)} ${f(cy - 0.5 * b - 0.5 * d)} cm /${obj.name} Do Q`);
            }
            for (const r of sheet.rules) ops.push(`${rgb(r.color)} rg ${f(X(r.x1))} ${f(Y(r.y + r.thickness / 2))} ${f((r.x2 - r.x1) * PT)} ${f(r.thickness * PT)} re f`);
            const usedFonts = new Set();
            for (const r of sheet.runs) {
                if (!r.font || !r.text) continue;
                const fo = fontFor({ key: r.face, font: r.font }); usedFonts.add(fo);
                const size = r.size * PT;
                let hexs = '';
                for (const ch of r.text) {
                    const cp = ch.codePointAt(0), gid = r.font.glyphIndex(cp) || r.font.glyphIndex(0x3F);
                    fo.used.set(gid, cp); hexs += hex2(gid);
                }
                // all glyphs are 600 units wide in the PDF (the W array), the character spacing makes up for the other pitches
                const tc = (r.adv / r.sx) * PT - 0.6 * size;
                const mode = r.stroke ? (r.color ? 2 : 1) : 0;
                ops.push('BT /' + fo.name + ' ' + f(size) + ' Tf ' + `${f(r.sx)} 0 0 ${f(r.sy)} ${f(X(r.x))} ${f(Y(r.y))} Tm ` +
                    (Math.abs(tc) > 1e-4 ? `${f(tc)} Tc ` : '') + (mode ? `${mode} Tr ${rgb(r.stroke.color)} RG ${f(r.stroke.width * PT / Math.max(r.sx, r.sy))} w ` : '') +
                    (r.color ? `${rgb(r.color)} rg ` : '') + `<${hexs}> Tj` + (mode ? ' 0 Tr' : '') + (Math.abs(tc) > 1e-4 ? ' 0 Tc' : '') + ' ET');
            }
            const content = add(stream('', Buffer.from(ops.join('\n') + '\n', 'latin1')));
            const res = `/Font << ${[...usedFonts].map(fo => `/${fo.name} ${fo.id} 0 R`).join(' ')} >>` +
                (pageImages.length ? ` /XObject << ${[...new Set(pageImages)].map(o => `/${o.name} ${o.id} 0 R`).join(' ')} >>` : '');
            pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << ${res} >> /Contents ${content} 0 R >>`));
        }

        // ---- write the fonts now that the used glyphs are known
        for (const fo of fontObjs.values()) {
            const font = fo.font, upem = font.unitsPerEm, bb = font.bbox, sc = 1000 / upem;
            const base = fo.key.replace(/[^A-Za-z0-9-]/g, '');
            const file = add(stream(`/Length1 ${font.data.length}`, Buffer.from(font.data)));
            const descr = add(`<< /Type /FontDescriptor /FontName /${base} /Flags 33 /FontBBox [${Math.round(bb.xMin * sc)} ${Math.round(bb.yMin * sc)} ${Math.round(bb.xMax * sc)} ${Math.round(bb.yMax * sc)}] ` +
                `/ItalicAngle ${/italic/.test(fo.key) ? -9 : 0} /Ascent ${Math.round(font.ascent * sc)} /Descent ${Math.round(font.descent * sc)} /CapHeight 698 /StemV ${/bold/.test(fo.key) ? 140 : 80} /FontFile2 ${file} 0 R >>`);
            const gids = [...fo.used.keys()].sort((a, b) => a - b);
            const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${base} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descr} 0 R /DW 600 ` +
                `/W [${gids.map(g => `${g} [600]`).join(' ')}] /CIDToGIDMap /Identity >>`);
            const cmap = ['/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def',
                '1 begincodespacerange <0000> <FFFF> endcodespacerange'];
            for (let i = 0; i < gids.length; i += 100) {
                const part = gids.slice(i, i + 100);
                cmap.push(`${part.length} beginbfchar`, ...part.map(g => { const cp = fo.used.get(g); const u = cp > 0xFFFF ? hex2(0xD800 + ((cp - 0x10000) >> 10)) + hex2(0xDC00 + ((cp - 0x10000) & 0x3FF)) : hex2(cp); return `<${hex2(g)}> <${u}>`; }), 'endbfchar');
            }
            cmap.push('endcmap CMapName currentdict /CMap defineresource pop end end');
            const tou = add(stream('', Buffer.from(cmap.join('\n'), 'latin1')));
            set(fo.id, `<< /Type /Font /Subtype /Type0 /BaseFont /${base} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tou} 0 R >>`);
        }

        set(pagesId, `<< /Type /Pages /Kids [${pageIds.map(i => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
        const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
        const info = add(`<< /Producer (602view) /Creator (602view)${options.title ? ` /Title (${esc(String(options.title))})` : ''} >>`);

        const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
        const offsets = [];
        let pos = parts[0].length;
        for (let i = 1; i < objects.length; i++) {
            const head = Buffer.from(`${i} 0 obj\n`, 'latin1'), tail = Buffer.from('\nendobj\n', 'latin1');
            offsets[i] = pos; parts.push(head, objects[i], tail); pos += head.length + objects[i].length + tail.length;
        }
        let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
        for (let i = 1; i < objects.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
        xref += `trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
        parts.push(Buffer.from(xref, 'latin1'));
        return new Uint8Array(Buffer.concat(parts));
    }

    return { build };
})();

if (typeof module !== 'undefined') module.exports = { T602Pdf };
