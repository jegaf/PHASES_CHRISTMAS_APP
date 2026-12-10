'use strict';
/** Crash-safe JSON storage: write temp → fsync → rename, keeping the previous version as .bak. */
const fs = require('fs');
const path = require('path');

class JsonStore {
  constructor(file, defaults) { this.file = file; this.defaults = defaults; this.timer = null; this.pending = null; }

  load() {
    for (const f of [this.file, this.file + '.bak']) {
      try { if (fs.existsSync(f)) return { ...this.defaults(), ...JSON.parse(fs.readFileSync(f, 'utf8')) }; } catch (e) { /* try backup */ }
    }
    return this.defaults();
  }

  saveNow(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(tmp, this.file);
  }

  /** Coalesce bursts of changes (e.g. while calling numbers quickly) but always write within 150 ms. */
  save(data) {
    this.pending = data;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; const d = this.pending; this.pending = null; try { this.saveNow(d); } catch (e) { console.error('save failed', e); } }, 150);
  }

  flush() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } if (this.pending) { const d = this.pending; this.pending = null; this.saveNow(d); } }
}
module.exports = { JsonStore };
