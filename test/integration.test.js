const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));

test('package: main and every export point to an existing file, bin is executable', () => {
  assert.ok(fs.existsSync(path.join(ROOT, pkg.main)));
  for (const [key, target] of Object.entries(pkg.exports)) assert.ok(fs.existsSync(path.join(ROOT, target)), `${key} -> ${target}`);
  assert.ok(fs.statSync(path.join(ROOT, pkg.bin['602view'])).mode & 0o100, 'bin/602view.js is executable');
  assert.match(read(pkg.bin['602view']), /^#!\/usr\/bin\/env node/);
});

test('package: files cover everything the entry point needs when it is required', () => {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const packed = JSON.parse(r.stdout)[0].files.map(f => f.path);
  for (const f of ['index.js', '602reader.js', '602domWriter.js', '602profiles.js', '602images.js', '602merge.js', '602export.js', 'bin/602view.js', 'LICENSE', 'fonts/IBMPlexMono-Regular.woff2']) {
    assert.ok(packed.includes(f), `${f} is in the package`);
  }
  assert.ok(!packed.some(f => /^(test|samples|node_modules|\.git)\//.test(f)), 'no tests, samples or node_modules in the package');
});

test('library: the entry point exposes the reader, writer, profiles, images, merge and the converters', () => {
  const t = require('..');
  for (const name of ['render', 'toText', 'toHtml', 'toPdf', 'toPng', 'T602Reader', 'DOMWriter', 'T602Profiles', 'T602Images', 'T602Merge', 'NotT602Error', 'identifyForeignFormat', 'CharsetMode']) {
    assert.ok(t[name], name);
  }
  assert.match(t.toText(Buffer.from('@CT 0\r\nahoj svete\r\n')), /ahoj svete/);
});

test('file type: the same MIME type everywhere (the one that shared-mime-info already has for T602)', () => {
  const manifest = JSON.parse(read('602view.webmanifest'));
  const [mime] = Object.keys(manifest.file_handlers[0].accept);
  assert.strictEqual(mime, 'application/x-t602');
  assert.deepStrictEqual(manifest.file_handlers[0].accept[mime], ['.602', '.t602']);
  assert.match(read('integration/602view.desktop'), /^MimeType=application\/x-t602;$/m);
  assert.match(read('integration/text602.magic'), /^!:mime\tapplication\/x-t602$/m);
  assert.match(read('integration/text602.xml'), /type="application\/x-t602"/);
  assert.match(read('integration/text602.xml'), /pattern="\*\.t602"/);
});

test('web app: the manifest is valid and the page links it, the icon exists, the site build copies both', () => {
  const manifest = JSON.parse(read('602view.webmanifest'));
  assert.ok(manifest.name && manifest.start_url && manifest.icons.length);
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(ROOT, icon.src)), icon.src);
  assert.match(read('index.html'), /rel="manifest" href="602view\.webmanifest"/);
  assert.match(read('index.html'), /launchQueue\.setConsumer/);
  assert.match(read('tools/build-site.js'), /602view\.webmanifest/);
});

test('libmagic fragment recognises every sample document (needs the file command)', { skip: spawnSync('file', ['--version']).status !== 0 && 'file(1) not installed' }, () => {
  const dir = path.join(ROOT, 'samples');
  const docs = [...fs.readdirSync(dir), ...fs.readdirSync(path.join(dir, 'tests')).map(f => 'tests/' + f)].filter(f => /\.602$/i.test(f));
  assert.ok(docs.length >= 15);
  for (const d of docs) {
    const r = spawnSync('file', ['--mime-type', '-b', '-m', path.join(ROOT, 'integration/text602.magic'), path.join(dir, d)], { encoding: 'utf8' });
    assert.strictEqual(r.stdout.trim(), 'application/x-t602', d);
  }
  const plain = spawnSync('file', ['--mime-type', '-b', '-m', path.join(ROOT, 'integration/text602.magic'), path.join(ROOT, 'package.json')], { encoding: 'utf8' });
  assert.notStrictEqual(plain.stdout.trim(), 'application/x-t602');
});
