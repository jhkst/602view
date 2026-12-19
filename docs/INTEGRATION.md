# Integration

How to make Text602 documents open in 602view from other programs and from the desktop.

## As a library (Node.js)

```js
const t602 = require('602view');
const buf = require('fs').readFileSync('letter.602');
t602.toText(buf);                                   // plain text, pages separated by a form feed
t602.toHtml(buf, { profile: 'a4-paper' });          // one self-contained HTML page (fonts and pictures embedded)
t602.toPdf(buf, 'letter.pdf');                      // the package's own PDF writer, no browser (engine: 'chrome' uses an installed Chrome)
t602.toSvg(buf, 'page');                            // page-1.svg, page-2.svg ...
t602.toPng(buf, 'page', { dpi: 100 });              // page-1.png ...
```

The reader and the data modules can be required one by one: `602view/reader`, `602view/profiles`, `602view/images`, `602view/merge`,
`602view/dom-writer`. The same files work in a browser through `<script>` tags (see `index.html`).
`package.json` has `"private": true`, so `npm publish` refuses; remove it to publish. `npm run pack-check` lists what a package contains.

## Command line

`602view` (see `602view --help` and the README): text, HTML, PDF, SVG and PNG output, printer profiles, pictures, data files of forms.

## Browser

* **Drag and drop**: drop a document, together with the pictures and the `.DBF` it uses, anywhere on the page (folders work too).
* **Installed web app** (Chrome, Edge): the page has a web app manifest with `file_handlers` for `.602` and `.t602`, so after
  "Install 602view" the documents open from the file manager in the viewer. Everything runs in the browser; nothing is uploaded.
* **Links**: `index.html?doc=samples/tests/T05STYLE.602&profile=a4-paper&cyr=1` opens a document from the same server.

## File type

The MIME type is `application/x-t602`. **shared-mime-info already defines it** (glob `*.602`, magic `@CT 0`, `@CT 1`, `@CT 2`), so
Linux file managers recognise the files without anything installed. What is missing there is added by `integration/text602.xml`
(`*.t602`, the relation to `text/plain`, a Czech name):

```sh
cp integration/text602.xml ~/.local/share/mime/packages/ && update-mime-database ~/.local/share/mime
cp integration/602view.desktop ~/.local/share/applications/      # "Open with 602view"; needs 602view-open on PATH
```

`integration/602view-open` converts a document to HTML with the command line tool and opens it in the default browser.

### The format has no signature

A Text602 file has no magic number. The editor writes the line `@CT <n>` (character set) first, and `integration/text602.magic` is a libmagic fragment for it
(`file -m integration/text602.magic document.602`; append it to `~/.magic` and run `file -C -m ~/.magic` to keep it). It recognises a document that starts with that line.

The reader itself never guesses by content: every file is read as Text602 unless it is clearly another format (602Text/OLE2, ZIP,
RTF, PDF), which is reported with an explanation.

## Windows

Use the installed web app (see above), or associate `.602` with a command that runs `node bin\602view.js -f html -o %TEMP%\x.html "%1"` and opens the result.
