const Charset = {
    KEYBCS2: 0,
    LATIN2: 1,
    KOI8CS: 2
};

const CharsetMode = {
    LATIN: 0,
    CYRILLIC: 1 // cyrillic mode (when t602 executed with /r switch)
}

const CharsetTable = {  
    [CharsetMode.LATIN]: {                               
        [Charset.KEYBCS2]: "⌂ČüéďäĎŤčěĚĹÍľĺÄÁÉžŽôöÓůÚýÖÜŠĽÝŘťáíóúňŇŮÔšřŕŔ¼§«»ÇÇù│┤ß£ÆØÅæøå  ┐└┴┬├─┼¤òì₧¡Ñ¿ñèˇ½       à┘┌█▄´°▀αβΓπ∑σµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈ºÀˆ√˝²  ",
        [Charset.LATIN2] : "⌂Çüéùäůè£ÆØÅæøÄÄåÉĹĺôöĽľ òÖÜŤťì₧čáíóú¡ÑŽž¿ñ∑σČ‒«»τ  │┤Á Ě    ≡±≥┐└┴┬├─┼≤⌠⌡≈º√²½¼¤αβĎΓďŇÍπě┘┌█▄µŮ▀ÓßÔΦΘňŠšŔÚŕΩýÝδ∞φ˝εˇ∩§÷à´°ÀˆŘř  ",
        [Charset.KOI8CS] : "⌂Çùè§ß£ÆØÅæøå ¤¤òì₧¡Ñ¿ñ█▄▀       ≡±≥≤⌠⌡÷≈º√²½¼‒«»αβΓπ∑σµτΦΘΩδ∞φε∩┌á└čďěŕ─üíůĺľöňóôäřšťú├éàýž┬ˇ´°┼┐Á┘ČĎĚŔ│ÜÍŮĹĽÖŇÓÔÄŘŠŤÚ┤ÉÀÝŽ┴˝ˆ  ",
    },
    [CharsetMode.CYRILLIC]: {
        [Charset.KEYBCS2]: "⌂ČüéďäĎŤčěĚĹÍľĺÄÁÉžŽôöÓůÚýÖÜŠĽÝŘťáíóúňŇŮÔšřŕŔк§лмББВ│┤ßДЁЖЗИЙК  ┐└┴┬├─┼ЛМНПРТУФГˇйЦЧШЩЪЫЬà┘┌█▄´°▀нпртуфцчшщъыьэюяЭЮЯбвгдёжÀˆз˝и  ",
        [Charset.LATIN2]:  "⌂БüéВäůГДЁЖЗИЙÄÄКÉĹĺôöĽľ МÖÜŤťНПčáíóúРТŽžУФуфČ‒лмчЦЧ│┤ÁШĚЩЪЫЬЭЮЯ┐└┴┬├─┼бвгёжзийкЛнпĎрďŇÍтě┘┌█▄цŮ▀ÓßÔшщňŠšŔÚŕъýÝыьэ˝юˇя§дà´°ÀˆŘř  ",
        [Charset.KOI8CS]:  "⌂БВГ§ßДЁЖЗИЙК ЛЛМНПРТУФ█▄▀ЦЧШЩЪЫЬЭЮЯбвгдёжэийк‒лмнпртуфцчшщъыьзюя┌á└čďěŕ─üíůĺľöňóôäřšťú├éàýž┬ˇ´°┼┐Á┘ČĎĚŔ│ÜÍŮĹĽÖŇÓÔÄŘŠŤÚ┤ÉÀÝŽ┴˝ˆ  ",
    }
}

const LineHeight = {
    SINGLE: 6,
    ONE_HALF: 4,
    DOUBLE: 3
}

const FontStyle = {
    ELITE:       0x01,
    CONDENSED:   0x03,
    USER1:       0x11,
    USER2:       0x12,
    USER3:       0x15,
    USER4:       0x17,
    USER5:       0x18,
    USER6:       0x19,
    BOLD:        0x02,
    ITALIC:      0x04,
    UNDERLINE:   0x13,
    WIDE:        0x0f,
    HIGH:        0x10,
    UPPER_INDEX: 0x14,
    LOWER_INDEX: 0x16,
    BIG:         0x1d
}

