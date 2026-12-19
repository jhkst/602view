const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { T602Merge } = require('../602merge.js');
const { render, toBuf } = require('./helpers.js');

// ---- a dBase III file built the way dBase does (characters left aligned, numbers right aligned)
function buildDbf(fields, records, enc = 'latin1') {
  const rlen = 1 + fields.reduce((n, f) => n + f[2], 0), hlen = 32 + 32 * fields.length + 1;
  const h = Buffer.alloc(hlen);
  h[0] = 3; h.writeUInt32LE(records.length, 4); h.writeUInt16LE(hlen, 8); h.writeUInt16LE(rlen, 10);
  fields.forEach(([n, t, l, d], i) => { h.write(n, 32 + 32 * i, 'latin1'); h[32 + 32 * i + 11] = t.charCodeAt(0); h[32 + 32 * i + 16] = l; h[32 + 32 * i + 17] = d; });
  h[hlen - 1] = 0x0D;
  const body = Buffer.concat(records.map(([deleted, vals]) => Buffer.concat([Buffer.from(deleted ? '*' : ' '),
    ...fields.map(([, t, l], i) => { const b = Buffer.from(vals[i], enc); return Buffer.concat([b.length >= l ? b.subarray(0, l) : t === 'N' ? Buffer.concat([Buffer.alloc(l - b.length, 0x20), b]) : Buffer.concat([b, Buffer.alloc(l - b.length, 0x20)])]); })])));
  return toBuf(Buffer.concat([h, body, Buffer.from([0x1A])]));
}

// ---- what the printout of the original T602 looks like (inked columns of every line, tools/dos/inkmask.py)
const MASKS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 't602-merge-masks.json'), 'utf8'));

function pagesOf(w) {                                   // the recorded text as pages of lines
  const pages = [['']];
  for (const c of w.calls) {
    if (c[0] === 'char') pages[pages.length - 1][pages[pages.length - 1].length - 1] += c[1];
    else if (c[0] === 'newLine') pages[pages.length - 1].push('');
    else if (c[0] === 'newPage') pages.push(['']);
  }
  return pages.map(p => p.map(l => l.replace(/\s+$/, '')).filter(l => l !== ''));
}
const mask = line => line.replace(/\S/g, '#').replace(/\s/g, ' ');

function check(name, form, dbf, includeDeleted) {
  const merged = T602Merge.mergeForm(toBuf(form.join('\r\n') + '\r\n'), dbf, { includeDeleted });
  const pages = pagesOf(render(Buffer.from(merged)));
  assert.strictEqual(pages.length, MASKS[name].length, name + ': one page per record');
  pages.forEach((lines, r) => {
    const want = MASKS[name][r];
    assert.strictEqual(lines.length, want.length, name + ' record ' + (r + 1) + ': number of lines');
    lines.forEach((line, k) => {
      if (/^8 nofield/.test(line)) return;               // T602 asks the user for the value of an unknown field
      assert.strictEqual(mask(line), want[k], name + ' record ' + (r + 1) + ' line ' + (k + 1) + ': "' + line + '"');
    });
  });
  return pages;
}

test('merge, set 1: characters, numbers, dates, logical values, case of names, right aligned field (T602 3.1 + K602 printout)', () => {
  const dbf = buildDbf([['NAME', 'C', 10, 0], ['CITY', 'C', 6, 0], ['AMT', 'N', 8, 2], ['QTY', 'N', 4, 0], ['DAT', 'D', 8, 0], ['OK', 'L', 1, 0]], [
    [false, ['Alice', 'Praha', '12.5', '3', '20240131', 'T']],
    [false, ['Bob', 'Brno', '-7.25', '12', '20231205', 'F']],
    [false, ['Cecilie X', 'Ostrav', '1234.5', '0', '', '?']],
    [true, ['Deleted', 'Nowhere', '1', '1', '20000101', 'T']],
    [false, ['  Dan  ', '', '0', '7', '19991231', 'T']]]);
  const form = ['@CT 0', '@PL 20', '@MT 3', '@MB 3', '@OP', '@LH 6', '@DF MERGE.DBF',
    '1 name:[$(:NAME)]', '2 city:[$(:CITY)]', '3 amt:[$(:AMT)]', '4 qty:[$(:QTY)]', '5 date:[$(:DAT)]', '6 logical:[$(:OK)]',
    '7 lower:[$(:name)]', '8 nofield:[$(:NOPE)]', '9 other:[$(NAME:)]', '10 text x $(:NAME) y $(:CITY) z', 'end'];
  const pages = check('MERGE', form, dbf, true);
  assert.strictEqual(pages[0][0], '1 name:[Alice   ]');
  assert.strictEqual(pages[0][8], '9 other:[   Alice]');
  assert.strictEqual(pages[2][9], '10 text x Cecilie Xy Ostrav   z');
});

