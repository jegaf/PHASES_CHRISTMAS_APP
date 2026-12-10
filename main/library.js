'use strict';
/** Music/video library, categories, played status (+ undo), history. All data stays on this PC. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { JsonStore } = require('./store');
const Titles = require('../shared/titles');

const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'];
const VIDEO = ['mp4', 'mkv'];
const SUPPORTED = new Set([...AUDIO, ...VIDEO]);
const DEFAULT_CATEGORIES = ['Opening / Background Music', 'Christmas Songs', 'Party Anthems', 'Dance Music', 'OPM', 'Videoke / Karaoke',
  'Games / Activities', 'Raffle / Announcement', 'Special Performances', 'Closing Songs'];

class Library {
  constructor(dataDir, emit) {
    this.dir = dataDir;
    this.mediaDir = path.join(dataDir, 'media');
    this.thumbDir = path.join(dataDir, 'thumbs');
    fs.mkdirSync(this.mediaDir, { recursive: true }); fs.mkdirSync(this.thumbDir, { recursive: true });
    this.emit = emit;
    this.store = new JsonStore(path.join(dataDir, 'library.json'), () => ({
      nextId: 1, nextCatId: DEFAULT_CATEGORIES.length + 1, nextHistId: 1, nextBatch: 1,
      songs: [], categories: DEFAULT_CATEGORIES.map((name, i) => ({ id: i + 1, name, order: i })), history: [], playedLog: [],
    }));
    this.d = this.store.load();
    this.importing = null;
  }

  changed() { this.store.save(this.d); this.emit('library', this.snapshot()); }
  flush() { this.store.flush(); }

  fileUrl(name, dir) { return name ? pathToFileURL(path.join(dir || this.mediaDir, name)).href : null; }

  /** Songs enriched for the UI (URLs, category name, availability). */
  view(s) {
    const cat = this.d.categories.find((c) => c.id === s.categoryId);
    const file = path.join(this.mediaDir, s.fileName);
    return { ...s, categoryName: cat ? cat.name : null, url: this.fileUrl(s.fileName),
      thumbUrl: s.thumb && fs.existsSync(path.join(this.thumbDir, s.thumb)) ? this.fileUrl(s.thumb, this.thumbDir) + `?v=${s.thumbV || 0}` : null,
      available: fs.existsSync(file) };
  }

  snapshot() {
    const songs = this.d.songs.map((s) => this.view(s));
    const played = songs.filter((s) => s.played).length;
    return {
      songs, categories: [...this.d.categories].sort((a, b) => a.order - b.order),
      history: [...this.d.history].reverse(),
      stats: { total: songs.length, played, remaining: songs.length - played,
        byCategory: [...this.d.categories, { id: null, name: 'Uncategorized' }].map((c) => {
          const s = songs.filter((x) => x.categoryId === c.id); return { id: c.id, name: c.name, total: s.length, played: s.filter((x) => x.played).length };
        }).filter((c) => c.total > 0) },
      canUndo: this.d.playedLog.length > 0,
      importing: this.importing,
    };
  }

  get(id) { return this.d.songs.find((s) => s.id === id) || null; }
  getView(id) { const s = this.get(id); return s ? this.view(s) : null; }

  // ------------------------------------------------------------------ import
  static collect(paths) {
    const out = []; let unsupported = 0;
    const walk = (p, depth) => {
      let st; try { st = fs.statSync(p); } catch { return; }
      if (st.isDirectory()) { if (depth > 8) return; for (const f of fs.readdirSync(p).sort()) walk(path.join(p, f), depth + 1); }
      else if (SUPPORTED.has(path.extname(p).slice(1).toLowerCase())) out.push(p);
      else if (/\.(wma|avi|mov|flv|webm|aiff?|ape|mid|3gp)$/i.test(p)) unsupported++;
    };
    paths.forEach((p) => walk(p, 0));
    return { files: out, unsupported };
  }

  async hashFile(file) {
    return new Promise((res, rej) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', () => res(h.digest('hex'))).on('error', rej);
    });
  }

  async importPaths(paths, categoryId) {
    if (this.importing && !this.importing.finished) return { error: 'An import is already running' };
    const { files, unsupported } = Library.collect(paths);
    const p = this.importing = { total: files.length, done: 0, imported: 0, duplicates: 0, unsupported, failures: [], current: null, finished: false, newIds: [] };
    this.emit('library', this.snapshot());
    const mm = await import('music-metadata');
    for (const file of files) {
      if (this.importing !== p || p.cancelled) break;
      p.current = path.basename(file); this.emit('import', p);
      try {
        const r = await this.importOne(file, categoryId, mm);
        if (r === 'dup') p.duplicates++; else { p.imported++; p.newIds.push(r); }
      } catch (e) { p.failures.push(`${path.basename(file)}: ${e.message}`); }
      p.done++;
      this.changed();
    }
    p.finished = true; p.current = null;
    this.changed(); this.emit('import', p);
    return p;
  }

  async importOne(file, categoryId, mm) {
    const ext = path.extname(file).slice(1).toLowerCase();
    if (!SUPPORTED.has(ext)) throw new Error('Unsupported format');
    const size = fs.statSync(file).size;
    if (size === 0) throw new Error('File is empty');
    try { const sf = fs.statfsSync(this.mediaDir); if (sf.bavail * sf.bsize < size + 50 * 1024 * 1024) throw new Error('Not enough free disk space'); } catch (e) { if (/disk space/.test(e.message)) throw e; }
    const hash = await this.hashFile(file);
    const existing = this.d.songs.find((s) => s.hash === hash);
    if (existing) {
      const target = path.join(this.mediaDir, existing.fileName);
      if (!fs.existsSync(target)) { fs.copyFileSync(file, target); return existing.id; }   // relink a missing file
      return 'dup';
    }
    let meta;
    try { meta = await mm.parseFile(file, { duration: true }); } catch (e) { throw new Error('Corrupted or unreadable media file'); }
    const durationMs = Math.round((meta.format.duration || 0) * 1000);
    const tracks = meta.format.trackInfo || [];
    const hasVideoTrack = tracks.some((t) => t.video || t.type === 1 || /avc|h\.?26[45]|hevc|hvc1|hev1|vp0?[89]|av01|mp4v|mpeg-?[12] video|theora/i.test(t.codecName || ''));
    // MP4/MKV with no recognisable track list are treated as video; the thumbnail step corrects audio-only files.
    const isVideo = VIDEO.includes(ext) && (hasVideoTrack || !tracks.length || !tracks.every((t) => t.audio && t.audio.channels > 0));
    if (!durationMs && !isVideo) throw new Error('Corrupted or unreadable media file (no duration)');
    const fileName = `${hash.slice(0, 24)}.${ext}`;
    fs.copyFileSync(file, path.join(this.mediaDir, fileName));
    const best = Titles.identify({ title: meta.common.title, artist: meta.common.artist || meta.common.albumartist }, path.basename(file));
    let thumb = null;
    const pic = meta.common.picture && meta.common.picture[0];
    if (pic && pic.data && pic.data.length) {
      thumb = `art_${hash.slice(0, 24)}.${/png/.test(pic.format) ? 'png' : 'jpg'}`;
      fs.writeFileSync(path.join(this.thumbDir, thumb), Buffer.from(pic.data));
    }
    let cat = categoryId ?? null;
    if (cat == null && Titles.isChristmasLike(best.title, path.basename(file))) cat = (this.d.categories.find((c) => c.name === 'Christmas Songs') || {}).id ?? null;
    const id = this.d.nextId++;
    this.d.songs.push({ id, title: best.title, artist: best.artist, album: meta.common.album || null, categoryId: cat,
      fileName, originalFileName: path.basename(file), hash, thumb, thumbV: 0, durationMs, isVideo, played: false, playedSource: null,
      lastPlayedAt: null, dateAdded: Date.now(), notes: null, order: this.d.songs.length, titleSource: best.source });
    return id;
  }

  cancelImport() { if (this.importing) { this.importing.cancelled = true; } }

  saveThumbData(id, dataUrl) {
    const s = this.get(id); if (!s) return;
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || ''); if (!m) return;
    const name = `thumb_${id}.${m[1] === 'png' ? 'png' : 'jpg'}`;
    fs.writeFileSync(path.join(this.thumbDir, name), Buffer.from(m[2], 'base64'));
    s.thumb = name; s.thumbV = (s.thumbV || 0) + 1; this.changed();
  }

  markAudioOnly(id) { const s = this.get(id); if (s && s.isVideo) { s.isVideo = false; this.changed(); } }

  setThumbFromFile(id, imagePath) {
    const s = this.get(id); if (!s) return;
    const ext = path.extname(imagePath).slice(1).toLowerCase() || 'jpg';
    const name = `custom_${id}.${ext}`;
    fs.copyFileSync(imagePath, path.join(this.thumbDir, name));
    s.thumb = name; s.thumbV = (s.thumbV || 0) + 1; this.changed();
  }

  // ------------------------------------------------------------------ edit
  update(id, fields) {
    const s = this.get(id); if (!s) return;
    const allowed = ['title', 'artist', 'album', 'categoryId', 'notes'];
    if ('title' in fields || 'artist' in fields) s.titleEdited = true;
    for (const k of allowed) if (k in fields) s[k] = typeof fields[k] === 'string' ? (fields[k].trim() || (k === 'title' ? s.title : null)) : fields[k];
    this.changed();
  }
  setCategory(ids, categoryId) { ids.forEach((id) => { const s = this.get(id); if (s) s.categoryId = categoryId; }); this.changed(); }
  reorder(ids) { ids.forEach((id, i) => { const s = this.get(id); if (s) s.order = i; }); this.changed(); }
  remove(ids) {
    for (const id of ids) {
      const s = this.get(id); if (!s) continue;
      try { fs.unlinkSync(path.join(this.mediaDir, s.fileName)); } catch {}
      if (s.thumb) try { fs.unlinkSync(path.join(this.thumbDir, s.thumb)); } catch {}
      this.d.songs = this.d.songs.filter((x) => x.id !== id);
      this.d.playedLog = this.d.playedLog.filter((l) => l.songId !== id);
      this.d.history.forEach((h) => { if (h.songId === id) h.songId = null; });
    }
    this.changed();
  }

  addCategory(name) { const n = String(name || '').trim(); if (!n) return; this.d.categories.push({ id: this.d.nextCatId++, name: n, order: this.d.categories.length }); this.changed(); }
  renameCategory(id, name) { const c = this.d.categories.find((x) => x.id === id); if (c && String(name).trim()) { c.name = String(name).trim(); this.changed(); } }
  deleteCategory(id) { this.d.categories = this.d.categories.filter((c) => c.id !== id); this.d.songs.forEach((s) => { if (s.categoryId === id) s.categoryId = null; }); this.changed(); }

  // ------------------------------------------------------------------ played status, history, undo
  log(entries) { const batch = this.d.nextBatch++; entries.forEach((e) => this.d.playedLog.push({ ...e, batch })); this.trimLog(); return batch; }
  trimLog() { const batches = [...new Set(this.d.playedLog.map((l) => l.batch))]; if (batches.length > 200) { const keep = new Set(batches.slice(-200)); this.d.playedLog = this.d.playedLog.filter((l) => keep.has(l.batch)); } }
  addHistory(s, startedAt, playedMs, status) {
    const cat = this.d.categories.find((c) => c.id === s.categoryId);
    const h = { id: this.d.nextHistId++, songId: s.id, title: s.title, artist: s.artist, categoryName: cat ? cat.name : null, thumb: s.thumb,
      startedAt, completedAt: Date.now(), status, playedMs: Math.max(0, Math.round(playedMs || 0)) };
    this.d.history.push(h); return h;
  }

  /** Manual mark/unmark (also bulk resets). Returns the undo batch. */
  setPlayed(ids, played, source = 'MANUAL') {
    const changed = ids.map((id) => this.get(id)).filter((s) => s && s.played !== played);
    if (!changed.length) return null;
    const batch = this.log(changed.map((s) => ({ songId: s.id, prevPlayed: s.played, prevSource: s.playedSource, prevLastPlayedAt: s.lastPlayedAt, source })));
    const now = Date.now();
    changed.forEach((s) => { s.played = played; s.playedSource = played ? (['MANUAL', 'COMPLETED', 'SKIPPED', 'REPLACED'].includes(source) ? source : 'MANUAL') : null; if (played) s.lastPlayedAt = now; });
    this.changed(); return batch;
  }

  /** Played to the end. History row is kept even if the mark is undone. */
  recordCompletion(id, startedAt, playedMs) {
    const s = this.get(id); if (!s) return null;
    const replay = this.d.history.some((h) => h.songId === id && (h.status === 'COMPLETED' || h.status === 'REPLAY'));
    this.addHistory(s, startedAt, playedMs || s.durationMs, replay ? 'REPLAY' : 'COMPLETED');
    const batch = this.log([{ songId: id, prevPlayed: s.played, prevSource: s.playedSource, prevLastPlayedAt: s.lastPlayedAt, source: 'COMPLETED' }]);
    s.played = true; s.playedSource = 'COMPLETED'; s.lastPlayedAt = Date.now();
    this.changed(); return batch;
  }

  /** DJ moved away (NEXT → SKIPPED, other item → REPLACED). UNDO also removes this history row. */
  recordSwitch(id, startedAt, playedMs, reason, mark) {
    const s = this.get(id); if (!s) return null;
    const h = this.addHistory(s, startedAt, playedMs, reason === 'REPLACED' ? 'REPLACED' : 'SKIPPED');
    if (!mark) { this.changed(); return null; }
    const batch = this.log([{ songId: id, prevPlayed: s.played, prevSource: s.playedSource, prevLastPlayedAt: s.lastPlayedAt, source: reason, historyId: h.id }]);
    if (!s.played) { s.played = true; s.playedSource = reason; s.lastPlayedAt = Date.now(); }
    this.changed(); return batch;
  }

  undoBatch(batch) {
    const rows = this.d.playedLog.filter((l) => l.batch === batch);
    rows.forEach((l) => {
      const s = this.get(l.songId); if (s) { s.played = l.prevPlayed; s.playedSource = l.prevSource; s.lastPlayedAt = l.prevLastPlayedAt; }
      if (l.historyId) this.d.history = this.d.history.filter((h) => h.id !== l.historyId);
    });
    this.d.playedLog = this.d.playedLog.filter((l) => l.batch !== batch);
    this.changed(); return rows.length;
  }
  undoLast() { const last = this.d.playedLog[this.d.playedLog.length - 1]; return last ? this.undoBatch(last.batch) : 0; }
  resetAll() { return this.setPlayed(this.d.songs.filter((s) => s.played).map((s) => s.id), false, 'RESET_ALL'); }
  resetCategory(catId) { return this.setPlayed(this.d.songs.filter((s) => s.played && s.categoryId === catId).map((s) => s.id), false, 'RESET_CATEGORY'); }
  clearHistory() { this.d.history = []; this.d.playedLog.forEach((l) => { delete l.historyId; }); this.changed(); }
}

module.exports = { Library, SUPPORTED, AUDIO, VIDEO };