// Other formats that are found under the .602 / .t602 extension or are opened by mistake. Text602 text files have no magic number (most
// start with "@CT"), so only files that are certainly something else are recognised.
const FOREIGN_FORMATS = [
    { kind: 'ole2', bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
      what: 'a 602Text document of the 602Pro / 602PC SUITE (an OLE2 compound file), a newer format that uses the same .602 extension' },
    { kind: 'zip', bytes: [0x50, 0x4b, 0x03, 0x04], what: 'a ZIP container (for example 602XML, OpenDocument or Office Open XML)' },
    { kind: 'rtf', bytes: [0x7b, 0x5c, 0x72, 0x74, 0x66], what: 'an RTF document' },
    { kind: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d], what: 'a PDF document' },
];

class NotT602Error extends Error {
    constructor(kind, what) {
        super('This is not a Text602 text file: it is ' + what + '. 602view reads the DOS Text602 format (.602 / .t602, usually starting with "@CT").');
        this.name = 'NotT602Error';
        this.kind = kind;
    }
}

// Returns {kind, what} for a file that is certainly not a Text602 text file, else null.
function identifyForeignFormat(arrayBuffer) {
    const b = new Uint8Array(arrayBuffer, 0, Math.min(8, arrayBuffer.byteLength));
    const f = FOREIGN_FORMATS.find(x => x.bytes.length <= b.length && x.bytes.every((v, i) => b[i] === v));
    return f ? { kind: f.kind, what: f.what } : null;
}

// Text602 ends the document at the first 1A (the DOS end of file mark): nothing behind it is printed, not even the rest of its line
// (measured in Text602 3.1 by printing a 1A in the middle of a line and on a line of its own).
function cutAtEofMark(arrayBuffer) {
    const end = new Uint8Array(arrayBuffer).indexOf(0x1a);
    return end < 0 ? arrayBuffer : arrayBuffer.slice(0, end);
}

// Description: 602Reader class to read and render 602 files
class T602Reader {

    // Diagnostics (an ignored command, an unknown control character) go to `log` (warn, debug); a program can set its own, e.g. a silent one.
    log = console;

    constructor(arrayBuffer) {
        const foreign = identifyForeignFormat(arrayBuffer);
        if (foreign) throw new NotT602Error(foreign.kind, foreign.what);
        this.lineFileReader = new LineFileReader(cutAtEofMark(arrayBuffer));
        this.charsetMode = CharsetMode.LATIN;
        this.charsetTable = Charset.KEYBCS2;
    }

    render(documentWriter) {
        this.lineFileReader.onNextLine(line => this.#processLine(line, documentWriter));
        // the line terminator in front of the end mark starts one more line, and a line that does not fit makes the page that T602 ejects
        // (measured: a file whose last text line is the last that fits and that ends with a terminator is printed with a blank page after it)
        if (this.lineFileReader.lastEnded && documentWriter.endDocument) documentWriter.endDocument({ openLine: true });
        else if (documentWriter.endDocument) documentWriter.endDocument();
    }

    setCharsetMode(charsetMode) {
        this.charsetMode = charsetMode;
    }

    // Measured in Text602 3.1: @CT 3 and @CT 9 print like @CT 2 (KOI8-CS), a negative or a non numeric value like @CT 0.
    #setCharsetTable(charsetTable) {
        this.charsetTable = charsetTable >= Charset.KOI8CS ? Charset.KOI8CS : charsetTable === Charset.LATIN2 ? Charset.LATIN2 : Charset.KEYBCS2;
    }

    #processLine(line, documentWriter) {
        if (line.length === 0) {
            this.#processText(line, documentWriter);
            return;
        }