test('merge, set 2: the value may overflow into the blanks next to the field; widths, dates, adjacent fields (T602 printout)', () => {
  const dbf = buildDbf([['NAME', 'C', 10, 0], ['DESCR', 'C', 30, 0], ['AMT', 'N', 8, 2], ['DAT', 'D', 8, 0], ['OK', 'L', 1, 0]], [
    [false, ['Alice', 'The quick brown fox jumps over', '12.50', '20240131', 'T']],
    [false, ['Bob', 'short', '-7.25', '20231205', 'F']],
    [false, ['Cecilie X', 'a longer text for the end', '1234.50', '', 'T']]]);
  const form = ['@CT 0', '@PL 30', '@MT 3', '@MB 3', '@OP', '@LH 6', '@DF MERGE2.DBF',
    'a:[$(:NAME)   ]b', 'b:[$(:NAME)]', 'c:$(:NAME)', 'd:[   $(NAME:)]', 'e:[$(NAME:)   ]',
    'f:[$(:DESCR)]', 'g:[$(:DESCR)         ]', 'h:[$(:AMT)  ]', 'i:[$(:DAT)   ]', 'j:[$(:DAT)         ]',
    'k:[$(:OK)   ]', 'm:[$(:NAME)$(:AMT)]', 'n:[$(AMT:)]', 'o:[$(DAT:)  ]', 'end'];
  const pages = check('MERGE2', form, dbf, false);
  assert.strictEqual(pages[0][6], 'g:[The quick brown fo]');
  assert.strictEqual(pages[0][8], 'i:[31. 1.2024]');
  assert.strictEqual(pages[1][8], 'i:[ 5.12.2023]');
  assert.strictEqual(pages[2][3], 'd:[  Cecilie X]');      // right aligned: overflows into the blanks BEFORE the field
});

test('dates, logical values and empty values', () => {
  const f = t => ({ type: t });
  const u = s => Uint8Array.from(Buffer.from(s, 'latin1'));
  const show = (t, s) => Buffer.from(T602Merge.displayValue(f(t), u(s))).toString('latin1');
  assert.strictEqual(show('D', '20240131'), '31. 1.2024');
  assert.strictEqual(show('D', '20241005'), ' 5.10.2024');
  assert.strictEqual(show('D', '        '), '  .  .    ');
  assert.strictEqual(show('L', 'T'), 'A');
  assert.strictEqual(show('L', 'y'), 'A');
  assert.strictEqual(show('L', 'F'), 'N');
  assert.strictEqual(show('L', '?'), 'N');
  assert.strictEqual(show('C', 'abc   '), 'abc');
});

test('merge: deleted records are skipped unless asked for, text outside fields is kept, other forms are not touched', () => {
  const dbf = buildDbf([['A', 'C', 4, 0]], [[false, ['one']], [true, ['two']], [false, ['three']]]);
  const form = ['@CT 0', '@DF X.DBF', 'a $(:A)|', '$(A:) $(:ZZ) $( :A) $(:A', '.. cm'];
  const pages = pagesOf(render(Buffer.from(T602Merge.mergeForm(toBuf(form.join("\r\n") + "\r\n"), dbf))));
  assert.strictEqual(pages.length, 2);
  assert.deepStrictEqual(pages[0], ['a one  |', '  one $(:ZZ) $( :A) $(:A']);   // unknown field, bad syntax: left as they are
  assert.strictEqual(pages[1][0], 'a thre |');   // the field of the file has 4 characters, the placeholder 5
  assert.strictEqual(pagesOf(render(Buffer.from(T602Merge.mergeForm(toBuf(form.join('\r\n') + '\r\n'), dbf, { includeDeleted: true })))).length, 3);
});

