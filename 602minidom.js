'use strict';
// A very small DOM: just what the DOM writer (602domWriter.js), the layout (602layout.js) and the HTML export need, so that converting a document
// on the command line does not need jsdom (about 17 MB, and most of the time of a conversion). Elements and text nodes, attributes, class list, a
// style declaration, textContent, a few selectors (tag, .class, descendants, comma lists) and outerHTML. There is no layout: getBoundingClientRect
// gives zeros, which is the "cannot be measured" case the writer already handles. test/minidom.test.js compares the whole output with jsdom's.

const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link']);
const REFLECT = ['id', 'title', 'src', 'alt', 'lang', 'href'];        // properties that are attributes (el.title = x is setAttribute('title', x))
const kebab = s => s.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');   // < and > too, like the current HTML serialization

class MiniStyle {
    constructor(owner) {
        const map = new Map();
        const touch = () => { if (!owner._attrs.has('style')) owner._attrs.set('style', ''); };      // the style attribute keeps its place among the attributes, as in a browser
        Object.defineProperty(this, '_map', { value: map });
        Object.defineProperty(this, '_touch', { value: touch });
        // el.style.marginLeft = '5ch' works like in a browser: any other property name is a CSS property in camel case
        return new Proxy(this, {
            get: (t, k) => (k in t || typeof k === 'symbol') ? t[k] : (map.get(kebab(k)) || ''),
            set: (t, k, v) => { touch(); if (v === '' || v === null) map.delete(kebab(k)); else map.set(kebab(k), String(v)); return true; },
        });
    }
    setProperty(k, v) { this._touch(); this._map.set(k, String(v)); }
    getPropertyValue(k) { return this._map.get(k) || ''; }
    removeProperty(k) { const v = this.getPropertyValue(k); this._map.delete(k); return v; }
    get cssText() { return [...this._map].map(([k, v]) => k + ': ' + v + ';').join(' '); }
    get length() { return this._map.size; }
}

class MiniText {
    constructor(doc, data) { this.ownerDocument = doc; this.parentNode = null; this.nodeType = 3; this.nodeName = '#text'; this.data = String(data); }
    get nodeValue() { return this.data; }
    get textContent() { return this.data; }
    set textContent(v) { this.data = String(v); }
    get parentElement() { return this.parentNode; }
    remove() { if (this.parentNode) this.parentNode._detach(this); }
}

class MiniClassList {
    constructor(el) { this.el = el; }
    _list() { return (this.el.getAttribute('class') || '').split(/\s+/).filter(Boolean); }
    contains(c) { return this._list().includes(c); }
    add(...cs) { const l = this._list(); for (const c of cs) if (!l.includes(c)) l.push(c); this.el.setAttribute('class', l.join(' ')); }
    remove(...cs) { this.el.setAttribute('class', this._list().filter(c => !cs.includes(c)).join(' ')); }
    toggle(c, force) { const has = this.contains(c), want = force === undefined ? !has : !!force; if (want) this.add(c); else this.remove(c); return want; }
    get length() { return this._list().length; }
    [Symbol.iterator]() { return this._list()[Symbol.iterator](); }
    toString() { return this._list().join(' '); }
}

class MiniElement {
    constructor(doc, tag) {
        this.ownerDocument = doc; this.parentNode = null; this.nodeType = 1;
        this.tagName = tag.toUpperCase(); this.nodeName = this.tagName;
        this.childNodes = [];
        this._attrs = new Map();
        this._style = null;
        this._classList = null;
    }
    get style() { return this._style || (this._style = new MiniStyle(this)); }
    get classList() { return this._classList || (this._classList = new MiniClassList(this)); }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this._attrs.set('class', String(v)); }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    // attributes: the style attribute is the serialized style declaration
    setAttribute(k, v) {
        if (k === 'style') { const s = this.style; for (const key of [...s._map.keys()]) s._map.delete(key); for (const d of String(v).split(';')) { const i = d.indexOf(':'); if (i > 0) s._map.set(d.slice(0, i).trim(), d.slice(i + 1).trim()); } return; }
        this._attrs.set(k, String(v));
    }
    getAttribute(k) {
        if (k === 'style') return this._style && this._style.length ? this._style.cssText : null;
        return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    removeAttribute(k) { this._attrs.delete(k); }
    get attributes() {
        const a = [];
        for (const [name, value] of this._attrs) {
            if (name !== 'style') a.push({ name, value });
            else if (this._style && this._style.length) a.push({ name, value: this._style.cssText });
        }
        return a;
    }
    // tree
    _detach(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
    appendChild(n) { if (n.parentNode) n.parentNode._detach(n); n.parentNode = this; this.childNodes.push(n); return n; }
    append(...ns) { for (const n of ns) this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n); }
    replaceChildren(...ns) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.append(...ns); }
    remove() { if (this.parentNode) this.parentNode._detach(this); }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    addEventListener() { /* nothing is ever loaded here, so there is nothing to listen for */ }
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
    set textContent(v) { if (String(v) === '') this.replaceChildren(); else this.replaceChildren(this.ownerDocument.createTextNode(v)); }
    // selectors: "a, b", compound = tag and/or .classes, descendant combinator (a space)
    querySelectorAll(sel) {
        const alts = sel.split(',').map(s => s.trim().split(/\s+/).map(c => {
            const m = /^([a-zA-Z][a-zA-Z0-9]*)?((?:\.[\w-]+)*)$/.exec(c);
            if (!m) throw new Error('minidom: unsupported selector ' + sel);
            return { tag: m[1] ? m[1].toUpperCase() : null, classes: m[2] ? m[2].split('.').slice(1) : [] };
        }));
        const test = (el, c) => (!c.tag || el.tagName === c.tag) && c.classes.every(k => el.classList.contains(k));
        const matches = (el, chain) => {                       // the last compound matches el, the earlier ones some ancestors in order (also above this element, as in a browser)
            if (!test(el, chain[chain.length - 1])) return false;
            let i = chain.length - 2;
            for (let a = el.parentElement; i >= 0 && a; a = a.parentElement) if (test(a, chain[i])) i--;
            return i < 0;
        };
        const out = [];
        const walk = n => { for (const c of n.childNodes) if (c.nodeType === 1) { if (alts.some(ch => matches(c, ch))) out.push(c); walk(c); } };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    get outerHTML() {
        const tag = this.tagName.toLowerCase();
        let s = '<' + tag;
        for (const { name, value } of this.attributes) s += ' ' + name + '="' + escAttr(value) + '"';
        s += '>';
        if (VOID.has(tag)) return s;
        return s + this.innerHTML + '</' + tag + '>';
    }
    get innerHTML() { return this.childNodes.map(n => n.nodeType === 3 ? escText(n.data) : n.outerHTML).join(''); }
}
for (const p of REFLECT) Object.defineProperty(MiniElement.prototype, p, { get() { return this.getAttribute(p) || ''; }, set(v) { this.setAttribute(p, v); } });

class MiniDocument {
    constructor() { this.nodeType = 9; this.defaultView = null; this.body = this.createElement('body'); }
    createElement(tag) { return new MiniElement(this, tag); }
    createTextNode(text) { return new MiniText(this, text); }
}

function createDocument() { return new MiniDocument(); }
if (typeof module !== 'undefined') module.exports = { createDocument, MiniElement, MiniText, MiniDocument };
