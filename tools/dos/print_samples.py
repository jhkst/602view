#!/usr/bin/env python3
"""Print every sample document of samples/tests with the ORIGINAL T602 (DOSBox-X printer emulation -> PNG, 150 dpi).
Usage: print_samples.py <dir-with-T602-3.1> <samples-dir> <out-dir> [NAME ...]
The T602 directory is only read (a working copy per driver is made in a temp dir, T602 is Software602's and is not part of
the repository). Output: <out-dir>/<NAME>/page1.png ... and <out-dir>/manifest.json {NAME: {pages, driver, flags}}.
Driver copied over EPS9__DG.DST (what T602 prints with by default): EPS9__DG, EPS24_LG (pictures), EPSR9_DG (/r Cyrillic)."""
import sys, os, shutil, json, subprocess, tempfile, glob
t602, samples, out = sys.argv[1:4]
only = sys.argv[4:]
here = os.path.dirname(os.path.abspath(__file__))
manifest = json.load(open(os.path.join(samples, 'manifest.template.json')))
tmp = tempfile.mkdtemp(prefix='t602print-')
work = {}
for drv in sorted({m['driver'] for m in manifest.values()}):
    d = os.path.join(tmp, drv)
    shutil.copytree(t602, d)
    if drv != 'EPS9__DG':
        shutil.copy(os.path.join(d, drv + '.DST'), os.path.join(d, 'EPS9__DG.DST'))
    for f in glob.glob(os.path.join(samples, '*')):
        if f.endswith('.json') or os.path.isdir(f): continue
        shutil.copy(f, d)
    work[drv] = d
result = {}
os.makedirs(out, exist_ok=True)
for name, m in manifest.items():
    if only and name not in only: continue
    if m.get('merge'): continue            # merged forms need a T602 build with K602 support; see docs/FORMAT.md
    od = os.path.join(out, name)
    env = dict(os.environ, T602_FLAGS=m['flags'])
    subprocess.run([os.path.join(here, 'print.sh'), work[m['driver']], name + '.602', od, '60'], env=env,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    pages = len(glob.glob(os.path.join(od, 'page*.png')))
    result[name] = dict(m, pages=pages)
    print(name, 'pages', pages, flush=True)
    for junk in glob.glob(os.path.join(od, 'screen.png')): pass
json.dump(result, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
shutil.rmtree(tmp, ignore_errors=True)
subprocess.run(['pkill', '-f', 'Xvfb :97'])
print('ALL')
