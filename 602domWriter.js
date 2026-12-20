// Description: DOM writer for 602text
// FontStyle and LineHeight come from 602reader.js: in the browser both scripts share one scope, Node gets them with require.
/* global FontStyle, LineHeight */
const DW_Const = typeof FontStyle !== 'undefined' ? { FontStyle, LineHeight } : require('./602reader.js');
class DOMWriter {

    // options.charFilter: optional function applied to every character (printer profiles without accents)
    constructor(parent, options = {}) {
        parent.replaceChildren();
        this.doc = parent.ownerDocument;                // no global document: a writer works in the document of its parent element
        this.log = options.log || console;              // options.log: { warn } for the diagnostics of an unknown font style
        this.charFilter = options.charFilter || null;
        this.advanceEm = options.advanceEm || 0.6; // width of a character in em, used when the layout cannot be measured
        this.userScaleX = options.userScaleX || {}; // { user2: 2 }: user fonts that the profile draws wider (used when the layout cannot be measured)
        this.pictureUrl = options.pictureUrl || null; // (file name) => url of a picture the browser can show, or null
        this.pictureNote = options.pictureNote || null; // (file name) => why the picture is not shown (printed in its frame), or null
        this.allTagClass = 'c602';
        this.parent = parent;
        
        this.currentTag = parent;
        this.currentPageTag = null;
        this.charTable;
        this.currentClasses = [];
        this.tabs = '-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T-----T'
        this.marginTop = 3;
        this.marginBottom = 3;
        this.leftMargin = 1;
        this.rightMargin = 65;
        this.pageLength = 55;
        this.printLeftMargin = options.leftColumns !== undefined ? options.leftColumns : 5; // left margin for printout (T602 dialog: 5)
        this.firstPageNumber = 1; // first page number
        this.lineHeight = 6;  // 6 == 1, 4 == 1.5, 3 == 2
        this.header = null;
        this.footer = null;
        this.printOmitPage = false;
        this.charsetMode = 0;

        this.pageLinesCounter = 0;
        this.charOnLineCounter = 0;

        this.readingHeader = true;
        this.lineOpen = false;
        this.lineTall = false;
        this.curLineSpacing = 1;
        this.prevSpacing = 1;   // the gap behind the line above the current one, in lines
        this.currentPageNumber = 0;
    }

    setCharTable(charTable) { this.charTable = charTable; }
    setTabs(tabs) { this.tabs = tabs; }
    setMarginTop(marginTop) { this.marginTop = marginTop; }
    setMarginBottom(marginBottom) { this.marginBottom = marginBottom; }
    setLeftMargin(leftMargin) { this.leftMargin = leftMargin;}
    setRightMargin(rightMargin) { this.rightMargin = rightMargin; }
    setPageLength(pageLength) { this.pageLength = pageLength; }
    // @PO is stored but, as in the original T602 print output, does not move the text:
    // the left column comes from the print dialog (default 5).
    setPrintLeftMargin(printLeftMargin) { this.printLeftMarginFromFile = printLeftMargin; }
    setFirstPageNumber(firstPageNumber) { this.firstPageNumber = firstPageNumber; }
    setLineHeight(lineHeight) {
        this.lineHeight = lineHeight;
        this.#setLineClass();
        if (this.lineOpen && this.currentPageTag) this.#markLine();   // the first line of a page is open already and nothing is written on it
    }
    setPrintOmitPageNumber() { this.printOmitPage = true; }
    setPrintPageNumber() { this.printOmitPage = false; } // @PG: page numbers on again (measured: from the page it stands on)
    setHeader(header) { this.header = header; }
    setFooter(footer) { this.footer = footer; }
    setCharsetMode(charsetMode) { this.charsetMode = charsetMode; }


