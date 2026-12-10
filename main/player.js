'use strict';
/**
 * Playback engine (main process). The <audio>/<video> element lives in the stage window; this module decides
 * WHAT plays and applies the played-status rules (same as the Android app):
 *   natural end → PLAYED (COMPLETED) · NEXT → PLAYED (SKIPPED) · choosing another item → PLAYED (REPLACED)
 *   only if the current item actually played in this session. Pause/Resume/Stop/Previous/app start never mark anything.
 */
const path = require('path');
const { JsonStore } = require('./store');
const NextSong = require('../shared/nextSong');

class Player {
  constructor(dataDir, library, emit, sendToStage) {
    this.lib = library; this.emit = emit; this.stage = sendToStage;
    this.store = new JsonStore(path.join(dataDir, 'player.json'), () => ({
      queue: [], nextQid: 1, currentId: null, positionMs: 0, anchorId: null, back: [],
      settings: { mode: 'LIBRARY', sourceCategoryId: null, skipPlayed: true, skipPlayedInQueue: false, markOnSwitch: true,
        autoNext: true, fadeSec: 1, volume: 0.85, confirmReplay: true, confirmStop: false, stageShows: 'AUTO' },
    }));
    this.d = this.store.load();
    this.d.settings = { ...this.store.defaults().settings, ...this.d.settings };
    this.unplayable = new Set();
    // Restored PAUSED at the saved position; it has not "played in this session".
    this.cur = null;
    if (this.d.currentId && this.lib.get(this.d.currentId)) this.cur = this.newCurrent(this.d.currentId, null, 'RESTORE', this.d.positionMs || 0);
    this.status = { playing: false, positionMs: this.cur ? this.cur.startPos : 0, durationMs: 0 };
    this.lastTick = 0; this.toast = null;
    setInterval(() => this.persistPosition(), 5000).unref();
  }

  newCurrent(songId, qid, origin, startPos) { return { songId, qid, origin, startPos: startPos || 0, startedAt: Date.now(), playedMs: 0, hasPlayed: false }; }
  save() { this.store.save(this.d); }
  flush() { this.persistPosition(); this.store.flush(); }
  persistPosition() { this.d.currentId = this.cur ? this.cur.songId : null; this.d.positionMs = this.status.positionMs || 0; this.save(); }

  sourceOrder() {
    const cat = this.d.settings.sourceCategoryId;
    return this.lib.d.songs.filter((s) => cat == null || s.categoryId === cat).sort((a, b) => a.order - b.order).map((s) => s.id);
  }
  resolverArgs() {
    return { queue: this.d.queue, mode: this.d.settings.mode, sourceOrder: this.sourceOrder(), currentId: this.cur ? this.cur.songId : null,
      anchorId: this.d.anchorId, playedIds: new Set(this.lib.d.songs.filter((s) => s.played).map((s) => s.id)), unplayableIds: this.unplayable,
      skipPlayed: this.d.settings.skipPlayed, skipPlayedInQueue: this.d.settings.skipPlayedInQueue };
  }

  snapshot() {
    const up = NextSong.preview(this.resolverArgs(), 8).map((x) => ({ ...x, song: this.lib.getView(x.songId) })).filter((x) => x.song);
    return {
      current: this.cur ? { ...this.cur, song: this.lib.getView(this.cur.songId) } : null,
      status: this.status, queue: this.d.queue.map((q) => ({ ...q, song: this.lib.getView(q.songId) })).filter((q) => q.song),
      upNext: up, settings: this.d.settings, toast: this.toast, canBack: this.d.back.length > 0,
    };
  }
  changed() { this.save(); this.emit('player', this.snapshot()); }
  say(message, batch) { this.toast = { id: Date.now() + Math.random(), message, batch: batch || null }; this.emit('toast', this.toast); }

  // ------------------------------------------------------------------ stage element reports
  onStatus({ playing, positionMs, durationMs }) {
    const now = Date.now();
    if (this.cur && this.status.playing && this.lastTick) this.cur.playedMs += Math.min(now - this.lastTick, 2000);
    if (this.cur && playing) this.cur.hasPlayed = true;
    this.lastTick = now;
    this.status = { playing: !!playing, positionMs: positionMs || 0, durationMs: durationMs || 0 };
    this.emit('status', this.status);
  }

