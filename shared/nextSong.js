/* What plays next — port of the Android NextSongResolver. The DJ queue always wins; when it's empty:
 * QUEUE mode stops, LIBRARY mode continues through the selected source (skipping played items if enabled). */
(function (root) {
  'use strict';
  function resolve({ queue, mode, sourceOrder, currentId, anchorId, playedIds, unplayableIds, skipPlayed, skipPlayedInQueue }) {
    const played = playedIds || new Set(); const bad = unplayableIds || new Set();
    const q = (queue || []).find((e) => e.songId !== currentId && !bad.has(e.songId) && !(skipPlayedInQueue && played.has(e.songId)));
    if (q) return { songId: q.songId, origin: 'QUEUE', qid: q.qid };
    if (mode === 'QUEUE') return null;
    const eligible = (id) => id !== currentId && !bad.has(id) && !(skipPlayed && played.has(id));
    const i = anchorId != null ? sourceOrder.indexOf(anchorId) : -1;
    // With "skip played" on, wrap around so unplayed items earlier in the list are still reached.
    const after = i >= 0 ? sourceOrder.slice(i + 1).concat(skipPlayed ? sourceOrder.slice(0, i) : []) : sourceOrder;
    const id = after.find(eligible);
    return id != null ? { songId: id, origin: 'LIBRARY', qid: null } : null;
  }
  function preview(args, limit) {
    const { queue, mode, sourceOrder, currentId, anchorId, playedIds, unplayableIds, skipPlayed, skipPlayedInQueue } = args;
    const played = playedIds || new Set(); const bad = unplayableIds || new Set();
    const out = (queue || []).filter((e) => e.songId !== currentId && !bad.has(e.songId) && !(skipPlayedInQueue && played.has(e.songId)))
      .slice(0, limit).map((e) => ({ songId: e.songId, origin: 'QUEUE', qid: e.qid }));
    if (out.length >= limit || mode === 'QUEUE') return out;
    const queued = new Set(out.map((x) => x.songId));
    const i = anchorId != null ? sourceOrder.indexOf(anchorId) : -1;
    for (const id of (i >= 0 ? sourceOrder.slice(i + 1).concat(skipPlayed ? sourceOrder.slice(0, i) : []) : sourceOrder)) {
      if (out.length >= limit) break;
      if (id === currentId || bad.has(id) || (skipPlayed && played.has(id)) || queued.has(id)) continue;
      out.push({ songId: id, origin: 'LIBRARY', qid: null });
    }
    return out;
  }
  const api = { resolve, preview };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NextSong = api;
})(typeof self !== 'undefined' ? self : this);
