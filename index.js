'use strict';
// Library entry point: `require('602view')`. Everything works in Node without a browser (the DOM writer runs on a small DOM of its own, 602minidom.js, so there is no dependency at all).
//   const t602 = require('602view');
//   const text = t602.toText(fs.readFileSync('letter.602'));            // plain text
//   const html = t602.toHtml(buf, { profile: 'a4-paper', cyrillic: false });
//   t602.toPdf(buf, 'letter.pdf');                                      // needs an installed Chrome/Chromium
// The reader (602reader.js) and the data modules (profiles, images, merge) are also usable on their own, e.g. in a browser.
const reader = require('./602reader.js');
const { T602Profiles } = require('./602profiles.js');
const { T602Images } = require('./602images.js');
const { T602Merge } = require('./602merge.js');
const { DOMWriter } = require('./602domWriter.js');
const exporter = require('./602export.js');

module.exports = {
    ...exporter,                       // render, toText, toHtml, toPdf, toPng, pageText, encodePng, pictureLoader, findChrome
    T602Reader: reader.T602Reader,
    LineFileReader: reader.LineFileReader,
    NotT602Error: reader.NotT602Error,
    identifyForeignFormat: reader.identifyForeignFormat,
    Charset: reader.Charset,
    CharsetMode: reader.CharsetMode,
    CharsetTable: reader.CharsetTable,
    FontStyle: reader.FontStyle,
    DOMWriter,
    T602Profiles,
    T602Images,
    T602Merge,
};
