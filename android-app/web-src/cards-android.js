'use strict';
/**
 * Bingo Cards on Android: same interface as main/bingoCards.js. Instead of a helper process, the
 * original Python card engine (engine/engine_server.py + phases_bingo/) runs inside the app (Chaquopy).
 * Java passes one JSON command at a time to it on a background thread and returns the JSON reply.
 */
const MUTATING = new Set(['rules.set', 'design.set', 'design.reset', 'design.fitGrid', 'template.load', 'print.set']);

class BingoCards {
  constructor(native, emit, dataDir) {
    this.native = native; this.emit = emit; this.dataDir = dataDir;
    this.nextId = 1; this.readyPromise = null; this.dirty = false; this.path = ''; this.autosaveTimer = null; this.lastError = null;
    native.addListener('engineEvent', (e) => { try { const m = JSON.parse(e.json); if (m && m.data) this.emit('cardsProgress', m.data); } catch {} });
  }

  start() {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this.native.engineStart({ dataDir: this.dataDir })
      .then((r) => { this.lastError = null; return r; })
      .catch((e) => { this.readyPromise = null; this.lastError = e.message; this.emit('cardsEngine', { ok: false, error: e.message }); throw new Error('The Bingo Cards engine could not start: ' + e.message); });
    return this.readyPromise;
  }

  async request(cmd, args = {}) {
    await this.start();
    const id = this.nextId++;
    const r = await this.native.engineCall({ json: JSON.stringify({ id, cmd, args }) });
    const msg = JSON.parse(r.json);
    if (typeof msg.dirty === 'boolean') this.dirty = msg.dirty;
    if (typeof msg.path === 'string') this.path = msg.path;
    if (!msg.ok) throw new Error(msg.error || 'Bingo Cards engine error');
    if (MUTATING.has(cmd)) this.scheduleAutosave();
    return msg.result;
  }

  scheduleAutosave() {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.request('project.autosave').then((r) => { if (r && r.saved) this.emit('cardsSaved', r); }).catch(() => {});
    }, 1500);
  }

  /** Called when the app goes to the background: save pending card-project changes. */
  async shutdown() {
    clearTimeout(this.autosaveTimer);
    if (!this.readyPromise) return;
    try { await Promise.race([this.request('project.autosave'), new Promise((r) => setTimeout(r, 4000))]); } catch {}
  }
}

module.exports = { BingoCards };
