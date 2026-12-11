'use strict';
/** JsonStore for Android: same interface as main/store.js. Reads come from the files loaded at start-up;
 *  writes go to Java, which writes temp → fsync → rename and keeps the previous version as .bak. */
const preloaded = new Map();
let native = null;

class JsonStore {
  static init(nativePlugin, filesByPath) { native = nativePlugin; for (const [k, v] of Object.entries(filesByPath)) preloaded.set(k, v); }
  constructor(file, defaults) { this.file = file; this.defaults = defaults; this.timer = null; this.pending = null; }

  load() {
    for (const f of [this.file, this.file + '.bak']) {
      try { if (preloaded.has(f)) return { ...this.defaults(), ...JSON.parse(preloaded.get(f)) }; } catch (e) { /* try backup */ }
    }
    return this.defaults();
  }

  saveNow(data) {
    const text = JSON.stringify(data);
    preloaded.set(this.file, text);
    native.writeJson({ path: this.file, text }).catch((e) => console.error('save failed', this.file, e));
  }

  save(data) {
    this.pending = data;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; const d = this.pending; this.pending = null; try { this.saveNow(d); } catch (e) { console.error('save failed', e); } }, 150);
  }

  flush() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } if (this.pending) { const d = this.pending; this.pending = null; this.saveNow(d); } }
}
module.exports = { JsonStore };