  onEnded() {
    if (!this.cur) return;
    const c = this.cur;
    const s = this.lib.get(c.songId);
    const batch = this.lib.recordCompletion(c.songId, c.startedAt, c.playedMs);
    if (s) this.say(`“${s.title}” finished — marked PLAYED`, batch);
    this.d.back.push(c.songId); this.d.back = this.d.back.slice(-50);
    if (this.d.settings.autoNext) {
      const n = NextSong.resolve(this.resolverArgs());
      if (n) return this.start(n.songId, n.qid, n.origin, { fadeIn: false });
    }
    this.cur = null; this.status = { playing: false, positionMs: 0, durationMs: 0 };
    this.stage('media', { cmd: 'unload' });
    this.changed();
  }

  onError(message) {
    if (!this.cur) return;
    const s = this.lib.get(this.cur.songId);
    this.unplayable.add(this.cur.songId);
    this.say(`Can't play “${s ? s.title : 'item'}”: ${message}. Playing the next item.`);
    const had = this.cur; this.cur = null;
    const n = NextSong.resolve({ ...this.resolverArgs(), currentId: had.songId });
    if (n) this.start(n.songId, n.qid, n.origin, { fadeIn: false });
    else { this.stage('media', { cmd: 'unload' }); this.changed(); }
  }

  /** Stage window (re)loaded: put the current item back, paused at its position. */
  stageReady() {
    if (!this.cur) return;
    const s = this.lib.get(this.cur.songId); if (!s) { this.cur = null; return; }
    this.stage('media', { cmd: 'load', url: this.lib.view(s).url, isVideo: !!s.isVideo, startMs: this.status.positionMs || 0, autoplay: false,
      fadeMs: 0, volume: this.d.settings.volume, songId: s.id });
    this.changed();
  }

  // ------------------------------------------------------------------ internal
  /** Mark the outgoing item when the DJ moves away from it (NEXT / manual selection). */
  leaveCurrent(reason) {
    const c = this.cur; if (!c) return;
    if (c.hasPlayed) {
      const s = this.lib.get(c.songId);
      const batch = this.lib.recordSwitch(c.songId, c.startedAt, c.playedMs, reason, this.d.settings.markOnSwitch);
      if (s && batch) this.say(`“${s.title}” marked PLAYED (${reason === 'SKIPPED' ? 'skipped with NEXT' : 'replaced'}) · ${Math.round(c.playedMs / 1000)} s`, batch);
    }
    this.d.back.push(c.songId); this.d.back = this.d.back.slice(-50);
  }

  start(songId, qid, origin, opts = {}) {
    const s = this.lib.get(songId); if (!s) return;
    if (qid != null) this.d.queue = this.d.queue.filter((q) => q.qid !== qid);
    else { const i = this.d.queue.findIndex((q) => q.songId === songId); if (i >= 0 && opts.fromQueueSelection) this.d.queue.splice(i, 1); }
    if (origin === 'LIBRARY' || origin === 'MANUAL') this.d.anchorId = songId;
    this.cur = this.newCurrent(songId, qid, origin, opts.startMs || 0);
    this.lastTick = 0;
    this.status = { playing: false, positionMs: opts.startMs || 0, durationMs: s.durationMs };
    const v = this.lib.view(s);
    this.stage('media', { cmd: 'load', url: v.url, isVideo: !!s.isVideo, startMs: opts.startMs || 0, autoplay: opts.autoplay !== false,
      fadeMs: opts.fadeIn === false ? 0 : this.d.settings.fadeSec * 1000, volume: this.d.settings.volume, songId });
    this.changed();
  }