test('merge: bytes are inserted as they are (the character set of the form decides) and the commands stay at the top only once', () => {
  const dbf = buildDbf([['N', 'C', 6, 0]], [[false, ['\u00ec\u00a1']], [false, ['b']]], 'latin1');   // cp852 z, i-acute
  const merged = Buffer.from(T602Merge.mergeForm(toBuf('@CT 1\r\n@PN 7\r\n@DF F.DBF\r\n$(:N) end\r\n'), dbf));
  const text = merged.toString('latin1');
  assert.strictEqual((text.match(/@CT 1/g) || []).length, 1);
  assert.strictEqual((text.match(/@PN 7/g) || []).length, 2);      // the numbering of the pages starts again with every record
  assert.strictEqual((text.match(/\.PA/g) || []).length, 1);
  assert.ok(text.includes('\u00ec\u00a1'));
});

test('dBase parser: fields, deleted flag, damaged files', () => {
  const dbf = T602Merge.parseDbf(buildDbf([['ID', 'N', 5, 0], ['NAME', 'C', 8, 0]], [[false, ['1', 'x']], [true, ['2', 'y']]]));
  assert.deepStrictEqual(dbf.fields.map(f => [f.name, f.type, f.length]), [['ID', 'N', 5], ['NAME', 'C', 8]]);
  assert.deepStrictEqual(dbf.records.map(r => r.deleted), [false, true]);
  assert.strictEqual(Buffer.from(dbf.records[0].values.ID).toString(), '    1');
  assert.throws(() => T602Merge.parseDbf(toBuf('not a dbase file at all, just some text bytes....')), /dBase/);
  assert.throws(() => T602Merge.parseDbf(toBuf('')), /short/);
  assert.strictEqual(T602Merge.dataFileName(toBuf('@CT 1\r\n@df  demo.dbf \r\ntext\r\n')), 'demo.dbf');
  assert.strictEqual(T602Merge.dataFileName(toBuf('@CT 1\r\ntext\r\n')), null);
});

// ---- @RP and @NT (measured with a T602 build with mail merge: printed pages read from the printouts)
const SET1 = () => buildDbf([['NAME', 'C', 10, 0], ['CITY', 'C', 6, 0], ['AMT', 'N', 8, 2], ['QTY', 'N', 4, 0], ['DAT', 'D', 8, 0], ['OK', 'L', 1, 0]], [
  [false, ['Alice', 'Praha', '12.5', '3', '20240131', 'T']], [false, ['Bob', 'Brno', '-7.25', '12', '20231205', 'F']],
  [false, ['Cecilie X', 'Ostrav', '1234.5', '0', '', '?']], [true, ['Deleted', 'Nowhere', '1', '1', '20000101', 'T']], [false, ['  Dan  ', '', '0', '7', '19991231', 'T']]]);
const SET2 = () => buildDbf([['NAME', 'C', 10, 0], ['DESCR', 'C', 30, 0], ['AMT', 'N', 8, 2], ['DAT', 'D', 8, 0], ['OK', 'L', 1, 0]], [
  [false, ['Alice', 'x', '12.50', '20240131', 'T']], [false, ['Bob', 'y', '-7.25', '20231205', 'F']], [false, ['Cecilie X', 'z', '1234.50', '', 'T']]]);
const HEAD = ['@CT 0', '@PL 40', '@MT 3', '@MB 3', '@OP', '@LH 6'];
const merged = (dbf, body, opts) => pagesOf(render(Buffer.from(T602Merge.mergeForm(toBuf(HEAD.concat(body).join('\r\n') + '\r\n'), dbf, opts))));

