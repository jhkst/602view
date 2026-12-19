// Audit of the layout of every sample document against the printouts of the original T602 (tools/compare-layout.py): the same
// lines in the same places, with the explained exceptions listed in that script. Needs python3 with PIL and numpy; skipped otherwise.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');

const have = spawnSync('python3', ['-I', '-c', 'import PIL, numpy']).status === 0;
const printouts = fs.existsSync(path.join(ROOT, 'samples', 'tests', 'print'));   // not in the repository: made locally

test('layout of all sample documents agrees with the printouts of T602', { skip: !printouts ? 'samples/tests/print (printouts of the original T602) is not present' : have ? false : 'python3 with PIL and numpy is not available' }, () => {
  const r = spawnSync('python3', ['-I', path.join(ROOT, 'tools', 'compare-layout.py'), '--check'], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stdout.split('\n').filter(l => !/ OK {2}\(| \[known:|not compared/.test(l)).join('\n') + r.stderr);
});