    // Page model (verified against the original T602 3.1 print output):
    //   line 0 = header, lines 1..MT-1 blank, text lines MT .. PL-MB-1, blank, last line (PL-1) = footer.
    //   `pageLinesCounter` is the index of the currently open line on the page.
    newPage() {
        const pageClass = 'page';

        let copyStyles = null;
        if (this.currentTag.tagName === 'SPAN') {
            copyStyles = this.currentTag.className.split(' ').filter(c => c && c !== this.allTagClass);
            copyStyles.forEach(c => this.#switchStyleClass(c));
        }
        if (this.currentPageTag) {
            this.#closePage();
        }

        const pageTag = this.doc.createElement('div');
        this.pagesMade = (this.pagesMade || 0) + 1;
        this.currentPageNumber = this.firstPageNumber++;
        pageTag.setAttribute('title', 'Page ' + this.currentPageNumber);
        pageTag.style.setProperty('--c602-lines', String(this.pageLength)); // used by the print rules of the profile
        pageTag.className = [this.allTagClass, pageClass].join(' ');
        this.parent.appendChild(pageTag);
        this.currentTag = pageTag;
        this.currentPageTag = pageTag;
        this.currentClasses = []; //???
        this.pageLinesCounter = 0;
        this.tallExtra = 0;   // what high/big lines add to the paper: the page is that much taller, but they do not count against @PL (see writeChar)
        this.prevSpacing = 1;
        this.lineOpen = true;
        this.lineTall = false;

        // line 0: header (or blank), then blank lines up to the first text line
        pageTag.appendChild(this.#runningText(this.#leftMarginSpaces() + this.#expand(this.header), 'header'));
        for (let i = 0; i < this.marginTop; i++) {
            this.#lineBreak(1);
        }
        this.charOnLineCounter = 0;
        // A page starts with no classes, so an @LH from the header of the document (every file of Text602 1.00 has one) or from an earlier
        // page would be lost: the first text line gets its mark again.
        if (this.lineHeight !== DW_Const.LineHeight.SINGLE) { this.#setLineClass(); this.#markLine(); }

        if (copyStyles) {
            copyStyles.forEach(c => this.#switchStyleClass(c));
        }
    }

    // header, footer and page number are page furniture: a span a profile may mute
    #runningText(text, kind) {
        const span = this.doc.createElement('span');
        span.className = [this.allTagClass, 'running', kind].join(' ');
        span.appendChild(this.doc.createTextNode(text));
        return span;
    }

    #expand(text) {
        return text ? text.replace(/#/g, String(this.currentPageNumber)) : '';
    }

    // append a <br> + left margin to the current page and advance the open line
    #lineBreak(spacing) {
        let tag = this.currentTag;
        if (tag.tagName === 'SPAN') {
            tag = tag.parentElement;
        }
        tag.appendChild(this.doc.createElement('br'));
        tag.appendChild(this.doc.createTextNode(this.#leftMarginSpaces()));
        this.pageLinesCounter += spacing;
    }

    #closePage() {
        // leave any open styles, pad to the last line, write the footer there
        while (this.currentTag !== this.currentPageTag && this.currentTag.parentElement) {
            this.currentTag = this.currentTag.parentElement;
        }
        while (this.pageLinesCounter < this.pageLength - 1) {   // counted lines: the number stands on the paper line that follows the second lines of the high ones (measured)
            this.#lineBreak(1);
        }
        if (this.tallExtra > 0) { // the page is taller than @PL lines: the profile squeezes the sheet to what is really on it
            this.currentPageTag.style.setProperty('--c602-lines', String(this.pageLength + this.tallExtra));
        }
        if (this.ejectedBlank) {  // the page that T602 ejects after a last line that filled the page carries nothing, not even a header or a number
            for (const r of [...this.currentPageTag.querySelectorAll('.running')]) r.remove();
        } else if (this.footer) {
            this.currentPageTag.appendChild(this.#runningText(this.#expand(this.footer), 'footer'));
        } else if (!this.printOmitPage) {
            // automatic page number: centred in a 65 column text area on the last line
            // (original T602 print: independent of @LM/@RM/@PO; not printed with @OP or a footer)
            const num = String(this.currentPageNumber);
            this.currentPageTag.appendChild(this.#runningText(' '.repeat(Math.max(0, Math.floor((65 - num.length) / 2))) + num, 'pagenum'));
        }
    }

    endDocument(opts) {
        if (!this.pagesMade) this.newPage();
        if (opts && opts.openLine && this.pagesMade && !this.readingHeader) {   // the terminator of the last line starts one more line
            const pages = this.pagesMade;
            this.newLine();
            this.ejectedBlank = this.pagesMade > pages;
        }            // a document without any text (settings only) is one empty page, not nothing
        if (this.currentPageTag) {
            this.#closePage();
        }
    }

    #leftMarginSpaces() {
        // return ' '.repeat(this.leftMargin + this.printLeftMargin);
        return ' '.repeat(this.printLeftMargin);
    }

    switchFontStyle(fontStyle) {
        switch (fontStyle) {
            case DW_Const.FontStyle.BOLD: this.#switchStyleClass('bold'); break;
            case DW_Const.FontStyle.ITALIC: this.#switchStyleClass('italic'); break;
            case DW_Const.FontStyle.UNDERLINE: this.#switchStyleClass('underline'); break;
            case DW_Const.FontStyle.WIDE: this.#switchStyleClass('wideFont'); break;
            case DW_Const.FontStyle.HIGH: this.#switchStyleClass('highFont'); break;
            case DW_Const.FontStyle.UPPER_INDEX: this.#switchStyleClass('upperIndex'); break;
            case DW_Const.FontStyle.LOWER_INDEX: this.#switchStyleClass('lowerIndex'); break;
            case DW_Const.FontStyle.BIG: this.#switchStyleClass('bigFont'); break;
            case DW_Const.FontStyle.ELITE: this.#switchStyleClass('elite'); break;
            case DW_Const.FontStyle.CONDENSED: this.#switchStyleClass('condensed'); break;
            case DW_Const.FontStyle.USER1: this.#switchStyleClass('user1'); break;
            case DW_Const.FontStyle.USER2: this.#switchStyleClass('user2'); break;
            case DW_Const.FontStyle.USER3: this.#switchStyleClass('user3'); break;
            case DW_Const.FontStyle.USER4: this.#switchStyleClass('user4'); break;
            case DW_Const.FontStyle.USER5: this.#switchStyleClass('user5'); break;
            case DW_Const.FontStyle.USER6: this.#switchStyleClass('user6'); break;
            default: this.log.warn('Unknown font style', fontStyle);
        }
    }

    #switchStyleClass(className) {
        if (this.currentTag.className.split(' ').includes(className)) {
            this.#adjustStyle(this.currentTag);
            this.currentTag = this.currentTag.parentElement;
        } else {
            const span = this.doc.createElement('span');
            span.className = [this.allTagClass, this.currentClasses, className].join(' ');
            if ((className === 'highFont' || className === 'bigFont') && this.#tallUp() > 0) span.style.setProperty('--c602-up', String(this.#tallUp()));
            this.currentTag.appendChild(span);
            this.currentTag = span;
        }
    }

    #adjustStyle(tag) { // adjust width of span of wide and big font
        // em, not px: the font size changes with the printer profile and for printing
        const w = tag.getBoundingClientRect().width;
        const win = this.doc.defaultView, fs = parseFloat(win && win.getComputedStyle ? win.getComputedStyle(tag).fontSize : '') || 0;
        if (w > 0) {
            tag.style.width = fs > 0 ? +(w / fs).toFixed(4) + 'em' : w + 'px';
        } else {
            // no layout available (rendering without a browser, e.g. the command line tool): characters of a monospaced font
            // (the browser measures the box after its transform, so wide and big text and scaled user fonts count twice the width)
            let k = 1;
            for (const c of tag.className.split(/\s+/)) { if (c === 'wideFont' || c === 'bigFont') k *= 2; else if (this.userScaleX[c]) k *= this.userScaleX[c]; }
            tag.style.width = +(tag.textContent.length * this.advanceEm * k).toFixed(4) + 'em';
        }
    }

    writeChar(utf8Char) {
        if (this.charFilter) utf8Char = this.charFilter(utf8Char);
        this.currentTag.appendChild(this.doc.createTextNode(utf8Char));
        // if it's wide or big font add 2 spaces
        const classNames = this.currentTag.className.split(' ');
        if (classNames.includes('highFont') || classNames.includes('bigFont')) {
            if (!this.lineTall) this.#markTall();
            this.lineTall = true;
        }
        if (classNames.includes('wideFont') || classNames.includes('bigFont')) {
            this.charOnLineCounter += 2;
        } else {
            this.charOnLineCounter++;
        }
    }

    writeTab() {
        // Observed in the original T602 3.1: a literal 0x09 does NOT jump to the ruler stops,
        // it just advances 6 columns (real documents never contain it; the editor stores spaces).
        for (let i = 0; i < 6; i++) this.writeChar(' ');
    }

    // The gap after a line is the line height (@LH) that was in effect while that line was written
    // (original T602 print, E_LHM.602), so remember it when the line starts.
    newLine() {
        if (this.readingHeader) {
            this.readingHeader = false;
            this.newPage();
        }
        this.charOnLineCounter = 0;
        if (this.lineOpen) { // the line left open by newPage() is the first text line
            this.lineOpen = false;
            this.curLineSpacing = this.#lineSpacing();
            return;
        }
        if (this.breakBeforeNextLine) {
            this.breakBeforeNextLine = false;
            this.newPage();
            this.lineOpen = false;
            this.curLineSpacing = this.#lineSpacing();
            return;
        }
        const sp = this.curLineSpacing;
        this.lineTall = false;
        this.#advance(sp);
    }

    // @CP n: measured in the original T602 (docs/FORMAT.md): the following text needs n/2 (rounded down) single
    // lines; if fewer than that are left on the page, the next line starts a new page. The unit does not depend on @LH.
    conditionalPage(n) {
        if (!(n > 0) || this.lineOpen || !this.currentPageTag) return; // nothing written on this page yet
        const free = this.pageLength - this.marginBottom - this.pageLinesCounter - this.curLineSpacing;
        if (Math.floor(n / 2) > free) this.breakBeforeNextLine = true;
    }

    // .PI picture (T602 3.1: the picture takes `height` lines between the previous and the next text line, the .PI line
    // itself prints nothing; the left margin is in columns). Without the picture file a framed placeholder is shown.
    writePicture(pic) {
        if (this.readingHeader) { this.readingHeader = false; this.newPage(); }
        const h = Math.max(1, pic.height);
        if (this.lineOpen) { // first thing on the page: use the open line
            this.lineOpen = false;
        } else {
            this.newLine();
        }
        if (this.pageLinesCounter + h + this.marginBottom > this.pageLength && this.pageLinesCounter > 0) {
            this.newPage();
            this.lineOpen = false;
        }
        let tag = this.currentTag;
        while (tag.tagName === 'SPAN' && tag.parentElement) tag = tag.parentElement;
        const box = this.doc.createElement('span');
        box.className = [this.allTagClass, 'picture'].join(' ');
        box.style.setProperty('--pic-h', String(h));
        box.style.setProperty('--pic-w', String(pic.width));
        box.style.marginLeft = pic.left + 'ch';
        box.title = pic.file;
        const url = this.pictureUrl ? this.pictureUrl(pic.file) : null;
        if (url) {
            const img = this.doc.createElement('img');
            img.src = url; img.alt = pic.file;
            if (pic.rotation) {
                img.className = 'rot' + pic.rotation;
                // 90/270: the box of the image is swapped (css) and then centred and turned
                img.style.transform = (pic.rotation === 90 || pic.rotation === 270 ? 'translate(-50%, -50%) ' : '') + 'rotate(' + pic.rotation + 'deg)';
            }
            if (pic.inverse) img.style.filter = 'invert(1)';
            img.addEventListener('error', () => { img.remove(); box.classList.add('placeholder'); });
            box.appendChild(img);
        } else {
            box.classList.add('placeholder');
            const note = this.pictureNote ? this.pictureNote(pic.file) : null;
            if (note) {
                box.title = pic.file + ': ' + note;
                const why = this.doc.createElement('span');
                why.className = 'pictureNote';
                why.textContent = note;
                box.appendChild(why);
            }
        }
        const label = this.doc.createElement('span');
        label.className = 'pictureLabel';
        label.textContent = pic.file + (pic.rotation ? ' \u21bb' + pic.rotation + '\u00b0' : '') + (pic.inverse ? ' (inv)' : '');
        box.appendChild(label);
        tag.appendChild(box);
        this.pageLinesCounter += h - 1; // the picture's first line is the current one
        this.curLineSpacing = 1;
    }

    // move to the next line; returns true if a new page was started
    #advance(spacing) {
        if (this.pageLinesCounter + spacing + this.marginBottom >= this.pageLength) {
            this.newPage();
            this.lineOpen = false;
            this.curLineSpacing = this.#lineSpacing();
            return true;
        }
        this.#lineBreak(spacing);
        this.prevSpacing = spacing;
        this.curLineSpacing = this.#lineSpacing();
        this.#markLine();
        return false;
    }

    // The class of the line height for the styled spans (bold ...) that are opened while it is in effect
    #setLineClass() {
        const classPrefix = 'lineHeight';
        this.currentClasses = this.currentClasses.filter(c => !c.startsWith(classPrefix));
        this.currentClasses.push(classPrefix + this.lineHeight);
    }

    // The gap behind a line is the line height that was in effect while the line was written (T602, E_LHM.602): every line that starts
    // under @LH 1.5 or 2 carries an empty span of that height, the layout (and a browser) makes the whole line box that high.
    #markLine() {
        if (this.lineHeight === DW_Const.LineHeight.SINGLE) return;
        let tag = this.currentTag;
        if (tag.tagName === 'SPAN') tag = tag.parentElement;
        const span = this.doc.createElement('span');
        span.className = [this.allTagClass, 'lineHeight' + this.lineHeight, 'lineMark'].join(' ');
        span.style.setProperty('--c602-box', String(this.#lineSpacing()));
        tag.appendChild(span);
    }

    // High and big text (T602, measured with X_LHC): the baseline of such a line is max(gap of the line above, 2) lines below the baseline above, and the next
    // line is the gap of the line itself below it. The doubled glyphs are drawn one line below a normal baseline (the transform of .highFont), so after a gap of 1.5 or
    // 2 lines they are drawn `up` lines higher, and the line is `extra` = 1 - up lines taller than its gap (the paper that the doubled glyphs need before the next line).
    #tallUp() { return Math.min(1, Math.max(0, this.prevSpacing - 1)); }
    #markTall() {
        const extra = 1 - this.#tallUp();
        this.tallExtra += extra;
        if (!this.currentPageTag) return;
        const span = this.doc.createElement('span');
        span.className = [this.allTagClass, 'tallMark'].join(' ');
        span.style.setProperty('--c602-box', String(this.curLineSpacing + extra));
        span.style.setProperty('--c602-extra', String(extra));
        this.currentPageTag.appendChild(span);
    }

    #lineSpacing() {
        switch (this.lineHeight) {
            case DW_Const.LineHeight.SINGLE: return 1;
            case DW_Const.LineHeight.ONE_HALF: return 1.5;
            case DW_Const.LineHeight.DOUBLE: return 2;
            default: return 1;
        }
    }
}

if (typeof module !== "undefined") module.exports = { DOMWriter };
