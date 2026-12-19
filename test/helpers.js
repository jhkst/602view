const { T602Reader } = require('../602reader.js');

// Writer that records every call, so the reader can be tested without a DOM.
class RecordingWriter {
  constructor() { this.calls = []; this.text = ''; }
  newLine() { this.calls.push(['newLine']); this.text += '\n'; }
  newPage() { this.calls.push(['newPage']); }
  writeChar(c) { this.calls.push(['char', c]); this.text += c; }
  writeTab() { this.calls.push(['tab']); this.text += '\t'; }
  switchFontStyle(s) { this.calls.push(['style', s]); }
  // every other setXxx just gets recorded
  static make() {
    return new Proxy(new RecordingWriter(), {
      get(t, p) {
        if (p in t) return t[p];
        return (...a) => t.calls.push([String(p), ...a]);
      }
    });
  }
}

function toBuf(bytes) {
  if (typeof bytes === 'string') bytes = Buffer.from(bytes, 'latin1');
  const b = Uint8Array.from(bytes);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

function render(bytes, { mode } = {}) {
  const w = RecordingWriter.make();
  const r = new T602Reader(toBuf(bytes));
  if (mode !== undefined) r.setCharsetMode(mode);
  r.render(w);
  return w;
}

module.exports = { render, toBuf, RecordingWriter };
