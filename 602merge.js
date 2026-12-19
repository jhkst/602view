// Mail merge of Text602 forms: a form starts with "@DF name.DBF" and contains fields $(:NAME) (left aligned)
// and $(NAME:) (right aligned). The data come from a dBase III file. The rules were measured on the original
// program (docs/FORMAT.md, "Mail merge"): a record is printed on its own page, the value fills the
// text of the field and may overflow into the blanks next to it (left aligned: the blanks after it,
// right aligned: the blanks before it), longer values are cut (not at the end of a line), dates are "D.M.YYYY" with blanks instead
// of zeros, logical values print as A/N. Everything works on bytes: the bytes of the data file are put
// into the text as they are, so the character set of the form (@CT) decides how they look.
const T602Merge = (function () {
    'use strict';

    const SPACE = 0x20;

    // ---------------------------------------------------------------- dBase III
    // -> { fields: [{ name, type, length, decimals }], records: [{ deleted, values: { NAME: Uint8Array } }] }
    function parseDbf(arrayBuffer) {
        const d = new Uint8Array(arrayBuffer);
        if (d.length < 33) throw new Error('This is not a dBase file (too short)');
        const version = d[0] & 0x07;
        if (version !== 3 && version !== 4) throw new Error('This is not a dBase III file (version byte ' + d[0] + ')');
        const count = d[4] | d[5] << 8 | d[6] << 16 | d[7] << 24;
        const headerLength = d[8] | d[9] << 8;
        const recordLength = d[10] | d[11] << 8;
        const fields = [];
        for (let p = 32; p + 32 <= headerLength && d[p] !== 0x0D; p += 32) {
            let end = p; while (end < p + 11 && d[end]) end++;
            fields.push({ name: String.fromCharCode(...d.subarray(p, end)).toUpperCase(), type: String.fromCharCode(d[p + 11]), length: d[p + 16], decimals: d[p + 17] });
        }
        if (!fields.length || recordLength < 1 + fields.reduce((n, f) => n + f.length, 0) || !headerLength) throw new Error('Damaged dBase header');
        const records = [];
        for (let i = 0; i < count; i++) {
            const start = headerLength + i * recordLength;
            if (start + recordLength > d.length) break;
            const values = {};
            let p = start + 1;
            for (const f of fields) { values[f.name] = d.subarray(p, p + f.length); p += f.length; }
            records.push({ deleted: d[start] === 0x2A, values });
        }
        return { fields, records };
    }

    // ---------------------------------------------------------------- values
    const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0) & 0xFF);

    function rtrim(v) {
        let n = v.length;
        while (n > 0 && (v[n - 1] === SPACE || v[n - 1] === 0)) n--;
        return v.subarray(0, n);
    }

    // The text a field shows (before it is fitted to the width of the placeholder)
    function displayValue(field, raw) {
        if (field.type === 'D') {
            const s = String.fromCharCode(...raw);
            const pad = (t, n) => t.replace(/^0+(?=\d)/, '').padStart(n, ' ');
            if (!/^\d{8}$/.test(s)) return bytes('  .  .    ');
            return bytes(pad(s.slice(6), 2) + '.' + pad(s.slice(4, 6), 2) + '.' + s.slice(0, 4));
        }
        if (field.type === 'L') return bytes('TtYy'.includes(String.fromCharCode(raw[0])) && raw[0] ? 'A' : 'N');
        return rtrim(raw);
    }

    // Text602 knows the field types C, N, D and L. A field of another type (M memo, F float, ...) shows the value of the nearest field before it that it
    // knows (measured: MEMO after ID shows ID, FLT after MEMO and NAME shows NAME, MEMO2 after a date shows the date); with none before it, Text602 prints junk
    // from its memory, here the value is empty.
    function shownField(dbf, field) {
        if ('CNDL'.includes(field.type)) return field;
        for (let i = dbf.fields.indexOf(field) - 1; i >= 0; i--) if ('CNDL'.includes(dbf.fields[i].type)) return dbf.fields[i];
        return null;
    }

    // ---------------------------------------------------------------- one line
    // Style and font control bytes take no column in a printout and are transparent for the fields (measured in T602 for 0x02: they may stand
    // inside the placeholder, between the placeholder and the blanks that belong to the field, or among those blanks; the width of the field
    // is the same as without them).
    const TRANSPARENT = new Set([0x01, 0x02, 0x03, 0x04, 0x0F, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1D]);

    // Replaces the fields of a line (array of bytes) by the values of a record. Unknown fields stay as they are.
    function mergeLine(line, dbf, record) {
        const text = [];                     // the visible bytes
        const ctl = [];                      // ctl[k]: control bytes that stand in front of text[k] (ctl[text.length]: at the end)
        for (const b of line) {
            if (TRANSPARENT.has(b)) (ctl[text.length] = ctl[text.length] || []).push(b);
            else text.push(b);
        }
        const out = [];
        const emitCtl = (from, to) => { for (let k = from; k < to; k++) if (ctl[k]) out.push(...ctl[k]); };
        let i = 0;
        while (i <= text.length) {
            emitCtl(i, i + 1);
            if (i === text.length) break;
            if (text[i] === 0x24 && text[i + 1] === 0x28) {              // $(
                let j = i + 2;
                const left = text[j] === 0x3A;                          // $(:NAME)  or  $(NAME:)
                if (left) j++;
                const nameStart = j;
                while (j < text.length && /[A-Za-z0-9_]/.test(String.fromCharCode(text[j]))) j++;
                const name = String.fromCharCode(...text.slice(nameStart, j)).toUpperCase();
                const ok = j > nameStart && (left ? text[j] === 0x29 : text[j] === 0x3A && text[j + 1] === 0x29);
                const field = ok && dbf.fields.find(f => f.name === name);
                if (field) {
                    const end = j + (left ? 1 : 2);
                    const src = shownField(dbf, field);
                    let value = src ? displayValue(src, record.values[src.name]) : new Uint8Array(0);
                    if (left) {
                        let blanks = 0; while (text[end + blanks] === SPACE) blanks++;
                        let width = end - i + blanks;
                        if (end + blanks >= text.length) width = Math.max(width, value.length);   // at the end of a line nothing is cut
                        if (value.length > width) value = value.subarray(0, width);
                        emitCtl(i + 1, end);                           // inside the placeholder: before the value
                        out.push(...value);
                        emitCtl(end, end + blanks);                    // after the placeholder and among its blanks: after the value
                        for (let k = value.length; k < width; k++) out.push(SPACE);
                        i = end + blanks;                              // the control bytes in front of text[i] are emitted at the top of the loop
                    } else {
                        let blanks = 0; const tail = [];
                        while (out.length && (out[out.length - 1] === SPACE || TRANSPARENT.has(out[out.length - 1]))) {
                            const b = out.pop();
                            if (b === SPACE) blanks++; else tail.unshift(b);
                        }
                        const width = end - i + blanks;
                        if (value.length > width) value = value.subarray(0, width);
                        out.push(...tail);
                        for (let k = value.length; k < width; k++) out.push(SPACE);
                        emitCtl(i + 1, end);
                        out.push(...value);
                        i = end;
                    }
                    continue;
                }
            }
            out.push(text[i++]);
        }
        return Uint8Array.from(out);
    }

    // ---------------------------------------------------------------- the form
    function splitLines(u8) {
        const lines = []; let s = 0;
        for (let i = 0; i + 1 < u8.length; i++) if (u8[i] === 0x0D && u8[i + 1] === 0x0A) { lines.push(u8.subarray(s, i)); s = i + 2; i++; }
        if (s < u8.length) lines.push(u8.subarray(s));
        return lines;
    }
    const startsWith = (line, s) => s.length <= line.length && [...s].every((c, i) => String.fromCharCode(line[i]).toUpperCase() === c);

    // Name of the data file of a form ("@DF name.DBF" in its first lines) or null
    function dataFileName(arrayBuffer) {
        for (const line of splitLines(new Uint8Array(arrayBuffer)).slice(0, 40)) {
            if (startsWith(line, '@DF')) {
                const name = String.fromCharCode(...line.subarray(3)).trim();
                return name || null;
            }
        }
        return null;
    }

    // The merged document. A record pointer runs over the records; the form is printed once per pass (one page) and every pass
    // ends with the pointer moved to the next record. "@NT" moves it on at once (the text below it is of the next record),
    // "@RP n" repeats the lines between the first text line and itself for all the remaining records, the text after it is
    // printed once more with the last record (n changed nothing in the measurements). A pointer after the last record gives blank fields.
    // The commands at the top (settings, @DF) are kept in the first pass only. options.includeDeleted: also use records marked as deleted.
    function mergeForm(formBuffer, dbfBuffer, options) {
        const opts = options || {};
        const dbf = parseDbf(dbfBuffer);
        const lines = splitLines(new Uint8Array(formBuffer));
        const isCommand = line => line.length > 0 && (line[0] === 0x40 || line[0] === 0x2E);
        let first = 0;                                    // first line that is text (not a command)
        while (first < lines.length && isCommand(lines[first])) first++;
        const records = dbf.records.filter(r => opts.includeDeleted || !r.deleted);
        const crlf = [0x0D, 0x0A];
        const parts = [];
        const push = line => { parts.push(...line, ...crlf); };
        if (!records.length) { lines.forEach(push); return Uint8Array.from(parts).buffer; }
        const blank = { values: Object.fromEntries(dbf.fields.map(f => [f.name, new Uint8Array(0)])) };
        const command = line => isCommand(line) && line[0] === 0x40 ? String.fromCharCode(line[1] || 0, line[2] || 0).toUpperCase() : '';
        let p = 0;                                        // the record pointer
        // fields in the header and the footer (@HE, @FO) are merged with the record of the page (measured: "H:$(:NAME)-p#" printed
        // "H:Alice   -p1", "H:Bob     -p1", ... with the field padded to the width of its placeholder); T602 numbers the pages of every record from 1
        const merged = line => mergeLine(line, dbf, records[p] || blank);
        const out = line => push(!isCommand(line) || command(line) === 'HE' || command(line) === 'FO' ? merged(line) : line);
        const leading = lines.slice(0, first);
        const lastLeading = c => { for (let k = leading.length - 1; k >= 0; k--) if (command(leading[k]) === c) return leading[k]; return null; };
        const headerLine = lastLeading('HE'), footerLine = lastLeading('FO'), pnLine = lastLeading('PN');
        for (let pass = 0; p < records.length; pass++, p++) {
            if (pass > 0) {
                // the header is taken when a page is opened and the footer when it is closed: the header goes in front of the page
                // break, the footer after it
                if (pnLine) push(pnLine); else push(bytes('@PN 1'));
                if (headerLine) push(merged(headerLine));
                push(bytes('.PA'));
                if (footerLine) push(merged(footerLine));
            }
            // "@NT" among the leading commands counts in every pass (measured), the other leading commands only in the first
            const leadNt = lines.slice(0, first).filter(l => command(l) === 'NT');
            const body = pass === 0 ? lines : leadNt.concat(lines.slice(first));
            const blockStart = pass === 0 ? first : leadNt.length;   // index in body where the text begins
            for (let i = 0; i < body.length; i++) {
                const cmd = command(body[i]);
                if (cmd === 'NT') { p++; continue; }
                if (cmd === 'RP') {
                    for (let guard = 0; p < records.length - 1 && guard < 100000; guard++) {
                        p += 1 + leadNt.length;                   // an @NT in front of the block is a part of the block (measured)
                        for (let k = blockStart; k < i; k++) {
                            const c = command(body[k]);
                            if (c === 'NT') p++; else if (c !== 'RP') out(body[k]);
                        }
                    }
                    continue;
                }
                out(body[i]);
            }
        }
        return Uint8Array.from(parts).buffer;
    }

    return { parseDbf, mergeLine, mergeForm, dataFileName, displayValue };
})();

if (typeof module !== 'undefined') module.exports = { T602Merge };
