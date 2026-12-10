'use strict';
/** Bingo Blackout controller: one state object, saved on every change, optional automatic calling. */
const path = require('path');
const { JsonStore } = require('./store');
const R = require('../shared/bingoRules');

class Bingo {
  constructor(dataDir, emit) {
    this.emit = emit;
    this.store = new JsonStore(path.join(dataDir, 'bingo', 'bingo_state.json'), R.initialState);
    this.s = R.migrate(this.store.load());
    this.store.saveNow(this.s);
    this.s.autoCalling = false;              // never resumes automatic calling after a restart
    this.timer = null; this.nextAutoAt = null;
  }
  snapshot() { return { ...this.s, nextAutoAt: this.nextAutoAt }; }
  flush() { this.store.flush(); }
  commit(r, quiet) {
    this.s = r.state; this.store.saveNow(this.s);   // bingo saves immediately: every call matters
    this.syncAuto();
    this.emit('bingo', this.snapshot());
    if (r.message && !quiet) this.emit('bingoMessage', { message: r.message, ok: r.ok });
    return { ok: r.ok, message: r.message };
  }
  syncAuto() {
    const want = this.s.autoCalling && this.s.current && this.s.current.status === 'RUNNING';
    if (!want) { if (this.timer) clearTimeout(this.timer); this.timer = null; this.nextAutoAt = null; if (this.s.autoCalling && !(this.s.current && this.s.current.status === 'RUNNING')) this.s.autoCalling = false; return; }
    if (this.timer) return;
    const ms = Math.max(5, Math.min(60, this.s.config.autoCallIntervalSec || 15)) * 1000;
    this.nextAutoAt = Date.now() + ms;
    this.timer = setTimeout(() => {
      this.timer = null;
      const n = R.randomUncalled(this.s);
      if (n == null) { this.commit({ state: { ...this.s, autoCalling: false }, message: 'All 75 numbers have been called', ok: true }); return; }
      this.commit(R.call(this.s, n), true);
    }, ms);
  }

  dispatch(action, a = {}) {
    const now = Date.now(); const s = this.s;
    switch (action) {
      case 'newGame': return this.commit(R.newGame(s, a.patternId, now));
      case 'selectPattern': return this.commit(R.selectPattern(s, a.patternId, now));
      case 'start': return this.commit(R.start(s, now));
      case 'pause': return this.commit(R.pause(s, a.checkingCard));
      case 'resume': return this.commit(R.resume(s));
      case 'call': return this.commit(R.call(s, a.n), a.n != null && R.call(s, a.n).ok);
      case 'random': { const n = R.randomUncalled(s); if (n == null) return this.commit({ state: s, ok: false, message: 'All 75 numbers have been called' }); return this.commit(R.call(s, n), true); }
      case 'undo': return this.commit(R.undoLast(s));
      case 'declare': return this.commit(R.declareWinners(s, a.names, now, { cells: a.cells }));
      case 'evaluate': return { ok: true, result: R.evaluateCard(s, a.cells || []) };
      case 'assignPrize': return this.commit(R.assignPrize(s, a.player, a.cells, now));
      case 'removePrize': return this.commit(R.removePrize(s, a.id));
      case 'setFormat': return this.commit(R.setFormat(s, a.format));
      case 'hideAnnouncement': return this.commit(R.hideAnnouncement(s), true);
      case 'end': return this.commit(R.end(s, now));
      case 'resetGame': return this.commit(R.resetGame(s, now));
      case 'resetEvent': if (this.timer) { clearTimeout(this.timer); this.timer = null; } return this.commit(R.resetEvent(s));
      case 'updatePattern': return this.commit(R.updatePattern(s, a.pattern));
      case 'restoreDefaults': return this.commit(R.restoreDefaultPatterns(s));
      case 'setConfig': return this.commit({ state: { ...s, config: { ...s.config, ...a.config } }, ok: true, message: a.quiet ? null : (a.message || 'Saved') });
      case 'setRules': {
        // Merge the edited section(s) into the saved rules, normalised (blank items dropped). An empty list stays empty.
        const rules = R.rulesOf({ rules: { ...R.rulesOf(s.config), ...a.rules } });
        return this.commit({ state: { ...s, config: { ...s.config, rules } }, ok: true, message: a.message || 'Rules saved' });
      }
      case 'resetRules': { const { rules, ...config } = s.config; return this.commit({ state: { ...s, config }, ok: true, message: 'Rules restored to the defaults' }); }
      case 'stageView': return this.commit({ state: { ...s, stageView: a.view }, ok: true }, true);
      case 'autoCalling': {
        if (a.on && !(s.current && s.current.status === 'RUNNING')) return this.commit({ state: s, ok: false, message: 'Start or resume the game first' });
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        return this.commit({ state: { ...s, autoCalling: !!a.on }, ok: true, message: a.on ? `Automatic calling ON (every ${s.config.autoCallIntervalSec} s)` : 'Automatic calling OFF' });
      }
      case 'check': return { ok: true, result: R.checkNumbers(s, a.numbers || []) };
      default: return { ok: false, message: 'Unknown action ' + action };
    }
  }
}
module.exports = { Bingo };