test('@RP: the lines above it are repeated for every record, the lines below it follow once with the last record (T602)', () => {
  assert.deepStrictEqual(merged(SET2(), ['@DF MERGE2.DBF', 'A1 $(:NAME)', '@RP 3', 'A2 after $(:NAME)', 'A3 end']),
    [['A1 Alice', 'A1 Bob', 'A1 Cecilie X', 'A2 after Cecilie X', 'A3 end']]);
  // the number after @RP changed nothing (2 and 3 gave all the records)
  assert.deepStrictEqual(merged(SET2(), ['@DF MERGE2.DBF', 'B $(:NAME)', '@RP 2', 'after $(:NAME)', 'end']),
    [['B Alice', 'B Bob', 'B Cecilie X', 'after Cecilie X', 'end']]);
  assert.deepStrictEqual(merged(SET1(), ['@DF MERGE.DBF', 'B $(:NAME)', '@RP 3', 'after $(:NAME)', 'end'], { includeDeleted: true }),
    [['B Alice', 'B Bob', 'B Cecilie X', 'B Deleted', 'B   Dan', 'after   Dan', 'end']]);
});

test('@NT moves to the next record: a page with @NT shows records 2, 4 and then blank fields (T602)', () => {
  const want = [['C Bob', 'after Bob', 'end'], ['C Deleted', 'after Deleted', 'end'], ['C', 'after', 'end']];
  assert.deepStrictEqual(merged(SET1(), ['@DF MERGE.DBF', '@NT 2', 'C $(:NAME)', 'after $(:NAME)', 'end'], { includeDeleted: true }), want);
  assert.deepStrictEqual(merged(SET1(), ['@DF MERGE.DBF', '@NT 3', 'C $(:NAME)', 'after $(:NAME)', 'end'], { includeDeleted: true }), want);   // the number changed nothing
  assert.strictEqual(merged(SET1(), ['@DF MERGE.DBF', 'C $(:NAME)', 'after $(:NAME)', 'end'], { includeDeleted: true }).length, 5);              // no @NT: a page per record
});

// ---- fields in headers and footers, and in lines with style bytes (measured with a T602 build with mail merge)
const { render: renderDom } = require('../602export.js');
const merge2 = (body) => Buffer.from(T602Merge.mergeForm(toBuf(body.join('\r\n') + '\r\n'), SET2()));

test('fields in @HE and @FO are merged with the record of the page, and the pages of every record are numbered from 1 (T602)', () => {
  // T602 printed: H:Alice   -p1 / H:Bob     -p1 / H:Cecilie -p1 (the field takes the width of its placeholder), the same in the footers
  const doc = ['@CT 0', '@PL 40', '@MT 3', '@MB 3', '@LH 6', '@DF MERGE2.DBF', '@HE H:$(:NAME)-p#', '@FO F:$(:NAME)-p#', 'text1 $(:NAME)', 'text2', 'text3'];
  const pages = renderDom(merge2(doc)).pages;
  assert.strictEqual(pages.length, 3);
  const text = (page, cls) => page.querySelector('.' + cls).textContent.trim();
  assert.deepStrictEqual(pages.map(p => text(p, 'header')), ['H:Alice   -p1', 'H:Bob     -p1', 'H:Cecilie -p1']);
  assert.deepStrictEqual(pages.map(p => text(p, 'footer')), ['F:Alice   -p1', 'F:Bob     -p1', 'F:Cecilie -p1']);
});

