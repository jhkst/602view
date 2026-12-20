'use strict';
// Rendering of a T602 document without a browser: the same reader / DOM writer / printer profiles as the viewer (on a small DOM of its own, 602minidom.js: no jsdom),
// producing plain text, a self-contained HTML page, and PDF, SVG and PNG, all three drawn by this package itself (602layout.js, 602pdf.js,
// 602svg.js, 602raster.js: no browser, no poppler). PDF and PNG can also be made by an installed Chrome (engine: 'chrome'), which is kept as
// the reference the native output is compared with (tools/compare-engines.js).
// Used by bin/602view.js; the functions can also be used from other programs:
//   const { render, toText, toHtml, toPdf } = require('./602export.js');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const { T602Reader, CharsetMode } = require('./602reader.js');
const { T602Profiles } = require('./602profiles.js');
const { T602Images } = require('./602images.js');
const { T602Merge } = require('./602merge.js');
const { T602Layout } = require('./602layout.js');
const { T602Fonts } = require('./602fonts.js');
const { T602Pdf } = require('./602pdf.js');
const { T602Svg } = require('./602svg.js');
const { T602Raster } = require('./602raster.js');
const { T602Png } = require('./602png.js');

const ROOT = __dirname;
const IMAGE_MIME = { bmp: 'image/bmp', png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// ---- pictures: found by file name (case-insensitive) next to the document, delivered as data URIs
function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function encodePng(img) { // RGBA image from 602images.js -> PNG bytes
    const raw = Buffer.alloc((img.width * 4 + 1) * img.height);
    for (let y = 0; y < img.height; y++) {
        raw[y * (img.width * 4 + 1)] = 0;
        Buffer.from(img.rgba.buffer, img.rgba.byteOffset + y * img.width * 4, img.width * 4).copy(raw, y * (img.width * 4 + 1) + 1);
    }
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(img.width, 0); ihdr.writeUInt32BE(img.height, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function pictureLoader(dirs, loaderOpts) {
    const faithful = !!(loaderOpts && loaderOpts.t602Only);
    const cache = new Map();
    return function pictureUrl(name) {
        // a .PI line may name a DOS path (C:\OBR\LOGO.TIF): only the file name is looked for, and only in the given directories
        const key = String(name).split(/[\\/]/).pop().toUpperCase();
        if (cache.has(key)) return cache.get(key);
        let url = null;
        for (const dir of dirs) {
            let file = null;
            try { file = fs.readdirSync(dir).find(f => f.toUpperCase() === key); } catch (e) { /* no such directory */ }
            if (!file) continue;
            const bytes = fs.readFileSync(path.join(dir, file));
            try {
                if (faithful) {                       // only what the original Text602 shows; the rest becomes the framed placeholder
                    const why = T602Images.t602Shows(file, new Uint8Array(bytes).buffer);
                    if (why) { process.emitWarning('picture ' + file + ' is not shown (' + why + ')'); break; }
                }
                if (T602Images.needsDecoder(file) || (faithful && /\.bmp$/i.test(file))) {       // faithful: our own reading of a 1 bit BMP (the browser would use its palette)
                    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                    url = 'data:image/png;base64,' + encodePng(T602Images.decode(file, ab, { t602: faithful })).toString('base64');
                } else {
                    const mime = IMAGE_MIME[path.extname(file).slice(1).toLowerCase()];
                    if (mime) url = 'data:' + mime + ';base64,' + bytes.toString('base64');
                }
            } catch (e) { process.emitWarning('picture ' + file + ' cannot be shown: ' + e.message); }
            break;
        }
        cache.set(key, url);
        return url;
    };
}

// A form (@DF name.DBF) is merged with the data file found (case-insensitive) in opts.dataDirs; without it the form is shown as it is.
function mergeData(ab, opts) {
    let name;
    try { name = T602Merge.dataFileName(ab); } catch (e) { return ab; }
    if (!name) return ab;
    const base = name.split(/[\\/]/).pop();
    for (const dir of opts.dataDirs || []) {
        let file = null;
        try { file = fs.readdirSync(dir).find(f => f.toUpperCase() === base.toUpperCase()); } catch (e) { /* no such directory */ }
        if (!file) continue;
        const bytes = fs.readFileSync(path.join(dir, file));
        return T602Merge.mergeForm(ab, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), { includeDeleted: !!opts.includeDeleted });
    }
    process.emitWarning('the form takes its data from ' + name + ', which was not found (see --data); showing the form unmerged');
    return ab;
}

// user fonts that the profile draws wider (transform: scale(x, y)): the headless render cannot measure them
function userScaleOf(profile) {
    const o = {};
    for (const [k, css] of Object.entries(profile.user || {})) {
        if (!(profile.supports || []).includes(k)) continue;
        const m = /scale\(\s*([\d.]+)\s*,/.exec(css || '');
        if (m && +m[1] !== 1) o[k] = +m[1];
    }
    return o;
}

// ---- render: returns { container, pages, document, profile }
// The page is built in a small DOM of our own (602minidom.js) that is just enough for the DOM writer and the layout: no jsdom, no browser. With
// opts.dom = 'jsdom' the same code runs on jsdom, the reference the mini DOM is compared with (test/minidom.test.js). One document serves all renders;
// each render gets a container element of its own and dispose() removes it.
const docs = {};
function sharedDocument(kind) {
    if (kind === 'jsdom') {
        if (!docs.jsdom) {
            // every new jsdom window leaks about half a megabyte, so one window serves all renders
            const { JSDOM } = (() => { try { return require('jsdom'); } catch (e) { throw new Error('the package "jsdom" is needed for dom: "jsdom" (npm install --save-dev jsdom)', { cause: e }); } })();
            docs.jsdom = new JSDOM('<!doctype html><html><body></body></html>').window.document;
        }
        return docs.jsdom;
    }
    return docs.mini || (docs.mini = require('./602minidom.js').createDocument());
}
function render(input, opts = {}) {
    const doc = sharedDocument(opts.dom);
    const container = doc.createElement('div');
    container.id = 't602';
    doc.body.appendChild(container);
    const silent = { warn() {}, info() {}, debug() {}, log() {} };      // the diagnostics of the reader and writer are not for the user of the converter
    try {
        const { DOMWriter } = require('./602domWriter.js');
        const profile = opts.profile && typeof opts.profile === 'object' ? opts.profile : T602Profiles.get(opts.profile || T602Profiles.DEFAULT);   // an id, or a profile object
        container.setAttribute('data-t602-profile', profile.id);
        const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        const leftColumns = opts.leftColumns !== undefined ? opts.leftColumns : profile.leftColumns;
        const writer = new DOMWriter(container, {
            charFilter: profile.stripDiacritics ? T602Profiles.plainChar : null,
            leftColumns,
            userScaleX: userScaleOf(profile),
            log: silent,
            pictureUrl: opts.pictureDirs ? pictureLoader(opts.pictureDirs, { t602Only: opts.t602Pictures }) : null,
        });
        const reader = new T602Reader(mergeData(ab, opts));
        reader.log = silent;
        reader.setCharsetMode(opts.cyrillic ? CharsetMode.CYRILLIC : CharsetMode.LATIN);
        reader.render(writer);
        // dispose(): removes the container from the shared jsdom document; a program that renders many documents must call it
        return { container, pages: [...container.querySelectorAll('.page')], document: doc, profile, dispose: () => container.remove() };
    } catch (e) {
        container.remove();                       // a document that cannot be read must not stay in the shared jsdom document
        throw e;
    }
}

// ---- plain text
function pageText(page) {
    const out = [];
    let blank = false;       // a high or big line after a line of single height needs one more line of paper: the text form has a blank line there
    const walk = node => {
        for (const n of node.childNodes) {
            if (n.nodeType === 3) out.push(n.nodeValue);
            else if (n.nodeName === 'BR') { out.push('\n'); if (blank) out.push('\n'); blank = false; }
            else if (n.classList && n.classList.contains('tallMark')) { if (parseFloat(n.style.getPropertyValue('--c602-extra')) >= 0.75) blank = true; }
            else if (n.classList && n.classList.contains('picture')) {
                const h = parseInt(n.style.getPropertyValue('--pic-h'), 10) || 1;
                out.push('[' + (n.title || 'picture') + ']' + '\n'.repeat(Math.max(0, h - 1)));
            } else walk(n);
        }
    };
    walk(page);
    return out.join('').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
}
function toText(input, opts = {}) {
    const r = render(input, { leftColumns: 0, ...opts });
    try { return r.pages.map(pageText).join(opts.pageSeparator !== undefined ? opts.pageSeparator : '\f\n') + '\n'; } finally { r.dispose(); }
}

// ---- self-contained HTML
function fontFaces(embed) {
    const faces = [['Regular', 400, 'normal'], ['Bold', 700, 'normal'], ['Italic', 400, 'italic'], ['BoldItalic', 700, 'italic']];
    return faces.map(([f, w, st]) => {
        const file = path.join(ROOT, 'fonts', 'IBMPlexMono-' + f + '.woff2');
        const src = embed ? 'data:font/woff2;base64,' + fs.readFileSync(file).toString('base64') : 'local("IBM Plex Mono")';
        return `@font-face{font-family:'IBM Plex Mono';src:url(${src})${embed ? " format('woff2')" : ''};font-weight:${w};font-style:${st};}`;
    }).join('\n');
}
function toHtml(input, opts = {}) {
    const r = render(input, opts);
    try { return htmlOf(r, opts); } finally { r.dispose(); }
}
function htmlOf(r, opts) {
    const css = fs.readFileSync(path.join(ROOT, '602.css'), 'utf8').replace(/^@font-face.*$/gm, '');
    const scope = '[data-t602-profile="' + r.profile.id + '"]';
    const title = (opts.title || 'T602 document').replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;'));
    return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="UTF-8">
<meta name="generator" content="602view">
${opts.embedFonts === false ? '' : '<!-- Embedded font: IBM Plex Mono, copyright IBM Corp., SIL Open Font License 1.1 (https://openfontlicense.org) -->\n'}<title>${title}</title>
<style>
${opts.embedFonts === false ? '' : fontFaces(true)}
${css}
${T602Profiles.css(r.profile, scope)}
body { margin: 0; padding: 18px 12px 40px; background: #e6eaf0; }
@media print { body { padding: 0; background: none; } }
</style>
</head>
<body>
${r.container.outerHTML}
</body>
</html>
`;
}

// ---- PDF / PNG through an installed Chrome / Chromium
// ---- the sheets of the native writers: the page description (602layout.js) with the pictures decoded
let fontCache = null;
function sheets(input, opts = {}) {
    const r = render(input, opts);
    fontCache = fontCache || T602Fonts.load();
    let list;
    try { list = T602Layout.pages(r.pages, r.profile, { fonts: fontCache }); } finally { r.dispose(); }
    for (const sheet of list) for (const im of sheet.images) if (im.src && !im.picture) im.picture = T602Png.fromDataUri(im.src);
    return list;
}
function toPdfBytes(input, opts = {}) { return T602Pdf.build(sheets(input, opts), { title: opts.title }); }
function toSvgPages(input, opts = {}) { return sheets(input, opts).map(sh => T602Svg.page(sh, { title: opts.title })); }
function toPngPages(input, opts = {}) { return sheets(input, opts).map(sh => T602Png.encode(T602Raster.render(sh, { dpi: opts.dpi || 100 }))); }
function writePages(outPrefix, ext, pages) {
    const files = [];
    pages.forEach((data, i) => { const f = path.resolve(outPrefix) + '-' + (i + 1) + '.' + ext; fs.writeFileSync(f, data); files.push(path.basename(f)); });
    return files;
}

function findChrome() {
    const names = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean);
    for (const n of names) {
        const r = spawnSync(n, ['--version'], { encoding: 'utf8' });
        if (!r.error && r.status === 0) return n;
    }
    return null;
}
function toPdf(input, outFile, opts = {}) {
    if ((opts.engine || 'native') === 'native') { fs.writeFileSync(outFile, toPdfBytes(input, opts)); return; }
    const chrome = findChrome();
    if (!chrome) throw new Error('PDF output needs Google Chrome or Chromium (set CHROME_BIN to its path)');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '602view-'));
    try {
        const html = path.join(tmp, 'doc.html');
        fs.writeFileSync(html, toHtml(input, opts));
        const r = spawnSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--no-pdf-header-footer', '--print-to-pdf=' + path.resolve(outFile), 'file://' + html], { encoding: 'utf8' });
        if (!fs.existsSync(outFile)) throw new Error('Chrome did not write the PDF: ' + (r.stderr || '').split('\n').slice(-3).join(' '));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function toSvg(input, outPrefix, opts = {}) { return writePages(outPrefix, 'svg', toSvgPages(input, opts)); }
function toPng(input, outPrefix, opts = {}) {
    if ((opts.engine || 'native') === 'native') return writePages(outPrefix, 'png', toPngPages(input, opts));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '602view-'));
    try {
        const pdf = path.join(tmp, 'doc.pdf');
        toPdf(input, pdf, opts);
        const r = spawnSync('pdftoppm', ['-r', String(opts.dpi || 100), '-png', pdf, path.resolve(outPrefix)], { encoding: 'utf8' });
        if (r.error) throw new Error('PNG output needs pdftoppm (poppler-utils)');
        return fs.readdirSync(path.dirname(path.resolve(outPrefix))).filter(f => f.startsWith(path.basename(outPrefix) + '-') && f.endsWith('.png'));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { render, sheets, toText, toHtml, toPdf, toPdfBytes, toSvg, toSvgPages, toPng, toPngPages, pageText, encodePng, pictureLoader, findChrome };