        const fullCmd = line.map(c => String.fromCharCode(c)).join('');
        const isAtCmd = fullCmd.startsWith('@');
        const isDotCmd = fullCmd.startsWith('.');

        if (isAtCmd || isDotCmd) {
            let cmd, param;
            if (isAtCmd) {
                cmd = fullCmd.substring(1, 3);
                param = fullCmd.length > 3 ? fullCmd.substring(4) : null;
            } else {
                const m = /^\.(\w+)/.exec(fullCmd);
                // ". text" or "...": T602 does not print a line that starts with a dot, whatever follows (measured in T602 3.1)
                if (!m) return;
                cmd = m[1];
                param = fullCmd.substring(cmd.length + 1);
            }

            try {
                if (isAtCmd) {
                    this.#processCmd(cmd, param, documentWriter);
                } else {
                    this.#processDotCmd(cmd, param, documentWriter);
                }
            } catch (e) {
                this.log.warn(e.message);
                // an unknown @command is printed as text by T602; an unknown .command is not printed at all
                if (isAtCmd) this.#processText(line, documentWriter);
            }
        } else {
            this.#processText(line, documentWriter);
        }
    }

    #processCmd(cmd, param, documentWriter) {
        switch (cmd) {
            case 'MT': documentWriter.setMarginTop(parseInt(param)); break;
            case 'MB': documentWriter.setMarginBottom(parseInt(param)); break;
            case 'TB': documentWriter.setTabs(param); break;
            case 'CT': 
                documentWriter.setCharTable(parseInt(param)); 
                this.#setCharsetTable(parseInt(param)); 
                break;
            case 'PN': documentWriter.setFirstPageNumber(parseInt(param)); break;
            case 'LH': documentWriter.setLineHeight(parseInt(param)); break;
            case 'LM': documentWriter.setLeftMargin(parseInt(param)); break;
            case 'RM': documentWriter.setRightMargin(parseInt(param)); break;
            case 'PL': documentWriter.setPageLength(parseInt(param)); break;
            case 'PO': documentWriter.setPrintLeftMargin(parseInt(param)); break;
            case 'OP': documentWriter.setPrintOmitPageNumber(); break;
            case 'HE': documentWriter.setHeader(param); break;
            case 'FO': documentWriter.setFooter(param); break;
    
            // examples: not sure what they do
            // @ST ,1,20,1,2,0,0,1,1,0,0,5,11,17,23,29,35,41,47,53,59,65,71,77,83,89,95,101,107,113,119,125,131,137,143,149,155,161,167,173,179,185,191,197,203,209
            // @ST ,1,65,1,2,2,0,1,1,0,0,6,12,18,24,30,36,42,48,54,60,66,72,78,84,90,96,102,108,114,120,126,132,138,144,150,156,162,168,174,180,186,192,198,204,210
            // @ST ,1,67,1,2,0,0,1,1,0,0,5,11,17,23,29,35,41,47,53,59,65,71,77,83,89,95,101,107,113,119,125,131,137,143,149,155,161,167,173,179,185,191,197,203,209
            // @ST ,1,78,1,2,0,0,1,1,0,0,5,11,17,23,29,35,41,47,53,59,65,71,77,83,89,95,101,107,113,119,125,131,137,143,149,155,161,167,173,179,185,191,197,203,209
            // @ST STANDARD,1,65,1,2,0,0,1,1,0,0,6,12,18,24,30,36,42,48,54,60,66,72,78,84,90,96,102,108,114,120,126,132,138,144,150,156,162,168,174,180,186,192,198,204,210            
            case 'ST': this.#cmdIgnore(cmd, param); break; //?
    
            case 'PA': documentWriter.newPage(); break;  //?
            case 'PG': if (documentWriter.setPrintPageNumber) documentWriter.setPrintPageNumber(); break; // page numbers on again (cancels @OP)
            case 'PC': this.#cmdIgnore(cmd, param); break; //Page Count?
            case 'HM': this.#cmdIgnore(cmd, param); break;
            case 'FM': this.#cmdIgnore(cmd, param); break;
            case 'CP': documentWriter.conditionalPage(parseInt(param)); break; // conditional page break, see docs/FORMAT.md
            case 'KP': this.#cmdIgnore(cmd, param); break; //?
            case 'IX': this.#cmdIgnore(cmd, param); break; //?
            case 'PI': this.#cmdPicture(param.split(','), documentWriter); break;
            case 'DF': this.#cmdIgnore(cmd, param); break;
            case 'NT': this.#cmdIgnore(cmd, param); break;
            case 'SV': this.#cmdIgnore(cmd, param); break;
            case 'DV': this.#cmdIgnore(cmd, param); break;
            case 'RP': this.#cmdIgnore(cmd, param); break; //?!
            default: 
                throw new Error('Unknown command ' + cmd + ' with param ' + param);
        }
    }

    #processDotCmd(cmd, param, documentWriter) {
        cmd = cmd.toUpperCase();
        switch (cmd) {
            case 'KP': this.#cmdIgnore(cmd, param); break; // Keep page / keep lines together?
            case 'KAP': this.#cmdIgnore(cmd, param); break; // Chapter title
            case 'ENDTEXT': this.#cmdIgnore(cmd, param); break; // End of text
            case 'PA': documentWriter.newPage(); break; // Page break
            case 'STOP': this.#cmdIgnore(cmd, param); break; // End of document
            case 'PI': this.#cmdPicture(param.split(','), documentWriter); break; // Picture
            case 'PROC': this.#cmdIgnore(cmd, param); break; // Procedure
            case 'FOR': this.#cmdIgnore(cmd, param); break; // For loop
            case 'ENDFOR': this.#cmdIgnore(cmd, param); break; // End of for loop
            default:
                throw new Error('Unknown dot command ' + cmd + ' with param ' + param);
        }
    }

    #cmdIgnore(cmd, param) {
        this.log.debug('Ignoring command', cmd, 'with param', param);
    }

    // .PI file,height,width,leftMargin[,rotation][,i]   (the line T602 inserts from Dokument > Obrazek; verified in T602 3.1:
    // height in lines, width and left margin in columns, rotation 0/90/180/270, "i" = inverse)
    // Text602 refuses a .PI line with fewer than 4 parameters or a height, width or left margin that is not a number ("Chybný příkaz pro
    // vložení obrázku .PI") and stops printing; a height or width of 0 stops it too (or crashes it). A viewer goes on: such a line shows
    // no picture and is reported to the log. A rotation other than 90, 180 or 270 is taken as 0, as Text602 does.
    #cmdPicture(params, documentWriter) {
        const p = params.map(x => x.trim());
        const count = v => /^\d+$/.test(v) ? parseInt(v, 10) : NaN;
        const [height, width, left] = [count(p[1]), count(p[2]), count(p[3])];
        if (p.length < 4 || !(height > 0) || !(width > 0) || Number.isNaN(left)) {
            this.log.warn('Invalid .PI command, no picture: .PI ' + params.join(','));
            return;
        }
        const rest = p.slice(4).map(x => x.toLowerCase());
        const rotation = rest.map(x => parseInt(x, 10)).find(n => [90, 180, 270].includes(n)) || 0;
        const picture = {
            file: p[0] || '',
            height,
            width,
            left,
            rotation,
            inverse: rest.includes('i'),
        };
        if (documentWriter && documentWriter.writePicture) documentWriter.writePicture(picture);
    }

    #charToUtf8(ch, charsetMode = CharsetMode.LATIN, charsetTable = Charset.KEYBCS2) {
        if (ch < 32) {
            return ' ';
        } else if (ch < 127) {
            return String.fromCharCode(ch);
        } else if (ch === 127) {
            return ' ';             // measured in Text602 3.1: 7F prints as a blank (the editor draws a house)
        } else {
            return CharsetTable[charsetMode][charsetTable][ch - 127];
        }
    }

    // 0x8D is T602's soft line end: it ends a wrapped line of a paragraph and is followed by LF only (not CR LF); the formatting
    // hyphen is 0xAD 0x8D at such a line end. Verified by printing samples/tests/T12SPEC.602 with T602 3.1: everywhere else (in
    // the middle of a line, or before CR LF) 0x8D is printed as the character of the code page table, and 0xAD 0x8D as '-' + that
    // character.
    #processText(line, documentWriter) {
        documentWriter.newLine();
        const soft = line.softEnd === true;
        for (let i = 0; i < line.length; i++) {
            const atEnd = soft && i === line.length - 1;
            if (line[i] === 0xad && line[i + 1] === 0x8d) { // formatting hyphen
                documentWriter.writeChar('-');
                i++;
                if (!(soft && i === line.length - 1)) this.#writeChar(documentWriter, 0x8d);
                continue;
            }
            if (line[i] === 0x8d) {
                if (!atEnd) this.#writeChar(documentWriter, 0x8d);
                continue;
            }
            if (line[i] < 32 || line[i] === 0xfe || line[i] === 0xad) {
                this.#processControlChar(line[i], documentWriter);
            } else {
                this.#writeChar(documentWriter, line[i]);
            }
        }
    }

    #writeChar(documentWriter, ch) {
        documentWriter.writeChar(this.#charToUtf8(ch, this.charsetMode, this.charsetTable));
    }

    #processControlChar(ch, documentWriter) {
        switch (ch) {
            case FontStyle.BOLD:
            case FontStyle.ITALIC:
            case FontStyle.WIDE:
            case FontStyle.HIGH:
            case FontStyle.UNDERLINE:
            case FontStyle.UPPER_INDEX:
            case FontStyle.LOWER_INDEX:
            case FontStyle.BIG:
            case FontStyle.ELITE:     // 12 cpi, toggle (observed: stays on until the next 0x01)
            case FontStyle.CONDENSED: // 17 cpi, toggle (also stays on across lines)
            case FontStyle.USER1: case FontStyle.USER2: case FontStyle.USER3:
            case FontStyle.USER4: case FontStyle.USER5: case FontStyle.USER6: // printer defined (see profiles)
                documentWriter.switchFontStyle(ch);
                break;

            case 0x09: documentWriter.writeTab(); break;
            case 0x8d: this.log.debug('8D', ch); break;
            case 0xad: this.log.debug('AD', ch); break;
            case 0xfe: this.#writeChar(documentWriter, 0x20); break; // non-breaking space
            default: 
                this.log.warn('Unknown control char', ch);
        }
    }
}

