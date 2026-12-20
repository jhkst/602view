// Printer profiles: how a T602 document is rendered. The built-in format is plain data (JSON-serialisable);
// "clean" is the default. The capability lists and the meaning of the user fonts (UZV 1-6) were taken from
// the .DST printer definition files shipped with T602 (see docs/FORMAT.md, tools/dst-survey.js).
//
// Profile fields:
//   id, name, description, source     - metadata
//   page   {widthMm, color, border, shadow, paddingMm|padding, topMm, maxCh, noSheet}   - widthMm null = fluid (maxCh columns wide); on the screen the page
//          has the proportions of an A4 sheet unless noSheet is set
//   font   {family, sizePx, lineHeight}   (fluid)   or   {family, cpi, lpi}   (physical: 1 ch = 25.4/cpi mm)
//   ink, desk                         - text colour, background behind the pages
//   effect {textShadow, filter}       - e.g. dot matrix look
//   supports [...]                    - style names the "printer" can do; anything else prints as plain text
//   user   {user1..user6: css}        - printer defined meaning of the user fonts (only if supports 'userN')
//   stripDiacritics                   - printer without Czech letters
//   leftColumns                       - blank columns left of the text (default 5 = T602 print dialog)
//   font.weight                       - base font weight; extraCss - raw css appended for the profile (scope is prefixed)
const T602Profiles = (() => {
    const ALL_STYLES = ['bold', 'italic', 'underline', 'wide', 'high', 'big', 'upperIndex', 'lowerIndex', 'elite', 'condensed'];
    const USER = ['user1', 'user2', 'user3', 'user4', 'user5', 'user6'];
    const MONO = "'IBM Plex Mono', 'DejaVu Sans Mono', 'Liberation Mono', Menlo, Consolas, monospace";
    const COURIER = "'Courier Prime', 'Courier New', Courier, monospace";
    const PLEX_ADVANCE = 0.6; // advance width of the monospace fonts above, in em

    const physical = { widthMm: 210, color: '#fff', border: '1px solid #c9ccd1', shadow: '0 1px 6px rgba(0,0,0,.25)', paddingMm: 0, topMm: 8 };

    const profiles = [
        {
            id: 'clean', name: 'Clean (default)', source: 'built-in',
            description: 'Readable on screen: white pages on a quiet background, all text styles, no printer limitations.',
            page: { widthMm: null, color: '#ffffff', border: 'none', shadow: '0 1px 2px rgba(20,30,50,.10), 0 8px 24px rgba(20,30,50,.08)', padding: '36px 44px 40px', topMm: 0, maxCh: 80, radius: '3px' },
            font: { family: MONO, sizePx: 15.3846, lineHeight: 1.3 }, // 1.3 em = height of the box drawing glyphs, and exactly 20 px per line (no rounding gaps): frames stay unbroken
            ink: '#20242b', desk: '#e6eaf0', running: '#8b93a1',
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'editor', name: 'T602 editor (screen)', source: 'observed in T602 3.1',
            description: 'Looks like the text window of the original editor: bold text on an 8 x 15 pixel grid, black on white, text at the left edge. (Editor-only marks such as the end of line sign are deliberately not drawn.)',
            page: { widthMm: null, color: '#ffffff', border: '1px solid #000', shadow: 'none', padding: '3px 4px', topMm: 0, maxCh: 80, noSheet: true },
            font: { family: MONO, sizePx: 13.333, lineHeight: 15 / 13.333, weight: 700 },
            ink: '#000', desk: '#0a7d7d',
            leftColumns: 0, // the editor has no print margin
            extraCss: '.c602.bold{text-shadow:.6px 0 0 currentColor} .c602.page{outline:2px solid #055}',
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'a4-paper', name: 'A4 paper (10 cpi, 6 lpi)', source: 'built-in',
            description: 'True size A4 sheet, Courier-like 10 characters per inch and 6 lines per inch, as a clean laser printout.',
            page: physical, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#000', desk: '#8e939c',
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'epson9-draft', name: 'Epson 9-pin, draft', source: 'DST: EPS9__DG',
            description: '9-pin dot matrix in draft quality on A4 tractor paper. Graphics driver: all text styles, no user fonts (they print as normal text).',
            page: { ...physical, color: '#fbfbf6' }, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#34363c', desk: '#7d828c',
            effect: { textShadow: '0.35px 0 0 rgba(30,32,38,.55), 0 0.35px 0 rgba(30,32,38,.35)' },
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'epson24-lq', name: 'Epson 24-pin, letter quality', source: 'DST: EPS24_LG',
            description: '24-pin dot matrix in letter quality: denser dots, same layout.',
            page: { ...physical, color: '#fdfdf9' }, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#1c1e23', desk: '#7d828c',
            effect: { textShadow: '0.2px 0 0 rgba(20,22,28,.6)' },
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'hp-laserjet', name: 'HP LaserJet II (PCL)', source: 'DST: LJ_2',
            description: 'Laser printer with downloaded Courier: all text styles, no user fonts.',
            page: physical, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#0b0b0b', desk: '#8e939c',
            supports: ALL_STYLES, user: {},
        },
        {
            id: 'canon-lbp', name: 'Canon LBP-4 Plus (CaPSL)', source: 'DST: LBP4_CUR',
            description: 'Laser with user fonts: 1 shadow, 2 enlarged 200 %, 3 outline, 4 background, 5 black/white reverse, 6 filled.',
            page: physical, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#0b0b0b', desk: '#8e939c',
            supports: [...ALL_STYLES, ...USER],
            user: {
                user1: 'text-shadow: 1px 1px 0 #9aa0a8;',
                user2: 'display:inline-block; transform-origin:left bottom; transform:scale(2,2);',
                user3: 'color:transparent; -webkit-text-stroke:0.6px #000;',
                user4: 'background:#d9dce1;',
                user5: 'background:#000; color:#fff;',
                user6: 'background:#000; color:#000;',
            },
        },
        {
            id: 'bubblejet-lq', name: 'Canon BubbleJet BJ10sx (Epson LQ mode)', source: 'DST: BJ10SXEK',
            description: 'Inkjet where the user fonts mean: 1 outline, 2 shadow, 3 outline+shadow, 4 double height, 5 double width, 6 both.',
            page: physical, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#15171c', desk: '#8e939c',
            supports: [...ALL_STYLES, ...USER],
            user: {
                user1: 'color:transparent; -webkit-text-stroke:0.6px #15171c;',
                user2: 'text-shadow: 1px 1px 0 #8a8f98;',
                user3: 'color:transparent; -webkit-text-stroke:0.6px #15171c; text-shadow: 1px 1px 0 #8a8f98;',
                user4: 'display:inline-block; transform-origin:left bottom; transform:scale(1,2);',
                user5: 'display:inline-block; transform-origin:left bottom; transform:scale(2,1);',
                user6: 'display:inline-block; transform-origin:left bottom; transform:scale(2,2);',
            },
        },
        {
            id: 'starjet-color', name: 'StarJet SJ-144 (colour)', source: 'DST: SJ144_ME',
            description: 'Colour inkjet: user fonts are colours: 1 red, 2 blue, 3 violet, 4 yellow, 5 orange, 6 green.',
            page: physical, font: { family: COURIER, cpi: 10, lpi: 6 },
            ink: '#15171c', desk: '#8e939c',
            supports: [...ALL_STYLES, ...USER],
            user: { user1: 'color:#d62828;', user2: 'color:#1d4ed8;', user3: 'color:#7e22ce;', user4: 'color:#d4a000;', user5: 'color:#ea7a00;', user6: 'color:#15803d;' },
        },
        {
            id: 'ascii-plain', name: 'Plain text printer (no accents, no styles)', source: 'DST: XASCII__',
            description: 'Old printer without Czech letters and without text styles - what an unconfigured DOS printer produced.',
            page: physical, font: { family: "'Courier New', Courier, monospace", cpi: 10, lpi: 6 },
            ink: '#111', desk: '#8e939c',
            supports: [], user: {}, stripDiacritics: true,
        },
    ];

    // class names used by DOMWriter, and how to switch a style off again (for printers that cannot do it)
    const NEUTRAL = {
        bold: ['.bold', 'font-weight:inherit;'],
        italic: ['.italic', 'font-style:inherit;'],
        underline: ['.underline', 'text-decoration:none;'],
        wide: ['.wideFont', 'display:inline; transform:none; width:auto !important;'],
        high: ['.highFont', 'display:inline; transform:none;'],
        big: ['.bigFont', 'display:inline; transform:none; width:auto !important;'],
        upperIndex: ['.upperIndex', 'vertical-align:baseline; letter-spacing:0; font-size:1em;'],
        lowerIndex: ['.lowerIndex', 'vertical-align:baseline; letter-spacing:0; font-size:1em;'],
    };
    // 10 cpi is the base pitch; elite = 12 cpi, condensed = 17.14 cpi
    const PITCH = { elite: 10 / 12, condensed: 10 / 17.14 };

    function get(id) { return profiles.find(p => p.id === id) || profiles[0]; }
    function list() { return profiles.map(p => ({ id: p.id, name: p.name, description: p.description, source: p.source })); }

    // Printing always uses true paper metrics: the profile's own cpi/lpi, or 10 cpi / 6 lpi for the screen profile.
    // The line height shrinks when a page has more lines than fit between the top offset and the bottom of the sheet.
    const SHEET_MM = 297, BOTTOM_MM = 6;
    // The line height and the font size that make `--c602-lines` lines fit on an A4 sheet (a page with more lines than the sheet takes is squeezed).
    function fitDecl(p, userScale = 1) {
        const cpi = p.font.cpi || 10, lpi = p.font.lpi || 6;
        const sizeMm = 25.4 / cpi / PLEX_ADVANCE * userScale, lineMm = 25.4 / lpi;
        const topMm = p.page.topMm || 8;
        const avail = SHEET_MM - topMm - BOTTOM_MM;
        const ratio = (sizeMm / lineMm).toFixed(4);
        return `--c602-lh:min(${lineMm.toFixed(4)}mm,calc(${avail}mm / var(--c602-lines,${Math.floor(avail / lineMm)})));` +
            `font-size:calc(var(--c602-lh) * ${ratio});line-height:var(--c602-lh);--c602-line:var(--c602-lh);`;
    }

    // padding: top, right, bottom, left of a CSS shorthand
    function padParts(s) {
        const v = String(s || '0').trim().split(/\s+/);
        const t = v[0], r = v[1] === undefined ? t : v[1], b = v[2] === undefined ? t : v[2], l = v[3] === undefined ? r : v[3];
        return { t, r, b, l };
    }

    // On the screen a page is a sheet of paper in A4 proportions, whatever its number of lines: a physical profile is 210 mm wide and
    // gets the height of 297 mm; a fluid one (clean) is as wide as its columns plus its padding, and gets the A4 height of that width.
    // Not for the profile that shows the window of the editor (`page.noSheet`).
    function sheetCss(p, page, line, userScale) {
        const pg = p.page;
        if (pg.noSheet) return '';
        if (pg.widthMm) return `${page}{aspect-ratio:210 / 297;${fitDecl(p, userScale)}}`;
        if (!pg.maxCh) return '';
        const pd = padParts(pg.padding);
        const w = `(${pg.maxCh}ch + ${pd.l} + ${pd.r})`;
        return `${page}{box-sizing:border-box;width:calc${w};aspect-ratio:210 / 297;` +
            `--c602-line:min(${line},calc((${w} * ${(SHEET_MM / 210).toFixed(5)} - ${pd.t} - ${pd.b}) / var(--c602-lines,66)));line-height:var(--c602-line);}`;
    }

    function printCss(p, scope, userScale = 1) {
        const topMm = p.page.topMm || 8;
        return `@media print{${scope} .c602.page{${fitDecl(p, userScale)}padding:${topMm}mm 0 0 !important;` +
            `background:${p.page.color === '#ffffff' ? '#fff' : p.page.color};color:${p.ink};${p.effect && p.effect.textShadow ? '' : ''}}` +
            `${scope} .c602.running{color:inherit;}}`;
    }

    // opts (optional): { fontFamily, advance } - a font chosen by the user replaces the profile font; `advance` is its
    // character width in em, the size is scaled so that one character keeps the width of the profile's grid (10 cpi for
    // physical profiles, 0.6 em for the screen profiles), i.e. the columns do not move.
    function css(profile, scope, opts = {}) {
        const p = profile, pg = p.page;
        const userScale = opts.fontFamily && opts.advance > 0 ? PLEX_ADVANCE / opts.advance : 1;
        // the box drawing glyphs of every profile come from the bundled font (602.css, 'T602 Box'): a font of the device without them would put in another width
        const f = { ...p.font, family: opts.fontFamily ? `${opts.fontFamily}, "T602 Box", ${p.font.family}` : `"T602 Box", ${p.font.family}` };
        const page = `${scope} .c602.page`;
        const out = [];
        let size, line;
        if (f.cpi) {
            size = (25.4 / f.cpi / PLEX_ADVANCE * userScale).toFixed(4) + 'mm';
            line = (25.4 / f.lpi).toFixed(4) + 'mm';
        } else {
            size = (f.sizePx * userScale).toFixed(4).replace(/\.?0+$/, '') + 'px';
            line = (f.sizePx * f.lineHeight).toFixed(2) + 'px';
        }
        const pad = pg.paddingMm !== undefined ? `${pg.topMm || 0}mm ${pg.paddingMm}mm 0` : (pg.padding || '0');
        out.push(`${scope}{background:${p.desk};}`);
        out.push(`${page}{font-family:${f.family};font-size:${size};${f.weight ? `font-weight:${f.weight};` : ''}--c602-line:${line};line-height:${line};color:${p.ink};` +
            `background:${pg.color};border:${pg.border};box-shadow:${pg.shadow};padding:${pad};box-sizing:border-box;` +
            (pg.widthMm ? `width:${pg.widthMm}mm;` : '') + (pg.maxCh ? `box-sizing:content-box;width:${pg.maxCh}ch;max-width:none;` : '') + (pg.radius ? `border-radius:${pg.radius};` : '') + (p.running ? `--c602-running:${p.running};` : '') + (p.effect && p.effect.textShadow ? `text-shadow:${p.effect.textShadow};` : '') + `}`);
        const sheet = sheetCss(p, page, line, userScale);
        if (sheet) out.push(sheet);
        out.push(printCss(p, scope, userScale));
        if (p.extraCss) out.push(p.extraCss.replace(/\.c602/g, `${scope} .c602`));
        for (const st of Object.keys(NEUTRAL)) {
            if (!p.supports.includes(st)) out.push(`${scope} .c602${NEUTRAL[st][0]}{${NEUTRAL[st][1]}}`);
        }
        for (const st of ['elite', 'condensed']) {
            if (p.supports.includes(st)) out.push(`${scope} .c602.${st}{font-size:${(PITCH[st] * 100).toFixed(2)}%; line-height:0;}`);   // no line height of its own: a smaller font must not make the line taller
        }
        for (const u of USER) {
            if (p.supports.includes(u) && p.user[u]) out.push(`${scope} .c602.${u}{${p.user[u]}}`);
        }
        return out.join('\n');
    }

    // Apply a profile to the element that contains the pages. Returns the profile.
    function apply(container, id, opts) {
        const p = get(id);
        const scope = '[data-t602-profile="' + p.id + '"]';
        container.setAttribute('data-t602-profile', p.id);
        const doc = container.ownerDocument;
        let st = doc.getElementById('t602-profile-style');
        if (!st) {
            st = doc.createElement('style');
            st.id = 't602-profile-style';
            doc.head.appendChild(st);
        }
        st.textContent = css(p, scope, opts);
        return p;
    }

    // Letters without diacritics for printers that cannot print them
    function plainChar(ch) {
        const d = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return /[\u00c0-\uffff]/.test(d) ? ch : d;
    }

    return { DEFAULT: 'clean', list, get, css, apply, plainChar, STYLES: ALL_STYLES, USER };
})();

if (typeof module !== 'undefined') module.exports = { T602Profiles };