  // ------------------------------------------------------------------ DJ commands
  playSong(songId, { fromQueue } = {}) {
    if (this.cur && this.cur.songId === songId && !fromQueue) { this.restart(); return; }
    this.unplayable.delete(songId);
    this.leaveCurrent('REPLACED');
    this.start(songId, fromQueue != null ? fromQueue : null, fromQueue != null ? 'QUEUE' : 'MANUAL');
  }
  togglePlay() { if (this.status.playing) this.pause(); else this.play(); }
  play() {
    if (!this.cur) { const n = NextSong.resolve(this.resolverArgs()); if (n) this.start(n.songId, n.qid, n.origin); else this.say('Nothing to play — add items to the DJ queue or import media'); return; }
    this.stage('media', { cmd: 'play', fadeMs: this.d.settings.fadeSec * 1000 });
  }
  pause() { this.stage('media', { cmd: 'pause', fadeMs: this.d.settings.fadeSec * 1000 }); }
  stop() {
    this.stage('media', { cmd: 'stop', fadeMs: this.d.settings.fadeSec * 1000 });
    if (this.cur) { this.cur.hasPlayed = false; this.cur.playedMs = 0; this.cur.startPos = 0; this.cur.startedAt = Date.now(); }
    this.status = { ...this.status, playing: false, positionMs: 0 }; this.changed();
  }
  next() {
    const n = NextSong.resolve(this.resolverArgs());
    this.leaveCurrent('SKIPPED');
    if (!n) {
      this.stage('media', { cmd: 'unload' }); this.cur = null; this.status = { playing: false, positionMs: 0, durationMs: 0 };
      this.say(this.toast && Date.now() - this.toast.id < 300 ? this.toast.message + ' — nothing left to play' : 'Nothing left to play — add items to the DJ queue', this.toast && this.toast.batch);
      this.changed(); return;
    }
    this.start(n.songId, n.qid, n.origin);
  }
  previous() {
    if (this.cur && this.status.positionMs > 3000) { this.seek(0); return; }
    const prevId = this.d.back.pop();
    if (prevId == null || !this.lib.get(prevId)) { this.seek(0); return; }
    if (this.cur) this.d.queue.unshift({ qid: this.d.nextQid++, songId: this.cur.songId });   // goes back to the front of the queue, not marked
    this.start(prevId, null, 'MANUAL');
  }
  restart() { this.seek(0); if (!this.status.playing) this.play(); }
  seek(ms) { this.stage('media', { cmd: 'seek', ms }); this.status = { ...this.status, positionMs: ms }; this.emit('status', this.status); }
  setVolume(v) { this.d.settings.volume = Math.max(0, Math.min(1, v)); this.stage('media', { cmd: 'volume', volume: this.d.settings.volume }); this.save(); this.emit('player', this.snapshot()); }
  emergency(kind) {
    if (kind === 'PAUSE') this.stage('media', { cmd: 'pause', fadeMs: 0 });
    if (kind === 'STOP') { this.stage('media', { cmd: 'stop', fadeMs: 0 }); if (this.cur) { this.cur.hasPlayed = false; this.cur.playedMs = 0; } this.status = { ...this.status, playing: false, positionMs: 0 }; this.changed(); }
    if (kind === 'RESUME') this.stage('media', { cmd: 'play', fadeMs: 0 });
  }
  markCurrentPlayed() {
    if (!this.cur) return;
    const s = this.lib.get(this.cur.songId); if (!s) return;
    if (s.played) { const b = this.lib.setPlayed([s.id], false); this.say(`“${s.title}” marked UNPLAYED`, b); }
    else { const b = this.lib.setPlayed([s.id], true, 'MANUAL'); this.say(`“${s.title}” marked PLAYED`, b); }
    this.changed();
  }

  // queue
  enqueue(ids, { front } = {}) {
    const items = ids.filter((id) => this.lib.get(id)).map((songId) => ({ qid: this.d.nextQid++, songId }));
    if (front) this.d.queue.unshift(...items); else this.d.queue.push(...items);
    if (items.length) this.say(items.length === 1 ? `Added “${this.lib.get(items[0].songId).title}” to the DJ queue${front ? ' (plays next)' : ''}` : `Added ${items.length} items to the DJ queue`);
    this.changed();
  }
  dequeue(qid) { this.d.queue = this.d.queue.filter((q) => q.qid !== qid); this.changed(); }
  moveQueue(qids) { const m = new Map(this.d.queue.map((q) => [q.qid, q])); this.d.queue = qids.map((id) => m.get(id)).filter(Boolean); this.changed(); }
  clearQueue() { this.d.queue = []; this.changed(); }
  setSettings(p) {
    this.d.settings = { ...this.d.settings, ...p };
    if ('volume' in p) this.stage('media', { cmd: 'volume', volume: this.d.settings.volume });
    this.changed();
  }
  songsRemoved(ids) {
    const gone = new Set(ids);
    this.d.queue = this.d.queue.filter((q) => !gone.has(q.songId));
    this.d.back = this.d.back.filter((id) => !gone.has(id));
    if (this.cur && gone.has(this.cur.songId)) { this.stage('media', { cmd: 'unload' }); this.cur = null; this.status = { playing: false, positionMs: 0, durationMs: 0 }; }
    this.changed();
  }
}
module.exports = { Player };
