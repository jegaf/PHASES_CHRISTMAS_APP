/* Clean song titles/artists from messy (YouTube-download) file names and embedded tags.
 * Port of the Android FilenameParser + KnownMusic + MetadataResolver (tags vs filename; OCR is Android-only). */
(function (root) {
  'use strict';
  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./knownMusicData.js') : root.KnownMusicData;

  const normalize = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ').trim().normalize('NFD').replace(/\p{Mn}+/gu, '');
  const artistIndex = DATA.artists.map((a) => [normalize(a), a]).sort((x, y) => y[0].length - x[0].length);
  const songIndex = DATA.songs.map(([t, a]) => [normalize(t), [t, a]]).sort((x, y) => y[0].length - x[0].length);

  function canonicalArtist(name) {
    const n = normalize(name); if (!n) return null;
    const hit = artistIndex.find(([k]) => k === n || k === `the ${n}` || `the ${k}` === n);
    return hit ? hit[1] : null;
  }
  function artistPrefix(text) {
    const words = text.trim().split(/\s+/);
    for (let take = Math.min(6, words.length - 1); take >= 1; take--) {
      const a = canonicalArtist(words.slice(0, take).join(' '));
      if (a) return [a, words.slice(take).join(' ')];
    }
    return null;
  }
  function knownSong(title) { const n = normalize(title); if (!n) return null; const h = songIndex.find(([k]) => k === n); return h ? h[1] : null; }
  function containedSong(text) { const n = ` ${normalize(text)} `; const h = songIndex.find(([k]) => k.length >= 5 && n.includes(` ${k} `)); return h ? h[1] : null; }

  const JUNK = ['official music video', 'official lyric video', 'official lyrics video', 'official video', 'official audio',
    'official visualizer', 'official visualiser', 'official mv', 'official hd video', 'official', 'music video', 'lyric video',
    'lyrics video', 'with lyrics', 'lyrics', 'lyric', 'video oficial', 'audio oficial', 'visualizer', 'visualiser', 'full version',
    'audio only', 'hd audio', 'high quality', 'full hd', 'ultra hd', 'uhd', 'hd', 'hq', '4k', '8k', '2160p', '1440p', '1080p', '720p',
    '480p', '360p', '240p', '60fps', '30fps', '60 fps', '30 fps', 'remastered', 'remaster', 'explicit', 'clean version', 'mv', 'm v',
    'audio', 'video', 'karaoke version', 'karaoke', 'videoke', 'minus one', 'instrumental version', 'copy', 'final'];
  const ANYWHERE = JUNK.filter((p) => p.includes(' ') || /^(\d+(p|k|fps)|hd|hq|uhd|4k|8k)$/.test(p)).sort((a, b) => b.length - a.length);
  const TRAILING = new Set(JUNK.filter((p) => !p.includes(' ')));
  const DOWNLOADERS = /\b(yt5s(\.com|\.io)?|y2mate(\.com|\.is)?|yt1s(\.com)?|ytmp3(\.cc)?|ytmp4|savefrom(\.net)?|ssyoutube(\.com)?|snaptube|tubemate|vidmate|keepvid|clipconverter|onlinevideoconverter|youtube|youtu\.be|download(ed)?|dl|converted|convert|mp3|mp4|mkv|m4a)\b/gi;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function looksLikeYoutubeId(s) {
    return s.length === 11 && /^[A-Za-z0-9_-]{11}$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s) &&
      ((/[A-Z]/.test(s) && /[a-z]/.test(s)) || s.includes('_') || s.includes('-'));
  }
  function isJunkInner(inner) {
    const n = inner.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!n) return true;
    if (JUNK.includes(n)) return true;
    return n.split(' ').every((w) => JUNK.some((j) => j.split(' ').includes(w)) || /^(\d{3,4}p|\d+fps|\d{4})$/.test(w));
  }
  const trimSep = (s) => s.replace(/^[\s\-–—|~•:,_.]+|[\s\-–—|~•:,_.]+$/g, '');

  function cleanTitleText(raw) {
    let s = ` ${raw} `;
    s = s.replace(/[([{]([^)\]}]*)[)\]}]/g, (m, inner) => (isJunkInner(inner.trim()) || looksLikeYoutubeId(inner.trim()) || /^[\d ]+$/.test(inner) ? ' ' : m));
    s = s.replace(DOWNLOADERS, ' ');
    for (const p of ANYWHERE) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(p)}(?![\\p{L}\\p{N}])`, 'giu'), ' ');
    for (;;) {
      const t = trimSep(s.trimEnd());
      const last = t.includes(' ') ? t.slice(t.lastIndexOf(' ') + 1) : t;
      if (last && TRAILING.has(last.toLowerCase()) && t.length > last.length) s = t.slice(0, t.length - last.length); else { s = t; break; }
    }
    s = s.replace(/\b(19|20)\d{2}\s+remaster(ed)?\b/gi, ' ').replace(/\b\d{5,}\b/g, ' ');
    s = s.replace(/(?<=\s)[A-Za-z0-9_-]{11}(?=\s*$)/, (m) => (looksLikeYoutubeId(m) ? ' ' : m));
    s = s.replace(/[([{]\s*[)\]}]/g, ' ').replace(/\s+/g, ' ').trim();
    return trimSep(s);
  }

  function meaningful(s) {
    if ((String(s).match(/\p{L}/gu) || []).length < 2) return false;
    const n = String(s).toLowerCase().trim();
    return !['untitled', 'unknown', 'track', 'audio', 'video', 'new recording', 'recording', 'download', 'file', 'media'].includes(n) &&
      !/^(track|audio|video|vid|img|mov|dsc|rec|recording|new recording)\s*\d*$/.test(n);
  }

  function tidy(s) {
    const t = String(s).trim().replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '').replace(/\s+/g, ' ');
    const letters = t.match(/\p{L}/gu) || [];
    if (!letters.length) return t;
    const allUpper = letters.every((c) => c === c.toUpperCase() && c !== c.toLowerCase());
    const allLower = letters.every((c) => c === c.toLowerCase() && c !== c.toUpperCase());
    if (!allUpper && !allLower) return t;
    const small = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'is', 'ni', 'na', 'ng', 'sa']);
    return t.toLowerCase().split(' ').map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ').replace(/(?<=')S\b/g, 's');
  }

  const SEP = /\s+[-–—|~•:]+\s+|\s*[–—|•]\s*/;
  function splitArtistTitle(text, source, base) {
    const t = text.trim(); if (!meaningful(t)) return null;
    const m = t.split(SEP);
    const parts = m.length > 1 ? [m[0], m.slice(1).join(' - ')].map(cleanTitleText).filter(Boolean) : [];
    if (parts.length === 2) {
      let [artist, title] = parts;
      if (!canonicalArtist(artist) && canonicalArtist(title)) [artist, title] = [title, artist];
      const canon = canonicalArtist(artist), known = knownSong(title);
      let conf = base + (canon ? 0.15 : 0) + (known ? 0.1 : 0);
      return { title: tidy(known ? known[0] : title), artist: canon || tidy(artist), confidence: Math.min(conf, 0.97), source };
    }
    const by = /^(.+?)\s+by\s+(.+)$/i.exec(t);
    if (by && canonicalArtist(by[2])) return { title: tidy(by[1]), artist: canonicalArtist(by[2]), confidence: base + 0.1, source };
    const pre = artistPrefix(t);
    if (pre) {
      const title = cleanTitleText(pre[1]);
      if (meaningful(title)) { const known = knownSong(title); return { title: tidy(known ? known[0] : title), artist: pre[0], confidence: base - 0.05 + (known ? 0.15 : 0), source }; }
    }
    const contained = containedSong(t);
    if (contained) {
      const rest = cleanTitleText(t.replace(new RegExp(esc(contained[0]).replace(/\\ /g, '\\s+'), 'i'), ' '));
      const ra = canonicalArtist(rest);
      return { title: contained[0], artist: ra || contained[1], confidence: base - 0.1 + (ra ? 0.15 : 0), source };
    }
    const known = knownSong(t);
    if (known) return { title: known[0], artist: known[1], confidence: base - 0.1, source };
    return { title: tidy(t), artist: null, confidence: Math.max(base - 0.35, 0.2), source };
  }

  function parseFileName(fileName) {
    let base = String(fileName).trim();
    const dot = base.lastIndexOf('.');
    if (dot > 0 && base.length - dot <= 6 && /^[A-Za-z0-9]+$/.test(base.slice(dot + 1))) base = base.slice(0, dot);
    if (!base.includes(' ') && ((base.match(/\./g) || []).length >= 2 || base.includes('_'))) base = base.replace(/\./g, ' ');
    base = base.replace(/_/g, ' ').replace(/\s+/g, ' ');
    const cleaned = cleanTitleText(base);
    if (!meaningful(cleaned)) return null;
    return splitArtistTitle(cleaned, 'FILENAME', 0.7);
  }

  function tagCandidate(title, artist, rawFileName) {
    const t = String(title || '').trim(); if (!t || !meaningful(t)) return null;
    const bad = /(www\.|\.com|\.net|yt5s|y2mate|ytmp3|savefrom|download|^track\s*\d+$|^\d+$|unknown|untitled)/i;
    if (bad.test(t)) return null;
    if (normalize(t) === normalize(String(rawFileName).replace(/\.[^.]+$/, ''))) return null;
    const ct = cleanTitleText(t); if (!meaningful(ct)) return null;
    const a = artist && String(artist).trim() && !bad.test(artist) && !/^unknown artist$/i.test(artist) ? String(artist).trim() : null;
    if (!a && /\s[-–—]\s/.test(ct)) return splitArtistTitle(ct, 'TAGS', 0.8);
    return { title: tidy(ct), artist: a ? (canonicalArtist(a) || a) : null, confidence: ct === t ? 0.85 : 0.75, source: 'TAGS' };
  }

  const sameTitle = (a, b) => { const x = normalize(a), y = normalize(b); return !!x && !!y && (x === y || (x.length >= 5 && y.includes(x)) || (y.length >= 5 && x.includes(y))); };

  /** Best clean title/artist for an imported file (reliable tags > filename; agreement raises confidence). */
  function identify(tags, fileName) {
    const tc = tagCandidate(tags && tags.title, tags && tags.artist, fileName);
    const fc = parseFileName(fileName);
    const all = [tc, fc].filter(Boolean);
    const pretty = String(fileName).replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    if (!all.length) return { title: tidy(pretty) || 'Untitled', artist: (tags && tags.artist) || null, source: 'FILE NAME (unclean)' };
    all.sort((a, b) => b.confidence + (b.source === 'TAGS' ? 0.03 : 0) - (a.confidence + (a.source === 'TAGS' ? 0.03 : 0)));
    const best = all[0]; const other = all[1];
    let artist = best.artist || (other && sameTitle(other.title, best.title) ? other.artist : null) || (knownSong(best.title) || [])[1] || null;
    if (artist) artist = canonicalArtist(artist) || artist;
    return { title: best.title, artist, source: best.source };
  }

  function isChristmasLike(...texts) {
    const words = ['christmas', 'xmas', 'x-mas', 'santa', 'jingle', 'noel', 'navidad', 'pasko', 'paskong', 'sleigh', 'snow', 'reindeer', 'mistletoe', 'holly', 'silent night', 'noche buena'];
    return texts.filter(Boolean).some((t) => words.some((w) => String(t).toLowerCase().includes(w)));
  }

  const api = { normalize, canonicalArtist, knownSong, cleanTitleText, parseFileName, tagCandidate, identify, tidy, looksLikeYoutubeId, isChristmasLike };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Titles = api;
})(typeof self !== 'undefined' ? self : this);
