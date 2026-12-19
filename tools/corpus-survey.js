// Run the reader over every T602 document found under a directory and report
// warnings/exceptions. Usage: node tools/corpus-survey.js <dir>
const fs = require('fs'), path = require('path');
const { render } = require('../test/helpers');
const counts = {};
const orig = { warn: console.warn, info: console.info, debug: console.debug, log: console.log };
console.info = console.debug = console.log = () => {};
console.warn = (...a) => { const k = a.map(String).join(' ').replace(/with param.*/, '').replace(/\d+/g, 'N'); (counts[k] = counts[k] || { n: 0 }).n++; };
function walk(d, out = []) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; }
let n = 0, crashes = 0;
for (const f of walk(process.argv[2])) {
  const b = fs.readFileSync(f);
  if (b.slice(0, 4).toString('latin1') !== '@CT ') continue;
  n++;
  try { render(b); } catch (e) { crashes++; orig.warn('CRASH', f, e.message); }
}
orig.log('documents:', n, 'crashes:', crashes);
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1].n - a[1].n)) orig.log(String(v.n).padStart(6), k);