test('style bytes are transparent for a field: no column, no break of the blanks of the field, allowed inside the placeholder (T602, 0x02)', () => {
  const B = '\x02';
  const body = ['@CT 0', '@PL 40', '@MT 3', '@MB 3', '@LH 6', '@OP', '@DF MERGE2.DBF',
    '1|$(:NAME)|', `2|${B}$(:NAME)${B}|`, `3${B}|$(:NAME)|`, `4|$(:NAME)${B}    |`, `5|$(:NAME)    ${B}|`,
    '6|    $(NAME:)|', `7|${B}    $(NAME:)|`, `8|    ${B}$(NAME:)|`, `9|$(:${B}NAME)|`, 'x'];
  // masks of the occupied columns of the printout, per record (Alice, Bob, Cecilie X), rows 1-9
  const want = {
    Alice: ['#######   #', '#######   #', '#######   #', '#######       #', '#######       #', '##       ######', '##       ######', '##       ######', '#######   #'],
    Bob: ['#####     #', '#####     #', '#####     #', '#####         #', '#####         #', '##         ####', '##         ####', '##         ####', '#####     #'],
    'Cecilie X': ['######### #', '######### #', '######### #', '######### #   #', '######### #   #', '##   ####### ##', '##   ####### ##', '##   ####### ##', '######### #'],
  };
  const pages = pagesOf(render(merge2(body)));
  assert.strictEqual(pages.length, 3);
  [['Alice', 0], ['Bob', 1], ['Cecilie X', 2]].forEach(([name, k]) => {
    assert.deepStrictEqual(pages[k].slice(0, 9).map(l => mask(l).replace(/\s+$/, '')), want[name], name);
  });
});

test('fields of the types M and F show the value of the nearest field before them that Text602 knows (C, N, D, L); measured in Text602 with K602 data', () => {
  const dbf = () => buildDbf([['ID', 'C', 4, 0], ['MEMO', 'M', 10, 0], ['NAME', 'C', 10, 0], ['FLT', 'F', 10, 3], ['DAT', 'D', 8, 0], ['MEMO2', 'M', 10, 0], ['LAST', 'C', 5, 0]], [
    [false, ['i001', '1', 'Alice', '12.500', '20240131', '2', 'zz1']],
    [false, ['i002', '', 'Bob', '-7.250', '20231205', '', 'zz2']]]);
  const pages = merged(dbf(), ['@DF X.DBF', 'id:[$(:ID)]', 'memo:[$(:MEMO)]', 'name:[$(:NAME)]', 'flt:[$(:FLT)]', 'dat:[$(:DAT)]', 'memo2:[$(:MEMO2)]', 'last:[$(:LAST)]', 'end']);
  const line = (p, label) => pages[p].find(l => l.startsWith(label + ':'));
  assert.match(line(0, 'memo'), /^memo:\[i001 *\]$/, 'MEMO after ID shows ID');
  assert.match(line(0, 'flt'), /^flt:\[Alice *\]$/, 'FLT after MEMO and NAME shows NAME');
  assert.match(line(0, 'memo2'), /^memo2:\[31\. 1\.202\]$/, 'MEMO2 after a date shows the date, cut to the 9 columns of the placeholder');
  assert.match(line(1, 'flt'), /^flt:\[Bob *\]$/);
  assert.match(line(1, 'memo2'), /^memo2:\[ 5\.12\.202\]$/);
  // nothing before the field: Text602 prints junk from its memory, here the value is empty
  const first = buildDbf([['MEMO', 'M', 10, 0], ['NAME', 'C', 10, 0]], [[false, ['1', 'Alice']]]);
  assert.match(merged(first, ['@DF X.DBF', 'a:[$(:MEMO)]', 'b:[$(:NAME)]'])[0][0], /^a:\[ *\]$/);
});

// @NT and @RP together (printed by T602 from three forms over MERGE2.DBF: Alice, Bob, Cecilie X). The pointer moves by @NT; @RP repeats the block
// while the pointer is not on the last record; the text after the block takes the pointer as it is, and a pointer behind the data gives blank fields.
test('@NT inside and next to a @RP block (T602)', () => {
  const run = body => merged(SET2(), ['@DF MERGE2.DBF'].concat(body));
  assert.deepStrictEqual(run(['A $(:NAME)', '@NT', 'B $(:NAME)', '@RP', 'after $(:NAME)', 'end']),
    [['A Alice', 'B Bob', 'A Cecilie X', 'B', 'after', 'end']]);
  assert.deepStrictEqual(run(['@NT', 'A $(:NAME)', '@RP', 'after $(:NAME)', 'end']),
    [['A Bob', 'A', 'after', 'end']]);
  assert.deepStrictEqual(run(['A $(:NAME)', '@RP', '@NT', 'after $(:NAME)', 'end']),
    [['A Alice', 'A Bob', 'A Cecilie X', 'after', 'end']]);
});
