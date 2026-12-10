'use strict';
/**
 * Bingo Cards module (formerly the stand-alone PHASES Bingo Generator).
 *
 * The card engine is the original, tested Python code. It runs as a hidden helper
 * process; this class starts it, sends it one JSON command per line and returns
 * the replies as promises. The engine keeps its data in its own folder:
 * %APPDATA%\PHASES Bingo Generator (projects, design templates, settings).
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

// Commands that change the open project (used for automatic saving).
const MUTATING = new Set(['rules.set', 'design.set', 'design.reset', 'design.fitGrid', 'template.load', 'print.set']);

function engineCommand(app) {
  if (process.env.PHASES_ENGINE_CMD) return { cmd: process.env.PHASES_ENGINE_CMD, args: [] };
  const packaged = path.join(process.resourcesPath || '', 'engine', 'phases_bingo_engine.exe');
  if (app.isPackaged) return fs.existsSync(packaged) ? { cmd: packaged, args: [] } : null;
  const root = path.join(__dirname, '..', 'engine');
  const py = path.join(root, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(py)) return { cmd: py, args: ['-u', path.join(root, 'engine_server.py')] };
  const built = path.join(root, 'dist', 'phases_bingo_engine', 'phases_bingo_engine.exe');
  return fs.existsSync(built) ? { cmd: built, args: [] } : null;
}

class BingoCards {
  constructor(app, emit) {
    this.app = app;
    this.emit = emit;
    this.proc = null;
    this.pending = new Map();
    this.nextId = 1;
    this.readyPromise = null;
    this.dirty = false;
    this.path = '';
    this.autosaveTimer = null;
    this.stopping = false;
    this.lastError = null;
    this.stderrTail = '';
  }

  /** Start the engine (once). Resolves when it reports "ready". */
  start() {
    if (this.readyPromise) return this.readyPromise;
    const spec = engineCommand(this.app);
    if (!spec) {
      this.lastError = 'The Bingo Cards engine is missing from this installation.';
      return Promise.reject(new Error(this.lastError));
    }
    this.readyPromise = new Promise((resolve, reject) => {
      let proc;
      try {
        proc = spawn(spec.cmd, spec.args, {
          windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
        });
      } catch (e) { this.readyPromise = null; reject(e); return; }
      this.proc = proc;
      const timer = setTimeout(() => reject(new Error('The Bingo Cards engine did not start (timeout).')), 60000);
      readline.createInterface({ input: proc.stdout }).on('line', (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.event === 'ready') { clearTimeout(timer); this.lastError = null; resolve(msg.data); return; }
        if (msg.event) { this.emit('cardsProgress', msg.data); return; }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (typeof msg.dirty === 'boolean') this.dirty = msg.dirty;
        if (typeof msg.path === 'string') this.path = msg.path;
        if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || 'Bingo Cards engine error'));
      });
      proc.stderr.on('data', (d) => { this.stderrTail = (this.stderrTail + d.toString()).slice(-4000); });
      proc.on('error', (e) => { clearTimeout(timer); this.lastError = e.message; this.proc = null; this.readyPromise = null; reject(e); });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        this.proc = null; this.readyPromise = null;
        const err = new Error('The Bingo Cards engine stopped unexpectedly. Your saved projects are safe; try again.');
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
        if (!this.stopping) {
          this.lastError = err.message;
          console.error('Bingo engine exited', code, this.stderrTail);
          this.emit('cardsEngine', { ok: false, error: err.message });
        }
      });
    });
    return this.readyPromise;
  }

  async request(cmd, args = {}, timeoutMs = 300000) {
    await this.start();
    if (!this.proc) throw new Error('The Bingo Cards engine is not running.');
    const id = this.nextId++;
    const result = await new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`The Bingo Cards engine did not answer (${cmd}).`)); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.proc.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
    });
    if (MUTATING.has(cmd)) this.scheduleAutosave();
    return result;
  }

  /** Save design/print changes a moment after the last edit (like the rest of the app). */
  scheduleAutosave() {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.request('project.autosave').then((r) => { if (r && r.saved) this.emit('cardsSaved', r); }).catch(() => {});
    }, 1500);
  }

  /** Called when the app closes: save pending changes, then stop the engine. */
  async shutdown() {
    clearTimeout(this.autosaveTimer);
    if (!this.proc) return;
    try { await Promise.race([this.request('project.autosave'), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    this.stopping = true;
    try { this.proc.stdin.end(); } catch {}
    const proc = this.proc;
    await new Promise((r) => { const t = setTimeout(() => { try { proc && proc.kill(); } catch {} r(); }, 3000); if (proc) proc.once('exit', () => { clearTimeout(t); r(); }); else r(); });
  }
}

module.exports = { BingoCards };
