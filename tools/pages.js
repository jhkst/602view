// Print the page structure our DOM writer produces for a T602 file (for comparison with real T602 print).
// Usage: node tools/pages.js file.602  -> JSON [[line,...] per page]
const { JSDOM } = require('jsdom');
global.document = new JSDOM('<div id=c></div>').window.document;
const { DOMWriter } = require('../602domWriter.js');
/* global document */
const { T602Reader, FontStyle } = require('../602reader.js');
global.FontStyle = FontStyle; global.LineHeight = { SINGLE: 6, ONE_HALF: 4, DOUBLE: 3 };
const b = require('fs').readFileSync(process.argv[2]);
const el = document.getElementById('c'); const w = new DOMWriter(el);
console.warn = console.info = console.debug = console.log = () => {};
new T602Reader(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).render(w);
process.stdout.write(JSON.stringify([...el.querySelectorAll('.page')].map(p => p.innerHTML.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').split('\n'))) + '\n');