// Description: LineFileReader class to read 602 files line by line
class LineFileReader {
    constructor(arrayBuffer) {
        this.dataView = new DataView(arrayBuffer);
        this.dataViewPos = 0;
    }

    readChar() {
        try {
            return this.dataView.getUint8(this.dataViewPos++);
        } catch (e) {
            return 0;
        }
    }

    // A line ends at LF or at the end of the file; a 00 byte is an ordinary (unprinted) character of the line.
    readLine() {
        const line = [];
        let prevCh = 0, ended = false;
        while (this.dataViewPos < this.dataView.byteLength) {
            const ch = this.dataView.getUint8(this.dataViewPos++);
            if (ch === 10) { ended = true; break; }
            line.push(ch);
            prevCh = ch;
        }
        if (prevCh === 13) {
            line.pop();
        }
        line.softEnd = ended && prevCh !== 13; // ended by LF alone
        this.lastEnded = ended;                 // the last line of the file has its terminator

        return line;
    }

    onNextLine(callback) {
        while (this.dataViewPos < this.dataView.byteLength) {
            callback(this.readLine());
        }
    }
    
}
if (typeof module !== "undefined") module.exports = { NotT602Error, identifyForeignFormat, Charset, CharsetMode, CharsetTable, T602Reader, LineFileReader, FontStyle, LineHeight };
