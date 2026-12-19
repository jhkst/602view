// Survey of T602 printer definition files (.DST). Usage: node tools/dst-survey.js <dir>
const fs = require('fs'), path = require('path');
function parse(buf) {
  const text = buf.toString('latin1').replace(/\{[^}]*\}/g, m => m.replace(/[^\x20-\x7e]/g, '?'));
  const raw = buf.toString('latin1');
  const comments = [...raw.matchAll(/\{([^}]*)\}/g)].map(m => m[1].trim());
  const out = { title: comments.slice(0, 3).join(' | ').slice(0, 110), zap: new Set(), mode: 'text', keys: new Set() };
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9]+)\b\s*(.*)$/.exec(line.replace(/\{[^}]*\}/g, ''));
    if (!m) continue;
    out.keys.add(m[1]);
    if (m[1] === 'ZAP') out.zap.add(parseInt(m[2]));
    if (m[1] === 'GRAFIKA') out.mode = 'graphics ' + m[2].trim().replace(/,$/, '');
    if (m[1] === 'DOWNLOAD') out.mode = 'download';
    if (m[1] === 'UZV') out.zap.add('uzv' + parseInt(m[2]));
  }
  return out;
}
const dir = process.argv[2];
const rows = [];
for (const f of fs.readdirSync(dir).filter(f => /\.dst$/i.test(f)).sort()) {
  const d = parse(fs.readFileSync(path.join(dir, f)));
  rows.push([f, d.mode, [...d.zap].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })).join(','), d.title]);
}
for (const r of rows) console.log(r.join('\t'));
