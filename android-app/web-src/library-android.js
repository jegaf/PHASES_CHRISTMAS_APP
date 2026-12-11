'use strict';
/**
 * Music/video library on Android. Everything (categories, played status, undo, history) is the original
 * main/library.js; only the parts that touch files are replaced. Files chosen in the Android file picker
 * are copied into the app by Java, which also computes the SHA-256 (duplicate check) and reads the
 * title/artist/duration/cover art with Android's own media reader.
 */
const path = require('path');
const fs = require('fs');
const { Library, SUPPORTED, VIDEO } = require('../../main/library');
const Titles = require('../../shared/titles');

const extOf = (name) => (String(name).split('.').pop() || '').toLowerCase();
const UNSUPPORTED_RE = /\.(wma|avi|mov|flv|webm|aiff?|ape|mid|3gp)$/i;

class AndroidLibrary extends Library {
  constructor(dataDir, emit, native) { super(dataDir, emit); this.native = native; }

  /** items: [{ uri, name }] from the file or folder picker. */
  static collectItems(items) {
    const files = []; let unsupported = 0;
    for (const it of items || []) {
      if (!it || !it.uri) continue;
      if (SUPPORTED.has(extOf(it.name))) files.push(it); else if (UNSUPPORTED_RE.test(it.name || '')) unsupported++;
    }
    return { files, unsupported };
  }

  async importPaths(items, categoryId) {
    if (this.importing && !this.importing.finished) return { error: 'An import is already running' };
    const { files, unsupported } = AndroidLibrary.collectItems(items);
    const p = this.importing = { total: files.length, done: 0, imported: 0, duplicates: 0, unsupported, failures: [], current: null, finished: false, newIds: [] };
    this.emit('library', this.snapshot());
    for (const file of files) {
      if (this.importing !== p || p.cancelled) break;
      p.current = file.name; this.emit('import', p);
      try {
        const r = await this.importOne(file, categoryId);
        if (r === 'dup') p.duplicates++; else { p.imported++; p.newIds.push(r); }
      } catch (e) { p.failures.push(`${file.name}: ${e && e.message ? e.message : e}`); }
      p.done++;
      this.changed();
    }
    p.finished = true; p.current = null;
    this.changed(); this.emit('import', p);
    return p;
  }

  async importOne(item, categoryId) {
    const ext = extOf(item.name);
    if (!SUPPORTED.has(ext)) throw new Error('Unsupported format');
    // Java copies the file into media/ under a temporary name, hashing it on the way, and reads its tags.
    const r = await this.native.importMedia({ uri: item.uri, dir: this.mediaDir, artDir: this.thumbDir });
    const drop = () => { this.native.deleteFile({ path: r.tmp }).catch(() => {}); if (r.artFile) this.native.deleteFile({ path: r.artFile }).catch(() => {}); };
    if (!r.size) { drop(); throw new Error('File is empty'); }
    const hash = r.hash;
    const existing = this.d.songs.find((s) => s.hash === hash);
    if (existing) {
      const target = path.join(this.mediaDir, existing.fileName);
      if (r.artFile) this.native.deleteFile({ path: r.artFile }).catch(() => {});
      if (!fs.existsSync(target)) { await this.native.moveFile({ from: r.tmp, to: target }); fs.__add(target); return existing.id; }   // relink a missing file
      this.native.deleteFile({ path: r.tmp }).catch(() => {});
      return 'dup';
    }
    if (!r.readable) { drop(); throw new Error('Corrupted or unreadable media file'); }
    const durationMs = Math.round(r.durationMs || 0);
    // MP4/MKV: video unless Android reports an audio-only file (the thumbnail step corrects the rest, as on Windows).
    const isVideo = VIDEO.includes(ext) && (r.hasVideo || !r.hasAudio);
    if (!durationMs && !isVideo) { drop(); throw new Error('Corrupted or unreadable media file (no duration)'); }
    const fileName = `${hash.slice(0, 24)}.${ext}`;
    const target = path.join(this.mediaDir, fileName);
    await this.native.moveFile({ from: r.tmp, to: target }); fs.__add(target);
    const best = Titles.identify({ title: r.title, artist: r.artist || r.albumArtist }, item.name);
    let thumb = null;
    if (r.artFile) {
      thumb = `art_${hash.slice(0, 24)}.${r.artExt === 'png' ? 'png' : 'jpg'}`;
      const t = path.join(this.thumbDir, thumb);
      await this.native.moveFile({ from: r.artFile, to: t }); fs.__add(t);
    }
    let cat = categoryId ?? null;
    if (cat == null && Titles.isChristmasLike(best.title, item.name)) cat = (this.d.categories.find((c) => c.name === 'Christmas Songs') || {}).id ?? null;
    const id = this.d.nextId++;
    this.d.songs.push({ id, title: best.title, artist: best.artist, album: r.album || null, categoryId: cat,
      fileName, originalFileName: item.name, hash, thumb, thumbV: 0, durationMs, isVideo, played: false, playedSource: null,
      lastPlayedAt: null, dateAdded: Date.now(), notes: null, order: this.d.songs.length, titleSource: best.source });
    return id;
  }

  saveThumbData(id, dataUrl) {
    const s = this.get(id); if (!s) return;
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || ''); if (!m) return;
    const name = `thumb_${id}.${m[1] === 'png' ? 'png' : 'jpg'}`;
    const p = path.join(this.thumbDir, name);
    return this.native.writeBase64({ path: p, data: m[2] }).then(() => { fs.__add(p); s.thumb = name; s.thumbV = (s.thumbV || 0) + 1; this.changed(); });
  }

  /** item: { uri, name } from the image picker. */
  setThumbFromFile(id, item) {
    const s = this.get(id); if (!s || !item) return;
    const ext = extOf(item.name) || 'jpg';
    const name = `custom_${id}.${ext}`;
    const p = path.join(this.thumbDir, name);
    return this.native.copyUri({ uri: item.uri, to: p }).then(() => { fs.__add(p); s.thumb = name; s.thumbV = (s.thumbV || 0) + 1; this.changed(); });
  }
}

module.exports = { AndroidLibrary };
