'use strict';
// From a rendered page (the DOM that 602domWriter.js builds) to a description of what is on the sheet of paper: glyph runs, rules,
// filled rectangles and pictures, all in millimetres from the top left corner. It is the common input of the native writers (PDF, SVG, PNG);
// it follows the print rules of the HTML (602.css, 602profiles.js): A4, the top offset of the profile, 10 cpi / 6 lpi unless the profile says
// otherwise, the line height shrinking when a page has more lines than the sheet holds, the baseline of high and big lines one line lower, ...
//   const sheets = T602Layout.pages(pageElements, profile, { fonts: T602Fonts.load(), images });
//   sheet = { widthMm, heightMm, background, runs: [...], rects: [...], rules: [...], images: [...] }
// run   { x, y (baseline), text, face (font key), font, size (mm), sx, sy, color, stroke?: { color, width }, adv (mm per character), shadow? }
// rect  { x, y, w, h, color }        rule { x1, x2, y, thickness, color }
// image { x, y, w, h, rotation, inverse, src, placeholder, label }
const T602Layout = (() => {
    const SHEET_W = 210, SHEET_H = 297, BOTTOM_MM = 6, PX = 25.4 / 96;
    const ADV = 0.6;                                  // advance of the fonts, em
    const ASC = 1.025, DESC = 0.275;                  // hhea metrics of IBM Plex Mono, em
    const SUP_SHIFT = 0.40, SUB_SHIFT = 0.20;         // raise / lower of the indexes, in line fonts
    const PITCH = { elite: 10 / 12, condensed: 10 / 17.14 };

    function geometry(profile, linesOnPage) {
        const cpi = (profile.font && profile.font.cpi) || 10, lpi = (profile.font && profile.font.lpi) || 6;
        const lineMm = 25.4 / lpi, sizeMm = 25.4 / cpi / ADV;
        const top = (profile.page && profile.page.topMm) || 8;
        const avail = SHEET_H - top - BOTTOM_MM;
        const lines = linesOnPage || Math.floor(avail / lineMm);
        const lh = Math.min(lineMm, avail / lines);
        const fs = lh * (sizeMm / lineMm);
        return { top, lh, fs, cell: ADV * fs };
    }

    function parseColor(c, fallback) {
        if (!c) return fallback;
        c = String(c).trim().toLowerCase();
        if (c === 'transparent') return null;
        let m = /^#([0-9a-f]{3})$/.exec(c);
        if (m) return '#' + m[1].split('').map(x => x + x).join('');
        m = /^#([0-9a-f]{6})$/.exec(c);
        if (m) return c;
        m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?\s*\)$/.exec(c);
        if (m) { if (m[4] !== undefined && +m[4] === 0) return null; return '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join(''); }
        return fallback;
    }

    // the css of a user font (profile.user.userN) -> the effects we can draw
    function parseUserCss(css) {
        const o = {};
        for (const decl of String(css || '').split(';')) {
            const i = decl.indexOf(':'); if (i < 0) continue;
            const k = decl.slice(0, i).trim().toLowerCase(), v = decl.slice(i + 1).trim();
            if (k === 'color') o.color = v;
            else if (k === 'background' || k === 'background-color') o.background = v;
            else if (k === 'text-shadow') { const m = /(-?[\d.]+)px\s+(-?[\d.]+)px\s+[\d.]+(?:px)?\s+(.+)/.exec(v); if (m) o.shadow = { dx: +m[1] * PX, dy: +m[2] * PX, color: m[3] }; }
            else if (k === '-webkit-text-stroke') { const m = /([\d.]+)px\s+(.+)/.exec(v); if (m) o.stroke = { width: +m[1] * PX, color: m[2] }; }
            else if (k === 'transform') { const m = /scale\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/.exec(v); if (m) o.scale = [+m[1], +m[2]]; }
        }
        return o;
    }

    function pageLayout(pageEl, profile, opts = {}) {
        const fonts = opts.fonts;
        const supports = new Set(profile.supports || []);
        const lines = parseFloat(pageEl.style.getPropertyValue('--c602-lines')) || 0;
        const g = geometry(profile, lines);
        const ink = parseColor(profile.ink, '#000000');
        const pageColor = parseColor(profile.page && profile.page.color, '#ffffff');
        const sheet = { widthMm: SHEET_W, heightMm: SHEET_H, background: pageColor && pageColor !== '#ffffff' && pageColor !== '#fff' ? pageColor : null, runs: [], rects: [], rules: [], images: [], geometry: g };
        const users = {};
        for (const k of ['user1', 'user2', 'user3', 'user4', 'user5', 'user6']) if (supports.has(k)) users[k] = parseUserCss(profile.user && profile.user[k]);

        let row = 0, rowTop = g.top, col = 0, lineRows = 1;     // col in mm from the left edge
        const flush = [];

        function styleOf(stack) {
            const s = { bold: false, italic: false, underline: false, wide: false, high: false, big: false, sup: false, sub: false, pitch: 1, user: null };
            for (const cls of stack) {
                if (cls === 'bold' && supports.has('bold')) s.bold = true;
                else if (cls === 'italic' && supports.has('italic')) s.italic = true;
                else if (cls === 'underline' && supports.has('underline')) s.underline = true;
                else if (cls === 'wideFont' && supports.has('wide')) s.wide = true;
                else if (cls === 'highFont' && supports.has('high')) s.high = true;
                else if (cls === 'bigFont' && supports.has('big')) s.big = true;
                else if (cls === 'upperIndex' && supports.has('upperIndex')) { s.sup = true; s.sub = false; }
                else if (cls === 'lowerIndex' && supports.has('lowerIndex')) { s.sub = true; s.sup = false; }
                else if (cls === 'elite' && supports.has('elite')) s.pitch = PITCH.elite;
                else if (cls === 'condensed' && supports.has('condensed')) s.pitch = PITCH.condensed;
                else if (/^user[1-6]$/.test(cls) && users[cls]) s.user = users[cls];
            }
            return s;
        }

        // The text stands at the TOP of its line box and the gap of the line (@LH 1.5 or 2) is below it, as T602 feeds the paper after the line (measured:
        // the first line of a page is at the same place with every @LH, and the step to the next normal line is the @LH of the line above it). A line
        // that is high or big needs two lines above its baseline: its baseline is max(gap of the line above, 2) lines below the baseline above.
        const A = (ASC + DESC) * g.fs;
        let lineMax = g.lh, lineStart = 0, lineUp = 0;    // lineUp: how much higher the doubled glyphs of the line are drawn (--c602-up of the writer)
        function placeY(c, top) {                       // baseline of the cell c on a line starting at `top`
            const st = c.st;
            let y = top + (g.lh - A) / 2 + ASC * g.fs;
            if (st.high || st.big) {
                const yo = -(g.lh / 2 - 0.375 * g.fs);
                y = top + yo + 2 * ((y - top) - yo);     // doubled down from the baseline above: one line below a normal baseline ...
                y -= c.lineUp * g.lh;   // ... minus what the gap above already moved the paper beyond one line
            }
            if (st.sup) y -= SUP_SHIFT * g.fs;           // the same numbers as 602.css (vertical-align of the indexes)
            if (st.sub) y += SUB_SHIFT * g.fs;
            const u = st.user;
            if (u && u.scale) { const yBottom = top + g.lh; y = yBottom + u.scale[1] * (y - yBottom); }
            return y;
        }
        const faces = new Map();                              // (code point, bold, italic) -> font face: a text has few different ones
        function faceOf(ch, st) {
            if (!fonts) return null;
            const cp = ch.codePointAt(0), key = cp * 4 + (st.bold ? 2 : 0) + (st.italic ? 1 : 0);
            let f = faces.get(key);
            if (f === undefined) { f = fonts.resolve(cp, { bold: st.bold, italic: st.italic }); faces.set(key, f); }
            return f;
        }
        const NO_USER_FONT = { color: null };                 // shared by all cells without a user font (never changed)
        function addChar(ch, st) {
            const wideF = st.wide || st.big;
            const adv = g.cell * st.pitch * (wideF ? 2 : 1);
            const small = (st.sup || st.sub) ? 0.6 : 1;
            let size = g.fs * st.pitch * small;
            if (st.sup || st.sub) size = g.fs * 0.6;
            let sx = wideF ? 2 : 1, sy = st.high || st.big ? 2 : 1;
            let color = ink;
            const x = col;
            const u = st.user;
            let eff = NO_USER_FONT;
            let advVisual = adv;
            if (u) {
                if (u.color !== undefined) color = parseColor(u.color, color);
                if (u.scale) {                          // transform:scale with the origin left bottom of the line box
                    sx *= u.scale[0]; sy *= u.scale[1];
                    advVisual = adv * u.scale[0];             // the drawing is scaled, the layout is not
                }
                eff = { color: null, u };
            }
            return { ch, x, y: 0, adv: advVisual, size, sx, sy, color, st, face: faceOf(ch, st), eff, advLayout: advVisual, row, rowTop, lineUp };   // a scaled user font moves the following text, as in the browser
        }
        function closeLine() {                           // the line is complete: its box height is known, the glyphs get their baselines
            for (let i = lineStart; i < flush.length; i++) { flush[i].y = placeY(flush[i], flush[i].rowTop); flush[i].boxH = lineMax; }
            lineStart = flush.length;
        }

        function walk(node, stack, running, st) {           // st = styleOf(stack), worked out once per element, not once per text node
            for (const child of node.childNodes) {
                if (child.nodeType === 3) {
                    for (const ch of child.textContent) {
                        const cell = addChar(ch, st);
                        flush.push(cell);
                        col += cell.advLayout;
                    }
                } else if (child.nodeType === 1) {
                    const tag = child.tagName;
                    if (tag === 'BR') {
                        closeLine();
                        lineUp = 0;
                        rowTop += lineRows > 1 ? lineRows * g.lh : lineMax; row += lineRows; lineRows = 1; col = 0; lineMax = g.lh;
                        continue;
                    }
                    const cls = (child.getAttribute('class') || '').split(/\s+/);
                    if (cls.includes('lineMark') || cls.includes('tallMark')) {      // the boxes that the writer adds (602domWriter.js): --c602-box lines tall
                        const m = /--c602-box:\s*([\d.]+)/.exec(child.getAttribute('style') || '');
                        const f = m ? parseFloat(m[1]) : 1;
                        lineMax = Math.max(lineMax, g.lh * f);
                    }
                    if (cls.includes('highFont') || cls.includes('bigFont')) lineUp = parseFloat(child.style.getPropertyValue('--c602-up')) || 0;
                    if (cls.includes('picture')) { picture(child); continue; }
                    const inner = stack.concat(cls);
                    walk(child, inner, running || cls.includes('running'), styleOf(inner));
                }
            }
        }

        function picture(box) {
            const w = parseFloat(box.style.getPropertyValue('--pic-w')) || 20, h = parseFloat(box.style.getPropertyValue('--pic-h')) || 5;
            const left = parseFloat(box.style.marginLeft) || 0;
            const img = box.querySelector('img');
            const label = box.querySelector('.pictureLabel');
            const x = col + left * g.cell;
            const im = { x, y: rowTop - (parseFloat(box.style.getPropertyValue('--pic-up')) || 0) * g.lh, w: w * g.cell, h: h * g.lh, rotation: 0, inverse: false, src: null, placeholder: !img, label: label ? label.textContent : '' };
            if (img) {
                im.src = img.getAttribute('src');
                const m = /rot(\d+)/.exec(img.getAttribute('class') || ''); im.rotation = m ? +m[1] : 0;
                im.inverse = /invert/.test(img.getAttribute('style') || '');
            }
            sheet.images.push(im);
            col = x + w * g.cell; lineRows = Math.max(lineRows, h);
        }

        walk(pageEl, [], false, styleOf([]));
        closeLine();

        // ---- the glyph cells -> runs (same font, style and baseline, consecutive columns); blanks inside a run are kept, blanks at its ends are
        // dropped unless they are underlined or filled
        const same = (a, b) => a.row === b.row && a.y === b.y && a.size === b.size && a.sx === b.sx && a.sy === b.sy && a.color === b.color &&
            a.face === b.face && a.st.underline === b.st.underline && a.eff.u === b.eff.u && a.adv === a.advLayout && b.adv === b.advLayout &&
            Math.abs(a.x + a.advLayout - b.x) < 1e-6 && Math.abs(a.adv - b.adv) < 1e-6;
        const runs = [];
        let run = null;
        for (const c of flush) {
            const keepBlank = c.st.underline || (c.eff.u && c.eff.u.background);
            if (run && same(run.last, c)) { run.cells.push(c); run.last = c; continue; }
            if (c.ch === ' ' && !keepBlank) { run = null; continue; }
            run = { cells: [c], last: c }; runs.push(run);
        }
        for (const r of runs) {                           // trim blanks at the end of runs that need no blanks
            const keep = r.cells[0].st.underline || (r.cells[0].eff.u && r.cells[0].eff.u.background);
            if (!keep) while (r.cells.length && r.cells[r.cells.length - 1].ch === ' ') r.cells.pop();
        }
        for (let i = runs.length - 1; i >= 0; i--) if (!runs[i].cells.length) runs.splice(i, 1);
        for (const r of runs) {
            const c0 = r.cells[0], n = r.cells.length, st = c0.st, u = c0.eff.u;
            const text = r.cells.map(c => c.ch).join('');
            const x1 = c0.x + n * c0.adv;
            if (u && u.background) {
                const bg = parseColor(u.background, null);
                if (bg) sheet.rects.push({ x: c0.x, y: c0.rowTop + (g.lh - (ASC + DESC) * g.fs) / 2, w: n * c0.adv / c0.sx * (c0.st.wide || c0.st.big ? c0.sx : 1) * 1, h: (ASC + DESC) * g.fs, color: bg });
            }
            if (st.underline) {
                sheet.rules.push({ x1: c0.x, x2: x1, y: c0.y + 0.14 * c0.size * c0.sy, thickness: (st.bold ? 0.1 : 0.06) * c0.size * c0.sy, color: c0.color || ink });
            }
            if (c0.color === null && !(u && u.stroke)) continue;      // transparent and not outlined: invisible
            const base = { x: c0.x, y: c0.y, text, face: c0.face ? c0.face.key : null, font: c0.face ? c0.face.font : null, size: c0.size, sx: c0.sx, sy: c0.sy, adv: c0.adv, color: c0.color };
            if (u && u.shadow) sheet.runs.push({ ...base, x: base.x + u.shadow.dx, y: base.y + u.shadow.dy, color: parseColor(u.shadow.color, '#888888'), shadowOf: true });
            const run2 = { ...base };
            if (u && u.stroke) { run2.stroke = { color: parseColor(u.stroke.color, '#000000'), width: u.stroke.width }; if (c0.color === null) run2.color = null; }
            if (run2.face) sheet.runs.push(run2);
        }
        return sheet;
    }

    function pages(pageEls, profile, opts) { return [...pageEls].map(p => pageLayout(p, profile, opts)); }
    return { geometry, pageLayout, pages, parseColor, parseUserCss };
})();

if (typeof module !== 'undefined') module.exports = { T602Layout };
