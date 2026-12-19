#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { T602Profiles } = require('../602profiles.js');
const pkg = require('../package.json');

const HELP = `602view ${pkg.version} - convert documents of the DOS word processor Text602 (.602, .t602)

Usage: 602view [options] <file.602 | ->

  -f, --format <fmt>     text | html | pdf | svg | png   (default: from the extension of -o, else text)
  -o, --output <file>    output file (default: standard output; svg and png: one file per page, e.g. page.png -> page-1.png, page-2.png)
  -p, --profile <id>     printer profile, see --list-profiles (default: ${T602Profiles.DEFAULT})
  -c, --cyrillic         Cyrillic mode of Text602 (the /r switch)
  -d, --pictures <dir>   where the pictures of .PI lines are (default: next to the document)
      --data <dir>       where the .DBF of a form with @DF is (default: next to the document); the form is printed once per record
      --include-deleted  also print the records marked as deleted
      --margin <n>       text format: columns of left margin (default 0)
      --page-separator <s>  text format: between pages (default: form feed; \\n and \\f are understood)
      --engine <e>       pdf, png: native (default; nothing but this package) | chrome (an installed Chrome or Chromium, the reference we compare with)
      --dpi <n>          png: resolution (default 100)
      --t602-pictures    show only the pictures the original Text602 shows (1 bit); the others stay a framed placeholder with a warning
      --no-embed-fonts   html: do not embed IBM Plex Mono (smaller file, needs the font installed)
      --list-profiles    list the printer profiles
  -h, --help             this text
  -v, --version

html is one self-contained file (fonts and pictures are embedded). pdf, svg and png are drawn by the program itself, no browser is needed
(svg has the letters as outlines, so it needs no fonts; of the pictures png draws BMP, PCX, TIFF and PNG, not JPEG or GIF).
With --engine chrome pdf and png come from Google Chrome or Chromium (CHROME_BIN may point to it), png also needs pdftoppm. Examples:
  602view letter.602                         text to the terminal
  602view letter.602 -o letter.html -p a4-paper
  602view letter.602 -o letter.pdf
  602view -c ruska.602 -o ruska.txt`;

function parseArgs(argv) {
    const o = { format: null, output: null, profile: null, cyrillic: false, pictures: null, data: null, includeDeleted: false, margin: 0, pageSeparator: undefined, embedFonts: true, engine: 'native', dpi: 100, input: null };
    const need = (i, name) => { if (i + 1 >= argv.length) throw new Error('missing value for ' + name); return argv[i + 1]; };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        switch (a) {
            case '-h': case '--help': o.help = true; break;
            case '-v': case '--version': o.version = true; break;
            case '--list-profiles': o.list = true; break;
            case '-f': case '--format': o.format = need(i++, a); break;
            case '-o': case '--output': o.output = need(i++, a); break;
            case '-p': case '--profile': o.profile = need(i++, a); break;
            case '-c': case '--cyrillic': o.cyrillic = true; break;
            case '-d': case '--pictures': o.pictures = need(i++, a); break;
            case '--data': o.data = need(i++, a); break;
            case '--include-deleted': o.includeDeleted = true; break;
            case '--margin': o.margin = parseInt(need(i++, a), 10); if (!(o.margin >= 0)) throw new Error('--margin needs a number'); break;
            case '--page-separator': o.pageSeparator = need(i++, a).replace(/\\n/g, '\n').replace(/\\f/g, '\f'); break;
            case '--t602-pictures': o.t602Pictures = true; break;
            case '--no-embed-fonts': o.embedFonts = false; break;
            case '--engine': o.engine = need(i++, a); if (!['native', 'chrome'].includes(o.engine)) throw new Error('--engine is native or chrome'); break;
            case '--dpi': o.dpi = parseInt(need(i++, a), 10); if (!(o.dpi >= 20 && o.dpi <= 1200)) throw new Error('--dpi needs a number from 20 to 1200'); break;
            default:
                if (a.startsWith('-') && a !== '-') throw new Error('unknown option ' + a + ' (see --help)');
                if (o.input !== null) throw new Error('only one input file is accepted');
                o.input = a;
        }
    }
    return o;
}

function main(argv) {
    const o = parseArgs(argv);
    if (o.help) { console.log(HELP); return 0; }
    if (o.version) { console.log(pkg.version); return 0; }
    if (o.list) {
        for (const p of T602Profiles.list()) console.log(p.id.padEnd(16) + p.name + (p.id === T602Profiles.DEFAULT && !/default/i.test(p.name) ? '  (default)' : ''));
        return 0;
    }
    if (o.input === null) { console.error(HELP); return 2; }
    const { toText, toHtml, toPdf, toSvg, toPng } = require('../602export.js');
    if (o.profile && !T602Profiles.list().some(p => p.id === o.profile)) throw new Error('unknown profile "' + o.profile + '" (see --list-profiles)');
    const fmt = o.format || (o.output ? { '.html': 'html', '.htm': 'html', '.pdf': 'pdf', '.svg': 'svg', '.png': 'png', '.txt': 'text' }[path.extname(o.output).toLowerCase()] : null) || 'text';
    if (!['text', 'html', 'pdf', 'svg', 'png'].includes(fmt)) throw new Error('unknown format "' + fmt + '"');
    if (['pdf', 'svg', 'png'].includes(fmt) && !o.output) throw new Error(fmt + ' output needs -o <file>');
    const data = o.input === '-' ? fs.readFileSync(0) : fs.readFileSync(o.input);
    const docDir = o.input === '-' ? process.cwd() : path.dirname(path.resolve(o.input));
    const dir = o.pictures || docDir;
    const dataDir = o.data || docDir;
    const opts = { dataDirs: [dataDir], includeDeleted: o.includeDeleted, profile: o.profile || undefined, cyrillic: o.cyrillic, pictureDirs: [dir], t602Pictures: o.t602Pictures, embedFonts: o.embedFonts, engine: o.engine, dpi: o.dpi, title: o.input === '-' ? 'T602 document' : path.basename(o.input) };
    if (fmt === 'text') {
        const t = toText(data, { ...opts, leftColumns: o.margin, pageSeparator: o.pageSeparator });
        if (o.output) fs.writeFileSync(o.output, t); else process.stdout.write(t);
    } else if (fmt === 'html') {
        const h = toHtml(data, opts);
        if (o.output) fs.writeFileSync(o.output, h); else process.stdout.write(h);
    } else if (fmt === 'pdf') {
        toPdf(data, o.output, opts);
    } else if (fmt === 'svg') {
        const files = toSvg(data, o.output.replace(/\.svg$/i, ''), opts);
        console.error(files.length + ' page(s) written: ' + files.join(', '));
    } else {
        const files = toPng(data, o.output.replace(/\.png$/i, ''), opts);
        console.error(files.length + ' page(s) written: ' + files.join(', '));
    }
    return 0;
}

try { process.exitCode = main(process.argv.slice(2)); }
catch (e) { console.error('602view: ' + e.message); process.exitCode = e.code === 'ENOENT' ? 66 : 1; }
