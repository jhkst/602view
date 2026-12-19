'use strict';
// The fonts of the native writers: IBM Plex Mono (fonts/native/IBMPlexMono-*.ttf) and, for the few characters it does not have, a cut of
// DejaVu Sans Mono (DejaVuSansMono-*-fallback.ttf). Made by tools/make-pdf-fonts.py.
//   const fonts = T602Fonts.load();                       // Node: reads the files next to this module
//   const face = fonts.resolve(0x41, { bold: true });     // -> { key: 'plex-bold', font: <T602Ttf font> } (or null for an unknown character)
const T602Fonts = (() => {
    const STYLE_NAMES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
    const styleIndex = (bold, italic) => (bold ? 1 : 0) + (italic ? 2 : 0);

    function fromBuffers(buffers, parseTtf) {   // buffers: { 'IBMPlexMono-Regular.ttf': Uint8Array, ... }
        const faces = [];                       // faces[i] = [plex, fallback] for style i
        for (let i = 0; i < 4; i++) {
            const plex = parseTtf(buffers[`IBMPlexMono-${STYLE_NAMES[i]}.ttf`]);
            const fb = buffers[`DejaVuSansMono-${STYLE_NAMES[i]}-fallback.ttf`] ? parseTtf(buffers[`DejaVuSansMono-${STYLE_NAMES[i]}-fallback.ttf`]) : null;
            faces.push([{ key: 'plex-' + STYLE_NAMES[i].toLowerCase(), font: plex }, fb && { key: 'dejavu-' + STYLE_NAMES[i].toLowerCase(), font: fb }]);
        }
        return {
            faces: faces.flat().filter(Boolean),
            resolve(cp, style = {}) {
                const [plex, fb] = faces[styleIndex(style.bold, style.italic)];
                if (plex.font.has(cp)) return plex;
                if (fb && fb.font.has(cp)) return fb;
                const q = cp === 0x20 ? null : plex.font.has(0x3F) ? plex : null;     // unknown character: a question mark
                return q;
            },
        };
    }

    function load(dir) {
        const fs = require('fs'), path = require('path');
        const { T602Ttf } = require('./602ttf.js');
        const d = dir || path.join(__dirname, 'fonts', 'native');
        const buffers = {};
        for (const f of fs.readdirSync(d)) if (/\.ttf$/.test(f)) buffers[f] = new Uint8Array(fs.readFileSync(path.join(d, f)));
        return fromBuffers(buffers, b => T602Ttf.parse(b));
    }

    return { load, fromBuffers, STYLE_NAMES };
})();

if (typeof module !== 'undefined') module.exports = { T602Fonts };
