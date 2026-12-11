'use strict';
/* DJ & Bingo coordinator window. All state lives in the main process; this file renders it and sends commands. */
const $ = (s, r = document) => r.querySelector(s);
const esc = Fmt.esc, dur = Fmt.duration;
const call = (area, action, args) => api.invoke(area, action, args);

let S = { app: { section: 'MENU' }, library: { songs: [], categories: [], history: [], stats: {} }, player: null, bingo: null, stageInfo: {} };
const ui = {
  mediaTab: 'dj', bingoTab: 'coord', search: '', cat: 'ALL', played: 'ALL', type: 'ALL', sort: 'MANUAL',
  sel: new Set(), picked: null, preview: null, lastClickId: null,
};
try { Object.assign(ui, JSON.parse(localStorage.getItem('ui') || '{}'), { sel: new Set(), picked: null, preview: null }); } catch {}
const saveUi = () => { try { localStorage.setItem('ui', JSON.stringify({ mediaTab: ui.mediaTab, bingoTab: ui.bingoTab, cat: ui.cat, played: ui.played, type: ui.type, sort: ui.sort })); } catch {} };
const song = (id) => S.library.songs.find((s) => s.id === id);
const catName = (id) => (S.library.categories.find((c) => c.id === id) || {}).name || 'Uncategorized';

// ------------------------------------------------------------------ toasts & modals
function toast(message, { batch, error, ms } = {}) {
  const t = document.createElement('div'); t.className = 'toast' + (error ? ' err' : '');
  t.innerHTML = `<span>${esc(message)}</span>`;
  if (batch != null) { const b = document.createElement('button'); b.className = 'gold'; b.textContent = 'UNDO'; b.onclick = () => { call('lib', 'undo', { batch }); t.remove(); }; t.appendChild(b); }
  $('#toasts').appendChild(t);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => t.remove(), ms || (batch != null ? 8000 : 4000));
}
function modal(title, bodyHtml, buttons) {
  return new Promise((resolve) => {
    const m = $('#modal'); m.classList.remove('hidden');
    m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><div class="body">${bodyHtml}</div><div class="acts"></div></div>`;
    const acts = $('.acts', m);
    const close = (v) => { m.classList.add('hidden'); m.innerHTML = ''; document.removeEventListener('keydown', onKey, true); resolve(v); };
    buttons.forEach((b) => { const el = document.createElement('button'); el.textContent = b.label; el.className = b.cls || ''; el.onclick = () => { if (b.check && !b.check(m)) return; close(b.value === undefined ? b.label : (typeof b.value === 'function' ? b.value(m) : b.value)); }; acts.appendChild(el); });
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); acts.lastChild.click(); } };
    document.addEventListener('keydown', onKey, true);
    const f = $('input,textarea,select', m); if (f) setTimeout(() => f.focus(), 30);
  });
}
const confirmBox = (title, text, yes = 'Yes', cls = 'danger') => modal(title, `<p>${esc(text)}</p>`, [{ label: 'Cancel', value: false }, { label: yes, value: true, cls }]);
async function promptBox(title, label, value = '') {
  return modal(title, `<label>${esc(label)}</label><input id="pv" style="width:100%;margin-top:6px" value="${esc(value)}">`,
    [{ label: 'Cancel', value: null }, { label: 'OK', cls: 'primary', value: (m) => $('#pv', m).value.trim() }]);
}

// ------------------------------------------------------------------ top bar & footer
function renderTop() {
  const sec = S.app.section, si = S.stageInfo || {};
  const shows = S.app.stageShows || 'AUTO';
  $('#top').innerHTML = `<div class="logo">🎄 PHASES CHRISTMAS APP</div>
    <div class="nav row">${[['MENU', '⌂ Main menu'], ['MEDIA', '♫ Media Player'], ['BINGO', '◉ Bingo Blackout']].map(([k, l]) => `<button data-sec="${k}" class="${sec === k ? 'cur' : ''}">${l}</button>`).join('')}</div>
    <div class="stg"><span class="dot ${si.visible ? 'on' : ''}"></span><span title="Stage = the audience screen (projector / TV / LED wall)">${si.external ? 'Stage screen: ' + esc(si.external) : si.visible ? 'Stage window open' : 'No second screen'}</span>
      ${si.visible ? `<button data-act="app.stageHide">Hide stage</button>` : `<button data-act="app.stageShow" data-args='{"fullscreen":false}'>Show stage window</button><button data-act="app.stageShow" data-args='{"fullscreen":true}'>Stage full screen</button>`}
      <select id="stageShows" title="What the audience screen shows">${[['AUTO', 'Stage: automatic'], ['BINGO', 'Stage: Bingo'], ['MEDIA', 'Stage: video / now playing'], ['IDLE', 'Stage: Merry Christmas']].map(([k, l]) => `<option value="${k}" ${shows === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="clock" id="clock">${Fmt.clock(Date.now())}</div>`;
}
setInterval(() => { const c = $('#clock'); if (c) c.textContent = Fmt.clock(Date.now()); }, 10000);

function renderBar() {
  const p = S.player; if (!p || S.app.section === 'MENU') { $('#bar').classList.add('hidden'); return; }
  $('#bar').classList.remove('hidden');
  const c = p.current && p.current.song, st = p.status || {};
  $('#bar').innerHTML = `<div class="np"><div class="thumb" style="${c && c.thumbUrl ? `background-image:url('${c.thumbUrl}')` : ''}">${c && !c.thumbUrl ? (c.isVideo ? '▶' : '♪') : ''}</div>
      <div style="min-width:0"><div class="ellip" style="font-weight:700">${c ? esc(c.title) : 'Nothing playing'}</div><div class="ellip mute small">${c ? esc(c.artist || '') + (c.played ? ' · PLAYED' : '') : (p.upNext[0] ? 'Next: ' + esc(p.upNext[0].song.title) : '')}</div></div></div>
    <div class="ctl row"><button data-act="player.previous" title="Previous (back)">⏮</button><button class="pp" data-act="player.toggle" id="ppbtn" title="Play / Pause (Space)">${st.playing ? '❚❚' : '▶'}</button>
      <button data-act="player.stop" title="Stop">■</button><button data-act="player.next" title="Next — marks the current item PLAYED">⏭</button>
      <button class="${c && c.played ? 'on' : 'primary'}" data-act="player.markPlayed" ${c ? '' : 'disabled'} title="Mark the current item PLAYED (does not stop playback)">${c && c.played ? '✓ PLAYED' : 'MARK PLAYED'}</button></div>
    <div class="seek"><span id="pos" class="small">${dur(st.positionMs)}</span><input type="range" id="seek" min="0" max="${st.durationMs || (c ? c.durationMs : 0) || 1}" value="${st.positionMs || 0}" ${c ? '' : 'disabled'}>
      <span class="small">${dur(st.durationMs || (c ? c.durationMs : 0))}</span><span title="Volume">🔊</span><input type="range" id="vol" min="0" max="100" value="${Math.round(p.settings.volume * 100)}" style="max-width:90px"></div>`;
}
function updateStatus(st) {
  if (!S.player) return;
  const was = S.player.status && S.player.status.playing; S.player.status = st;
  const seek = $('#seek'); if (seek && !seek.dragging) { seek.max = st.durationMs || seek.max; seek.value = st.positionMs; }
  const pos = $('#pos'); if (pos) pos.textContent = dur(st.positionMs);
  const pos2 = $('#pos2'); if (pos2) pos2.textContent = `${dur(st.positionMs)} / ${dur(st.durationMs)}`;
  const pb = $('#npprog'); if (pb && st.durationMs) pb.style.width = (st.positionMs / st.durationMs * 100) + '%';
  if (was !== st.playing) { renderBar(); if (S.app.section === 'MEDIA' && ui.mediaTab === 'dj') renderMain(); }
}

// ------------------------------------------------------------------ main area
function renderMain() {
  const m = $('#main'); const sec = S.app.section;
  if (sec === 'MENU') {
    const st = S.library.stats || {}; const g = S.bingo && S.bingo.current;
    m.innerHTML = `<div class="menu"><h1><small>PHASES ELECTRICAL CONTRACTOR CORPORATION</small>PHASES CHRISTMAS APP 🎄</h1>
      <div class="tiles"><button class="tile media" data-sec="MEDIA"><span>♫</span>MEDIA PLAYER<small>${st.total || 0} items · ${st.remaining || 0} not yet played</small></button>
      <button class="tile bingo" data-sec="BINGO"><span>◉</span>BINGO BLACKOUT<small>${g && g.status !== 'ENDED' ? `Game ${g.gameNumber} · ${esc(g.patternName)} · ${g.called.length} called` : `${(S.bingo && S.bingo.history.length) || 0} games played`}</small></button>
      <button class="tile cards" data-act="cards.home"><span>▦</span>BINGO CARDS<small>${typeof Cards !== 'undefined' ? esc(Cards.menuLine()) : 'Generate &amp; print cards'}</small></button></div>
      <div class="mute small">Music keeps playing while you switch. Everything is saved automatically on this PC · PHASES CHRISTMAS APP v${esc(S.version || '')}</div></div>`;
    return;
  }
  const tabs = sec === 'MEDIA'
    ? [['dj', '🎧 DJ console'], ['library', '♫ Library'], ['history', '🕘 History'], ['dashboard', '📊 Dashboard'], ['settings', '⚙ Settings']]
    : [['-', 'Bingo Blackout'], ['cgen', '▦ Generate cards'], ['patterns', '🎁 Patterns & prizes'], ['coord', '◉ Game control / called numbers'],
       ['results', '📊 Results & analytics'], ['rexport', '📤 Export results'],
       ['-', 'More'], ['rules', '📜 Rules'], ['bhistory', '🏆 Game history'],
       ['-', 'Printed cards'], ['cdesign', '🎨 Design editor'], ['cprev', '🔍 Preview cards'], ['cexport', '🖨 Print cards (PDF)'], ['cset', '⚙ Card settings']];
  const cur = sec === 'MEDIA' ? ui.mediaTab : ui.bingoTab;
  let side = $('.side', m), content = $('.content', m);
  // Bookkeeping attributes must NOT be named data-sec / data-tab: the click router treats those as navigation buttons,
  // so a click on any input inside the pane used to re-render the whole tab (focus lost, checkboxes/radios reset).
  if (!side || m.dataset.shownSec !== sec) { m.dataset.shownSec = sec; m.innerHTML = `<nav class="side"></nav><section class="content"></section>`; side = $('.side', m); content = $('.content', m); }
  side.innerHTML = tabs.map(([k, l]) => k === '-' ? `<div class="sidehead">${l}</div>` : `<button data-tab="${k}" class="${cur === k ? 'cur' : ''}">${l}</button>`).join('') +
    (sec === 'MEDIA' ? `<div class="grow"></div><button data-act="app.import" class="primary" style="text-align:center">＋ Import media</button>` : '');
  const r = { dj: renderDj, library: renderLibrary, history: renderHistory, dashboard: renderDashboard, settings: renderSettings,
    coord: renderCoord, patterns: renderPatterns, rules: renderRules, bhistory: renderBingoHistory,
    // Results & analytics + Export results (renderer/results.js)
    results: (el) => Results.render(el, 'results'), rexport: (el) => Results.render(el, 'rexport'),
    // Bingo Cards module (renderer/cards.js): builds its screen once and ignores live-game re-renders
    cgen: (el) => Cards.render(el, 'cgen'), cdesign: (el) => Cards.render(el, 'cdesign'), cprev: (el) => Cards.render(el, 'cprev'),
    cexport: (el) => Cards.render(el, 'cexport'), cset: (el) => Cards.render(el, 'cset') }[cur] || renderCoord;
  const same = content.dataset.shownTab === cur;
  if (!same) { content.dataset.shownTab = cur; content.innerHTML = ''; content.scrollTop = 0; }
  // A state broadcast (auto call, save, stage change…) must not steal the cursor from a box the coordinator is typing in.
  const a = document.activeElement; const keep = same && a && a.id && content.contains(a) && ['INPUT', 'TEXTAREA'].includes(a.tagName)
    ? { id: a.id, s: a.selectionStart, e: a.selectionEnd, top: content.scrollTop } : null;
  r(content);
  if (keep) { const n = document.getElementById(keep.id); if (n && n !== a) { n.focus(); try { n.setSelectionRange(keep.s, keep.e); } catch {} content.scrollTop = keep.top; } }
}

// ---------- DJ console
function renderDj(el) {
  const p = S.player; if (!p) return;
  const c = p.current && p.current.song, st = p.status || {};
  const art = c && c.isVideo && ui.preview ? `background-image:url('${ui.preview}')` : c && c.thumbUrl ? `background-image:url('${c.thumbUrl}');background-size:cover` : '';
  el.innerHTML = `<div class="dj"><div class="col" style="display:flex;flex-direction:column;gap:14px">
    <div class="card"><h3>NOW PLAYING</h3><div class="nowbig"><div class="art" id="djart" style="${art}">${c && !c.thumbUrl && !(c.isVideo && ui.preview) ? (c.isVideo ? '▶' : '♪') : ''}</div>
      <div style="min-width:0"><div class="t">${c ? esc(c.title) : 'Nothing playing'}</div><div class="a">${c ? esc(c.artist || '') : 'Press ▶ to start, or choose something from the library'}</div>
      ${c ? `<div class="chips" style="margin-top:8px"><span class="chip">${c.isVideo ? 'VIDEO' : 'AUDIO'}</span><span class="chip">${esc(c.categoryName || 'Uncategorized')}</span>${c.played ? '<span class="chip" style="background:#555">PLAYED</span>' : ''}<span class="chip">${st.playing ? '▶ playing' : 'paused'}</span></div>
      <div class="progress" style="margin-top:12px"><i id="npprog" style="width:${st.durationMs ? st.positionMs / st.durationMs * 100 : 0}%"></i></div><div class="small mute" id="pos2" style="margin-top:4px">${dur(st.positionMs)} / ${dur(st.durationMs)}</div>` : ''}
      ${c && c.isVideo ? `<div class="small mute" style="margin-top:6px">Video shows on the stage window ${S.stageInfo.visible ? '' : '— <b>press “Show stage window”</b> at the top'}</div>` : ''}</div></div>
      <div class="row" style="margin-top:14px"><button class="huge gold" data-act="player.toggle">${st.playing ? '❚❚ PAUSE' : '▶ PLAY'}</button><button class="big" data-act="player.next">⏭ NEXT</button>
        <button class="big primary" data-act="player.markPlayed" ${c ? '' : 'disabled'}>${c && c.played ? '✓ PLAYED (tap to undo)' : '✓ MARK AS PLAYED'}</button></div>
      <div class="emerg"><button class="danger" data-act="player.emergency" data-args='{"kind":"PAUSE"}'>PAUSE ALL</button><button class="danger" data-act="player.emergency" data-args='{"kind":"STOP"}'>STOP</button>
        <button class="primary" data-act="player.emergency" data-args='{"kind":"RESUME"}'>RESUME</button><button data-act="player.next">NEXT</button><button data-act="player.restart">RESTART</button></div>
      <div class="small mute" style="margin-top:8px">Emergency buttons act instantly (no fade). Keyboard: Space = play/pause · Ctrl+→ next · media keys work too.</div></div>
    <div class="card"><h3>UP NEXT</h3><div class="list">${p.upNext.length ? p.upNext.map((u, i) => `<div class="item ${u.song.played ? 'played' : ''}"><b class="mute">${i + 1}</b>${thumbHtml(u.song)}<div class="grow" style="min-width:0"><div class="ellip">${esc(u.song.title)}</div><div class="small mute ellip">${u.song.artist ? esc(u.song.artist) + ' · ' : ''}${u.origin === 'QUEUE' ? 'DJ queue' : 'from library'}</div></div><button data-act="pick" data-id="${u.song.id}" data-qid="${u.qid == null ? '' : u.qid}">▶ Play now</button></div>`).join('') : `<div class="mute">${p.settings.mode === 'QUEUE' ? 'The DJ queue is empty — playback stops after this item.' : 'Nothing left: every item has been played.'}</div>`}</div></div>
  </div>
  <div class="card"><div class="row"><h3 class="grow" style="margin:0">DJ QUEUE (${p.queue.length})</h3><button data-act="clearQueue" ${p.queue.length ? '' : 'disabled'}>Clear</button></div>
    <div class="small mute" style="margin:6px 0 10px">Drag ≡ to reorder. The queue always plays first${p.settings.mode === 'LIBRARY' ? '; when it is empty the app continues with unplayed library items' : ''}.</div>
    <div class="list" id="queue">${p.queue.map((q) => `<div class="item ${q.song.played ? 'played' : ''}" draggable="true" data-qid="${q.qid}"><span class="h">≡</span>${thumbHtml(q.song)}<div class="grow" style="min-width:0"><div class="ellip">${esc(q.song.title)}</div><div class="small mute ellip">${esc(q.song.artist || '')} · ${dur(q.song.durationMs)}${q.song.played ? ' · PLAYED' : ''}</div></div>
      <button title="Play now" data-act="pick" data-id="${q.song.id}" data-qid="${q.qid}">▶</button><button title="Remove from queue" data-act="player.dequeue" data-args='{"qid":${q.qid}}'>✕</button></div>`).join('') || '<div class="mute">Add items from the Library (click a card → Add to queue).</div>'}</div></div></div>`;
  wireQueueDrag();
}
function thumbHtml(s) { return `<div class="thumb" style="width:40px;height:40px;${s.thumbUrl ? `background-image:url('${s.thumbUrl}')` : ''}">${s.thumbUrl ? '' : s.isVideo ? '▶' : '♪'}</div>`; }
function wireQueueDrag() {
  const box = $('#queue'); if (!box) return; let dragEl = null;
  box.querySelectorAll('.item').forEach((it) => {
    it.addEventListener('dragstart', (e) => { dragEl = it; it.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-queue', it.dataset.qid); });
    it.addEventListener('dragend', () => { it.classList.remove('drag'); box.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
    it.addEventListener('dragover', (e) => { if (!dragEl) return; e.preventDefault(); it.classList.add('over'); });
    it.addEventListener('dragleave', () => it.classList.remove('over'));
    it.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); if (!dragEl || dragEl === it) return;
      const ids = [...box.querySelectorAll('.item')].map((x) => Number(x.dataset.qid));
      const from = ids.indexOf(Number(dragEl.dataset.qid)); ids.splice(from, 1);
      const to = ids.indexOf(Number(it.dataset.qid)); ids.splice(from <= to ? to + 1 : to, 0, Number(dragEl.dataset.qid));
      call('player', 'moveQueue', { qids: ids });
    });
  });
}

// ---------- Library
function filtered() {
  const q = ui.search.trim().toLowerCase();
  let list = S.library.songs.filter((s) => (ui.cat === 'ALL' || (ui.cat === 'NONE' ? s.categoryId == null : s.categoryId === Number(ui.cat)))
    && (ui.played === 'ALL' || (ui.played === 'PLAYED') === !!s.played)
    && (ui.type === 'ALL' || (ui.type === 'VIDEO') === !!s.isVideo)
    && (!q || [s.title, s.artist, s.album, s.originalFileName, s.notes].some((x) => x && x.toLowerCase().includes(q))));
  const by = { MANUAL: (a, b) => a.order - b.order, TITLE: (a, b) => a.title.localeCompare(b.title), ARTIST: (a, b) => (a.artist || '~').localeCompare(b.artist || '~') || a.title.localeCompare(b.title),
    ADDED: (a, b) => b.dateAdded - a.dateAdded, DURATION: (a, b) => a.durationMs - b.durationMs, UNPLAYED: (a, b) => (a.played - b.played) || a.order - b.order }[ui.sort];
  return list.sort(by);
}
function renderLibrary(el) {
  if (!$('#libtools', el)) {
    el.innerHTML = `<div class="toolbar" id="libtools"></div><div id="importbox"></div><div class="grid" id="grid"></div><div id="selbar"></div>`;
  }
  const L = S.library;
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  const tools = $('#libtools', el);
  if (!$('#search', tools)) tools.innerHTML = `<input id="search" placeholder="🔍 Search title, artist, file name…" style="flex:1;min-width:220px"><select id="fcat"></select><select id="fplayed"></select><select id="ftype"></select><select id="fsort"></select>
    <button data-act="app.importFiles">＋ Files…</button><button data-act="app.importFolder">＋ Folder…</button>`;
  $('#search', tools).value = ui.search;
  $('#fcat', tools).innerHTML = opt('ALL', 'All categories', ui.cat) + L.categories.map((c) => opt(c.id, c.name, ui.cat)).join('') + opt('NONE', 'Uncategorized', ui.cat);
  $('#fplayed', tools).innerHTML = opt('ALL', 'Played + unplayed', ui.played) + opt('UNPLAYED', 'Unplayed only', ui.played) + opt('PLAYED', 'Played only', ui.played);
  $('#ftype', tools).innerHTML = opt('ALL', '♪ + ▶ All media', ui.type) + opt('AUDIO', '♪ Audio', ui.type) + opt('VIDEO', '▶ Video', ui.type);
  $('#fsort', tools).innerHTML = [['MANUAL', 'Sort: my order'], ['TITLE', 'Sort: title'], ['ARTIST', 'Sort: artist'], ['ADDED', 'Sort: recently added'], ['DURATION', 'Sort: duration'], ['UNPLAYED', 'Sort: unplayed first']].map(([v, l]) => opt(v, l, ui.sort)).join('');
  renderImport();
  renderGrid();
}
function renderImport() {
  const box = $('#importbox'); if (!box) return;
  const p = S.library.importing;
  if (!p || (p.finished && p.dismissed)) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card" style="margin-bottom:12px"><div class="row"><b class="grow">${p.finished ? 'Import finished' : `Importing ${p.done + 1} of ${p.total}: ${esc(p.current || '')}`}</b>
    ${p.finished ? `<button data-act="dismissImport">OK</button>` : `<button data-act="lib.cancelImport">Cancel</button>`}</div>
    <div class="progress" style="margin:8px 0"><i style="width:${p.total ? p.done / p.total * 100 : 100}%"></i></div>
    <div class="small">${p.imported} imported · ${p.duplicates} duplicates skipped${p.unsupported ? ` · ${p.unsupported} unsupported files ignored (supported: MP3, WAV, M4A, AAC, FLAC, OGG, MP4, MKV)` : ''}${p.failures.length ? ` · <span style="color:#ff8a80">${p.failures.length} failed</span>` : ''}</div>
    ${p.failures.length ? `<div class="small" style="color:#ff8a80;margin-top:4px">${p.failures.slice(0, 6).map(esc).join('<br>')}</div>` : ''}</div>`;
}
function renderGrid() {
  const grid = $('#grid'); if (!grid) return;
  const list = filtered(); const p = S.player; const curId = p && p.current ? p.current.songId : null;
  const queued = new Set(p ? p.queue.map((q) => q.songId) : []);
  grid.innerHTML = list.map((s) => `<div class="song ${s.played ? 'played' : ''} ${ui.sel.has(s.id) ? 'sel' : ''} ${s.id === curId ? 'cur' : ''}" data-song="${s.id}" draggable="${ui.sort === 'MANUAL'}">
    <div class="img" style="${s.thumbUrl ? `background-image:url('${s.thumbUrl}')` : ''}">${s.thumbUrl ? '' : s.isVideo ? '▶' : '♪'}</div>
    <div class="badges"><span>${s.isVideo ? '<span class="badge video">VIDEO</span>' : '<span class="badge">♪</span>'} ${queued.has(s.id) ? '<span class="badge q">QUEUED</span>' : ''}</span><span>${!s.available ? '<span class="badge missing">FILE MISSING</span>' : ''}${/unclean/i.test(s.titleSource || '') && !s.titleEdited ? '<span class="badge missing" style="background:#8a5a00" title="Title guessed from a messy file name — click → Edit to correct it">CHECK TITLE</span>' : ''}${s.played ? '<span class="badge played">PLAYED</span>' : ''}</span></div>
    <div class="meta"><div class="t ellip">${esc(s.title)}</div><div class="a ellip">${esc(s.artist || 'Unknown artist')}</div><div class="a">${dur(s.durationMs)} · ${esc(s.categoryName || 'Uncategorized')}</div></div></div>`).join('')
    || `<div class="mute" style="grid-column:1/-1;padding:40px;text-align:center">${S.library.songs.length ? 'No items match the filters.' : 'No media yet. Click <b>＋ Files…</b> or <b>＋ Folder…</b>, or drag files and folders onto this window.'}</div>`;
  const sb = $('#selbar');
  sb.innerHTML = ui.sel.size ? `<div class="selbar"><b>${ui.sel.size} selected</b><button data-act="bulk" data-op="queue">Add to queue</button><button data-act="bulk" data-op="played">Mark played</button><button data-act="bulk" data-op="unplayed">Mark unplayed</button>
    <button data-act="bulk" data-op="category">Set category…</button><button data-act="bulk" data-op="delete" class="danger">Delete…</button><span class="grow"></span><button data-act="bulk" data-op="all">Select all shown</button><button data-act="bulk" data-op="none">Clear selection</button></div>`
    : `<div class="small mute" style="margin-top:12px">Click a card for actions · Ctrl+click or Shift+click to select several · Double-click to play now${ui.sort === 'MANUAL' ? ' · drag cards to arrange your order' : ''}. ${list.length} shown.</div>`;
}

async function songMenu(id) {
  const s = song(id); if (!s) return;
  const p = S.player; const isCur = p.current && p.current.songId === id;
  const r = await modal(s.title, `<div class="row" style="align-items:flex-start;gap:14px"><div class="thumb" style="width:120px;height:80px;${s.thumbUrl ? `background-image:url('${s.thumbUrl}')` : ''}">${s.thumbUrl ? '' : s.isVideo ? '▶' : '♪'}</div>
    <div class="small"><div><b>${esc(s.artist || 'Unknown artist')}</b></div><div class="mute">${s.isVideo ? 'Video' : 'Audio'} · ${dur(s.durationMs)} · ${esc(s.categoryName || 'Uncategorized')}</div>
    <div class="mute">File: ${esc(s.originalFileName)}</div><div class="mute">${s.played ? `PLAYED (${esc((s.playedSource || '').toLowerCase())}) ${s.lastPlayedAt ? Fmt.dateTime(s.lastPlayedAt) : ''}` : 'Not played yet'}</div>${s.notes ? `<div>📝 ${esc(s.notes)}</div>` : ''}</div></div>`,
    [{ label: 'Close', value: null }, { label: 'Edit…', value: 'edit' }, { label: s.played ? 'Mark unplayed' : 'Mark played', value: 'mark' }, { label: 'Play next', value: 'next' }, { label: 'Add to queue', value: 'queue', cls: 'primary' }, { label: isCur ? '↺ Restart' : '▶ Play now', value: 'play', cls: 'gold' }]);
  if (r === 'play') playNow(id);
  if (r === 'queue') addToQueue([id]);
  if (r === 'next') addToQueue([id], true);
  if (r === 'mark') call('lib', 'setPlayed', { ids: [id], played: !s.played });
  if (r === 'edit') editSong(id);
}
async function playNow(id, qid) {
  const s = song(id); if (!s) return;
  if (!s.available) { toast('The file for this item is missing. Re-import the same file to relink it.', { error: true }); return; }
  if (s.played && S.player.settings.confirmReplay && !(S.player.current && S.player.current.songId === id)) {
    if (!(await confirmBox('Play again?', `“${s.title}” has already been played. Play it again?`, 'Play again', 'gold'))) return;
  }
  call('player', 'play', { songId: id, qid: qid == null ? undefined : qid });
}
async function addToQueue(ids, front) {
  const queued = new Set(S.player.queue.map((q) => q.songId));
  const dup = ids.filter((id) => queued.has(id));
  if (dup.length) {
    const r = await modal('Already in the DJ queue', `<p>${dup.length === 1 ? `“${esc(song(dup[0]).title)}” is` : `${dup.length} of these items are`} already queued.</p>`,
      [{ label: 'Cancel', value: null }, ...(ids.length > dup.length ? [{ label: 'Skip duplicates', value: 'skip' }] : []), { label: 'Add again', value: 'again', cls: 'warn' }]);
    if (!r) return; if (r === 'skip') ids = ids.filter((id) => !queued.has(id));
  }
  call('player', 'enqueue', { ids, front: !!front });
}
async function editSong(id) {
  const s = song(id); const cats = S.library.categories;
  const r = await modal('Edit item', `<div class="form"><label>Title</label><input id="et" value="${esc(s.title)}"><label>Artist</label><input id="ea" value="${esc(s.artist || '')}">
    <label>Album</label><input id="eal" value="${esc(s.album || '')}"><label>Category</label><select id="ec"><option value="">Uncategorized</option>${cats.map((c) => `<option value="${c.id}" ${c.id === s.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <label>Notes</label><input id="en" value="${esc(s.notes || '')}" placeholder="e.g. play during raffle"><label>Thumbnail</label><div class="row"><button id="ethumb" type="button">Change thumbnail…</button>${s.isVideo ? '<button id="eframe" type="button">Use a frame from the video</button>' : ''}</div>
    <label>Original file</label><div class="small mute">${esc(s.originalFileName)} (your original file is never changed)</div></div>`,
    [{ label: 'Delete…', value: 'delete', cls: 'danger' }, { label: 'Cancel', value: null }, { label: 'Save', cls: 'primary', value: (m) => ({ title: $('#et', m).value, artist: $('#ea', m).value, album: $('#eal', m).value, categoryId: $('#ec', m).value ? Number($('#ec', m).value) : null, notes: $('#en', m).value }) }]);
  if (r === 'delete') return deleteSongs([id]);
  if (r && typeof r === 'object') call('lib', 'update', { id, fields: r });
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'ethumb') { const f = await call('app', 'chooseImage'); const id = currentEditId(); if (f && id) { await call('lib', 'setThumbFile', { id, file: f }); toast('Thumbnail changed'); } }
  if (e.target.id === 'eframe') { const id = currentEditId(); if (id) { thumbJobs.unshift({ id, force: true, at: 0.3 + Math.random() * 0.4 }); runThumbs(); toast('Taking a new frame from the video…'); } }
}, true);
let editingId = null; const currentEditId = () => editingId;
async function deleteSongs(ids) {
  if (!(await confirmBox('Delete from library?', `Delete ${ids.length === 1 ? `“${song(ids[0]).title}”` : ids.length + ' items'} from the app? The app's copy is removed; your original files are not touched.`, 'Delete'))) return;
  await call('lib', 'remove', { ids }); ids.forEach((id) => ui.sel.delete(id)); toast('Deleted');
}

// ---------- History
function renderHistory(el) {
  const h = S.library.history;
  const total = h.reduce((a, x) => a + (x.playedMs || 0), 0);
  el.innerHTML = `<div class="row" style="margin-bottom:12px"><h2 class="grow" style="margin:0">Playback history</h2><span class="mute">${h.length} entries · ${dur(total)} listened</span>
    <button data-act="lib.undo" ${S.library.canUndo ? '' : 'disabled'}>↶ Undo last played change</button><button data-act="exportHistory">Export CSV…</button><button data-act="clearHistory">Clear history…</button></div>
    <table><thead><tr><th>Time</th><th>Title</th><th>Artist</th><th>Category</th><th>Result</th><th>Listened</th><th></th></tr></thead><tbody>${h.map((x) => `<tr><td>${Fmt.dateTime(x.startedAt)}</td><td>${esc(x.title)}</td><td class="mute">${esc(x.artist || '')}</td><td class="mute">${esc(x.categoryName || '')}</td>
      <td class="status-${x.status}">${{ COMPLETED: 'Completed', SKIPPED: 'Skipped (NEXT)', REPLACED: 'Replaced', REPLAY: 'Replayed' }[x.status] || x.status}</td><td>${dur(x.playedMs)}</td><td>${x.songId && song(x.songId) ? `<button data-act="pick" data-id="${x.songId}">▶</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="mute">Nothing played yet.</td></tr>'}</tbody></table>`;
}

// ---------- Dashboard
function renderDashboard(el) {
  const st = S.library.stats; const h = S.library.history;
  const videos = S.library.songs.filter((s) => s.isVideo).length;
  el.innerHTML = `<h2>Party dashboard</h2><div class="stats">
    <div class="card stat"><div class="n">${st.total}</div><div class="l">items (${st.total - videos} audio · ${videos} video)</div></div>
    <div class="card stat"><div class="n" style="color:#7bd88f">${st.played}</div><div class="l">played</div></div>
    <div class="card stat"><div class="n" style="color:var(--gold)">${st.remaining}</div><div class="l">not yet played</div></div>
    <div class="card stat"><div class="n">${h.length}</div><div class="l">plays · ${dur(h.reduce((a, x) => a + x.playedMs, 0))} total</div></div>
    <div class="card stat"><div class="n">${h.filter((x) => x.status === 'SKIPPED').length}</div><div class="l">skipped with NEXT</div></div></div>
    <div class="card"><div class="row"><h3 class="grow">By category</h3><button data-act="resetAll" class="danger">Reset ALL to unplayed…</button><button data-act="lib.undo" ${S.library.canUndo ? '' : 'disabled'}>↶ Undo</button></div>
    <table><tbody>${st.byCategory.map((c) => `<tr><td style="width:30%">${esc(c.name)}</td><td style="width:40%"><div class="progress"><i style="width:${c.total ? c.played / c.total * 100 : 0}%"></i></div></td><td>${c.played} / ${c.total} played</td>
      <td>${c.id != null && c.played ? `<button data-act="resetCat" data-id="${c.id}">Reset…</button>` : ''}</td></tr>`).join('') || '<tr><td class="mute">Import media to see statistics.</td></tr>'}</tbody></table></div>`;
}

// ---------- Settings
function renderSettings(el) {
  const s = S.player.settings; const cats = S.library.categories;
  const chk = (k, l, d) => `<label class="row" style="color:var(--text)"><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}> ${l}</label>${d ? `<div class="small mute" style="margin:-4px 0 8px 26px">${d}</div>` : ''}`;
  el.innerHTML = `<div style="max-width:820px;display:flex;flex-direction:column;gap:14px">
    <div class="card"><h3>When the DJ queue is empty</h3>
      <label class="row" style="color:var(--text)"><input type="radio" name="mode" data-mode="LIBRARY" ${s.mode === 'LIBRARY' ? 'checked' : ''}> Continue automatically with library items</label>
      <div class="row" style="margin:6px 0 6px 26px"><span class="mute">from</span><select id="srccat"><option value="">the whole library</option>${cats.map((c) => `<option value="${c.id}" ${s.sourceCategoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><span class="mute">in “my order”</span></div>
      <label class="row" style="color:var(--text)"><input type="radio" name="mode" data-mode="QUEUE" ${s.mode === 'QUEUE' ? 'checked' : ''}> Stop after the last queued item</label></div>
    <div class="card"><h3>Played status</h3>
      ${chk('markOnSwitch', 'Mark as PLAYED when I press NEXT or start another item', 'The item you move away from is marked PLAYED (with UNDO). Pause, Stop, Previous and restarting the app never mark anything.')}
      ${chk('skipPlayed', 'Library auto-continue skips played items')}
      ${chk('skipPlayedInQueue', 'Also skip played items in the DJ queue', 'Off: anything you queue always plays.')}
      ${chk('confirmReplay', 'Ask before replaying an item that was already played')}
      ${chk('autoNext', 'Auto-advance to the next item when one finishes')}</div>
    <div class="card"><h3>Fades</h3><div class="row"><span>Fade in / out on Play, Pause and Stop:</span><select id="fade">${[0, 0.5, 1, 2, 3, 5].map((v) => `<option value="${v}" ${s.fadeSec === v ? 'selected' : ''}>${v ? v + ' s' : 'off'}</option>`).join('')}</select><span class="small mute">Emergency buttons never fade.</span></div></div>
    <div class="card"><div class="row"><h3 class="grow">Categories</h3><button data-act="addCat">＋ Add category</button></div>
      <div class="list">${cats.map((c) => `<div class="item"><span class="grow">${esc(c.name)}</span><span class="mute small">${S.library.songs.filter((x) => x.categoryId === c.id).length} items</span><button data-act="renameCat" data-id="${c.id}">Rename</button><button data-act="delCat" data-id="${c.id}">Delete</button></div>`).join('')}</div></div>
    <div class="card"><h3>Data</h3><p class="small mute">Your library, played status, history and Bingo games are saved on this PC in:<br><code>${esc(S.dataDir || '')}</code><br>Imported media are copies; your original files are never changed. To move everything to another PC, close the app and copy this folder.</p><button data-act="app.openDataFolder">Open data folder</button></div></div>`;
}

// ---------- Bingo
function miniHtml(kind, cls) { const on = new Set(BingoRules.display(kind)); return `<div class="mini ${cls || ''}">${Array.from({ length: 25 }, (_, i) => `<i class="${on.has(i) ? 'on' : ''} ${i === BingoRules.FREE ? 'free' : ''}"></i>`).join('')}</div>`; }
function renderCoord(el) {
  const b = S.bingo; if (!b) return; const g = b.current;
  const active = g && g.status !== 'ENDED';
  const called = new Set(g ? g.called : []); const latest = BingoRules.latest(g);
  if (ui.picked && called.has(ui.picked)) ui.picked = null;
  const st = g ? g.status : 'NONE';
  const patterns = BingoRules.byPrize(b.config.patterns.filter((p) => p.enabled));
  const left = BingoRules.isContinuous(b) ? roundPanel(b) : !active ? `<div class="card"><h3>${g ? `Game ${g.gameNumber} ended. Choose the next game` : 'Choose the first game'}</h3><div class="small mute" style="margin-bottom:8px">Game ${b.nextGameNumber}</div>
      <div class="patlist">${patterns.map((p) => `<button data-bingo="newGame" data-args='{"patternId":"${p.id}"}'>${miniHtml(p.kind)}<div><b>${esc(p.name)}</b><div class="small mute">🎁 ${esc(p.prizeName)}</div></div></button>`).join('')}</div></div>`
    : `<div class="card"><div class="row"><h3 class="grow" style="margin:0">GAME ${g.gameNumber}</h3><span class="bstatus ${st}">${st === 'READY' ? 'READY' : st === 'RUNNING' ? 'IN PROGRESS' : g.checkingCard ? 'CHECKING CARD' : 'PAUSED'}</span></div>
      <div class="row" style="margin:10px 0">${miniHtml(g.patternKind)}<div><b>${esc(g.patternName)}</b><div class="small" style="color:var(--gold)">🎁 ${esc(g.prizeName)}</div></div></div>
      ${st === 'READY' ? `<button class="huge primary" style="width:100%" data-bingo="start">▶ START GAME</button>
        <div class="patlist" style="margin-top:10px"><div class="small mute" style="margin-bottom:6px">Change pattern:</div>${patterns.filter((p) => p.id !== g.patternId).map((p) => `<button data-bingo="selectPattern" data-args='{"patternId":"${p.id}"}'>${miniHtml(p.kind)}<span>${esc(p.name)}</span></button>`).join('')}</div>`
      : `<div style="display:flex;flex-direction:column;gap:8px">
        ${st === 'RUNNING' ? `<button class="huge danger" data-bingo="pause" data-args='{"checkingCard":true}'>BINGO! CHECK CARD</button><button class="big" data-bingo="pause">❚❚ PAUSE</button>`
          : `<button class="huge gold" data-act="declare">🏆 DECLARE WINNER</button><button class="big primary" data-bingo="resume">▶ RESUME${g.checkingCard ? ' (card not valid)' : ''}</button>`}
        ${g.winners.length ? `<div class="card" style="background:#3a3214"><b>Winners:</b> ${g.winners.map((w) => esc(w.name) + ` <span class="mute small">(call #${w.atCall})</span>`).join(', ')}
          <div class="row" style="margin-top:8px"><button class="primary" data-act="endGame">END GAME &amp; SAVE</button>${b.announcement ? '<button data-bingo="hideAnnouncement">Keep playing this game</button>' : ''}</div></div>`
          : `<button data-act="endGame">End game (no winner)…</button>`}
        <button data-act="checkCard">🔎 Check a card…</button><button data-act="resetGame">Reset this game…</button></div>`}</div>`;

  el.innerHTML = `<div class="bingo"><div class="col">${left}
      <div class="card"><h3>AUDIENCE SEES</h3><div class="row">${[['GAME', 'Game board'], ['PATTERNS', 'Patterns & prizes'], ['RULES', 'Rules'], ...(BingoRules.isContinuous(b) ? [['WINNERS', 'Prize winners']] : [])].map(([k, l]) => `<button class="${b.stageView === k ? 'on' : ''}" data-bingo="stageView" data-args='{"view":"${k}"}'>${l}</button>`).join('')}</div>
        ${S.app.stageShows !== 'AUTO' && S.app.stageShows !== 'BINGO' ? '<div class="small" style="color:var(--orange);margin-top:6px">The stage is set to show something else (top bar).</div>' : ''}
        ${S.stageInfo.visible ? '' : '<div class="small" style="color:var(--orange);margin-top:6px">The stage window is hidden — use “Show stage window” / “Stage full screen” at the top.</div>'}</div></div>
    <div class="col"><div class="card"><div class="ballbox"><div class="ballsm">${latest ? `<div class="l">${BingoRules.letter(latest)}</div><div class="n">${latest}</div>` : '<div class="n" style="font-size:18px">—</div>'}</div>
        <div class="grow"><div style="font-size:18px;font-weight:800">${g ? `${g.called.length} of 75 called` : 'No game yet'}</div><div class="chips" style="margin-top:6px">${BingoRules.previous5(g).map((n) => `<span class="chip">${BingoRules.label(n)}</span>`).join('')}</div></div>
        <div style="width:240px"><button class="callbtn ${ui.picked ? 'gold' : ''}" data-act="callPicked" ${ui.picked && st === 'RUNNING' ? '' : 'disabled'}>${ui.picked ? `CALL ${BingoRules.label(ui.picked)}` : 'Tap a number'}</button></div></div></div>
      <div class="card"><div class="nums">${[0, 1, 2, 3, 4].map((c) => `<div class="r"><div class="L">${BingoRules.LETTERS[c]}</div>${BingoRules.column(c).map((n) => `<button data-num="${n}" class="${called.has(n) ? 'called' : ''} ${n === latest ? 'last' : ''} ${ui.picked === n ? 'picked' : ''}">${n}</button>`).join('')}</div>`).join('')}</div>
        <div class="row" style="margin-top:12px"><button class="big" data-bingo="random" ${st === 'RUNNING' ? '' : 'disabled'}>🎲 DRAW RANDOM</button><button class="big warn" data-bingo="undo" ${g && g.called.length && active ? '' : 'disabled'}>↶ UNDO LAST CALL</button>
          <span class="grow"></span><span class="small mute">Tip: type a number and press Enter to call it.</span></div></div></div>
    <div class="col"><div class="card"><h3>AUTOMATIC CALLING</h3><div class="row"><button class="${b.autoCalling ? 'on' : ''}" data-bingo="autoCalling" data-args='{"on":${!b.autoCalling}}' ${st === 'RUNNING' || b.autoCalling ? '' : 'disabled'}>${b.autoCalling ? '■ Stop auto-call' : '▶ Start auto-call'}</button>
        <select id="autoint">${[5, 8, 10, 15, 20, 30, 45, 60].map((v) => `<option value="${v}" ${b.config.autoCallIntervalSec === v ? 'selected' : ''}>every ${v} s</option>`).join('')}</select></div>
        <div class="small mute" style="margin-top:6px">${b.autoCalling && b.nextAutoAt ? 'Next number in a few seconds…' : 'Off by default. Pausing or BINGO turns it off.'}</div></div>
      <div class="card"><h3>NUMBERS CALLED</h3><div class="chips">${g && g.called.length ? g.called.map((n, i) => `<span class="chip" title="call #${i + 1}">${BingoRules.label(n)}</span>`).join('') : '<span class="mute">None yet</span>'}</div></div>
      <div class="card"><h3>EVENT</h3><div class="small mute">Games played: ${b.history.length} · Next game: ${b.nextGameNumber}</div><div class="row" style="margin-top:8px"><button data-act="resetEvent" class="danger">Reset entire event…</button></div></div></div></div>`;
}
/* Continuous format: one round with every pattern, ends on the first verified Full Blackout, then prizes are assigned. */
function roundPanel(b) {
  const g = b.current; const active = g && g.status !== 'ENDED'; const st = g ? g.status : 'NONE';
  const bp = b.config.patterns.find((p) => p.id === 'b') || {};
  if (!active) return `<div class="card"><h3>${g ? `Round ${g.gameNumber} saved` : 'ONE CONTINUOUS ROUND'}</h3>
    <div class="row" style="margin:6px 0 10px">${miniHtml('BLACKOUT')}<div class="small">All ${b.config.patterns.filter((p) => p.enabled).length} patterns count at once.<br>Ends on the first verified <b>Full Blackout</b> (🎁 ${esc(bp.prizeName || '')}).<br>One prize per player: the highest.</div></div>
    <button class="huge primary" style="width:100%" data-bingo="newGame" data-args='{"patternId":"b"}'>PREPARE ${g ? 'A NEW' : 'THE'} ROUND</button></div>`;
  const over = BingoRules.roundOver(g); const awards = g.awards || [];
  let body;
  if (st === 'READY') body = `<button class="huge primary" style="width:100%" data-bingo="start">▶ START THE ROUND</button>`;
  else if (!over) body = st === 'RUNNING'
    ? `<button class="huge danger" data-bingo="pause" data-args='{"checkingCard":true}'>BLACKOUT! CHECK CARD</button><button class="big" data-bingo="pause">❚❚ PAUSE</button>`
    : `<button class="huge gold" data-act="cardCheck">🔎 VERIFY BLACKOUT CARD…</button><button class="big" data-act="declare">🏆 Declare Blackout winner (name only)…</button>
       <button class="big primary" data-bingo="resume">▶ RESUME${g.checkingCard ? ' (not a Blackout)' : ''}</button>`;
  else body = `<div class="card" style="background:#3a3214"><b>FULL BLACKOUT:</b> ${g.winners.map((w) => esc(w.name)).join(', ')} <span class="mute small">(call #${g.winners[0].atCall})</span>
      <div class="small mute" style="margin-top:4px">No more numbers are called. Check every claimed card against the official called numbers.</div></div>
    <button class="huge gold" data-act="cardCheck">🔎 CHECK CARD &amp; ASSIGN PRIZE…</button>
    <div class="card" style="padding:10px"><div class="row"><b class="grow">Prizes assigned: ${awards.length}</b>${b.announcement ? '<button data-bingo="hideAnnouncement">Hide celebration</button>' : ''}</div>
      <div class="list" style="margin-top:6px;max-height:240px;overflow:auto">${awards.map((a) => `<div class="item" style="padding:5px 8px"><div class="grow" style="min-width:0"><div class="ellip"><b>${esc(a.player)}</b></div><div class="small mute ellip">${esc(a.patternName)} · 🎁 ${esc(a.prizeName)}</div></div>${a.patternId === 'b' ? '' : `<button title="Remove (mistake)" data-act="removePrize" data-id="${esc(a.id)}">✕</button>`}</div>`).join('')}</div></div>
    <button class="primary" data-act="endGame">END ROUND &amp; SAVE</button>`;
  return `<div class="card"><div class="row"><h3 class="grow" style="margin:0">ROUND ${g.gameNumber}</h3><span class="bstatus ${over ? 'ENDED' : st}">${st === 'READY' ? 'READY' : over ? 'BLACKOUT — ASSIGNING PRIZES' : st === 'RUNNING' ? 'IN PROGRESS' : g.checkingCard ? 'CHECKING CARD' : 'PAUSED'}</span></div>
    <div class="small" style="margin:8px 0 10px;color:var(--gold)">All patterns · ends on Full Blackout · 🎁 ${esc(g.prizeName)}</div>
    <div style="display:flex;flex-direction:column;gap:8px">${body}${st !== 'READY' && !over ? '<button data-act="resetGame">Reset this round…</button>' : ''}</div></div>`;
}

/* Type in a player's physical card (5×5, FREE centre); the app checks it against the called-number record. */
async function cardCheck() {
  const b = S.bingo; const g = b.current; const over = BingoRules.roundOver(g);
  const cells = Array.from({ length: 25 }, (_, i) => {
    const c = i % 5, r = Math.floor(i / 5);
    if (i === BingoRules.FREE) return '<div class="cfree">FREE</div>';
    return `<input class="cc" data-i="${i}" tabindex="${c * 5 + r + 10}" inputmode="numeric" maxlength="2" placeholder="${c * 15 + 1}–${c * 15 + 15}">`;
  }).join('');
  const html = `<div class="form" style="grid-template-columns:110px 1fr"><label>Player name</label><input id="pname" tabindex="1" placeholder="Name on the card / employee"></div>
    <div class="small mute" style="margin:10px 0 6px">Type the card's numbers (Tab moves down each column B → I → N → G → O).</div>
    <div class="cgrid">${[...'BINGO'].map((l) => `<div class="ch">${l}</div>`).join('')}${cells}</div><div id="cres" class="cres"></div>`;
  const m = $('#modal'); m.classList.remove('hidden');
  m.innerHTML = `<div class="box" style="width:min(640px,94vw)"><h2>${over ? 'Check card & assign prize' : 'Verify Full Blackout'}</h2>${html}
    <div class="acts"><button id="cclose">Close</button><button id="ccheck" class="primary">Check card</button><button id="cgo" class="gold hidden"></button></div></div>`;
  const read = () => [...Array(25)].map((_, i) => (i === BingoRules.FREE ? 0 : Number(($(`.cc[data-i="${i}"]`, m) || {}).value || 0)));
  const close = () => { m.classList.add('hidden'); m.innerHTML = ''; document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter') { e.preventDefault(); $('#ccheck', m).click(); } };
  document.addEventListener('keydown', onKey, true);
  $('#pname', m).focus();
  m.querySelectorAll('.cc').forEach((inp) => inp.addEventListener('input', () => { if (inp.value.length >= 2) { const n = m.querySelector(`[tabindex="${Number(inp.tabIndex) + 1}"]`); if (n) n.focus(); } $('#cgo', m).classList.add('hidden'); }));
  $('#cclose', m).onclick = close;
  $('#ccheck', m).onclick = async () => {
    const r = (await call('bingo', 'evaluate', { cells: read() })).result; const box = $('#cres', m); const go = $('#cgo', m); go.classList.add('hidden');
    if (r.error) { box.innerHTML = `<div class="bad">${esc(r.error)}</div>`; return; }
    const bo = r.qualifying.find((q) => q.patternId === 'b');
    const ambiguous = r.unranked.length && r.qualifying.length > 1;
    box.innerHTML = `<div class="small">${r.marked} of 25 squares called${r.missing.length ? ` · not called: ${r.missing.map((n) => BingoRules.label(n)).join(', ')}` : ''}</div>
      ${r.qualifying.length ? `<table style="margin-top:8px"><tbody>${[...r.qualifying].sort((a, c) => (c.value ?? -1) - (a.value ?? -1)).map((q) => `<tr class="${r.best && q.patternId === r.best.patternId && !ambiguous ? 'bestrow' : ''}"><td>${miniHtml(b.config.patterns.find((p) => p.id === q.patternId).kind)}</td><td><b>${esc(q.name)}</b></td><td>🎁 ${esc(q.prizeName)}</td><td class="mute small">done on call #${q.atCall}</td></tr>`).join('')}</tbody></table>
        ${ambiguous && over ? `<div class="bad">Set the prize amount for ${r.unranked.map((q) => esc(q.name)).join(', ')} (Patterns &amp; prizes) so the highest prize can be chosen.</div>` : r.best && over ? `<div class="good">Prize for this card: <b>${esc(r.best.name)} — ${esc(r.best.prizeName)}</b> (highest value; one prize per player)</div>` : ''}`
      : '<div class="bad">No pattern completed. No prize for this card.</div>'}`;
    if (!over && bo) { go.textContent = '🏆 DECLARE BLACKOUT WINNER'; go.classList.remove('hidden'); go.onclick = async () => { const name = $('#pname', m).value.trim(); if (!name) { $('#pname', m).focus(); toast("Enter the player's name", { error: true }); return; } const x = await call('bingo', 'declare', { names: [name], cells: read() }); if (x.ok) close(); }; }
    else if (!over) box.innerHTML += '<div class="bad" style="margin-top:6px">Not a Full Blackout. Press RESUME and keep calling.</div>';
    else if (r.best && !ambiguous) { go.textContent = 'ASSIGN THIS PRIZE'; go.classList.remove('hidden'); go.onclick = async () => { const x = await call('bingo', 'assignPrize', { player: $('#pname', m).value, cells: read() }); if (x.ok) close(); }; }
  };
}

async function callNumber(n) {
  const r = await call('bingo', 'call', { n });
  if (r && r.ok) { ui.picked = null; toast(`Called ${BingoRules.label(n)}`, { ms: 1800 }); } else if (r) toast(r.message, { error: true });
}
function renderPatterns(el) {
  const b = S.bingo;
  // Highest prize first; equal prizes stay together in the standard order. Re-sorted whenever a prize changes.
  const groupName = Object.fromEntries(BingoRules.GROUPS);
  const groups = [['Highest prize first', BingoRules.byPrize(b.config.patterns)]];
  el.innerHTML = `<div style="max-width:1100px"><div class="row" style="margin-bottom:8px"><h2 class="grow" style="margin:0">Patterns &amp; prizes</h2>
      <button data-bingo="stageView" data-args='{"view":"PATTERNS"}'>Show on stage</button><button data-act="restorePatterns">Restore defaults…</button></div>
    <p class="mute small">Type each prize, e.g. <b>₱5,000</b>. It saves when you leave the box. ${BingoRules.isContinuous(b) ? 'Each player gets only their <b>highest-value</b> pattern, so enter amounts as numbers the app can compare.' : ''} Untick a pattern to leave it out.</p>
    ${groups.map(([label, list]) => `<h3 style="margin-top:14px">${esc(label.toUpperCase())}</h3>${list.map((p) => `<div class="card prow2 ${p.enabled ? '' : 'off'}">
      ${miniHtml(p.kind, 'big')}<div class="grow" style="min-width:0"><b>${esc(p.name)}</b> <span class="small mute">· ${esc(groupName[p.group || 'BASIC'] || '')}</span><div class="small mute">${esc(p.description)} · <i>${esc(p.descriptionFil)}</i></div></div>
      <label class="small">🎁 Prize</label><input class="prizein" data-id="${p.id}" value="${esc(p.prizeName)}" style="width:150px">
      <label class="row small" title="Use this pattern" style="color:var(--text)"><input type="checkbox" class="pon" data-id="${p.id}" ${p.enabled ? 'checked' : ''}> use</label>
      <button data-act="editPattern" data-id="${p.id}">Edit…</button></div>`).join('')}`).join('')}</div>`;
}
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.classList.contains('prizein')) { const v = t.value.trim(); if (!v) { toast('Enter a prize (e.g. ₱5,000)', { error: true }); return; } call('bingo', 'updatePattern', { pattern: { id: t.dataset.id, prizeName: v } }); }
  if (t.classList.contains('pon')) call('bingo', 'updatePattern', { pattern: { id: t.dataset.id, enabled: t.checked } });
});
async function editPattern(id) {
  const p = S.bingo.config.patterns.find((x) => x.id === id);
  const r = await modal('Edit ' + p.name, `<div class="form"><label>Pattern name</label><input id="pn" value="${esc(p.name)}"><label>Prize</label><input id="pp" value="${esc(p.prizeName)}" placeholder="e.g. ₱5,000 Cash">
    <label>Prize description</label><input id="ppd" value="${esc(p.prizeDescription || '')}" placeholder="optional"><label>How to win (English)</label><input id="pd" value="${esc(p.description)}">
    <label>How to win (Filipino)</label><input id="pf" value="${esc(p.descriptionFil)}"><label>Offer this game</label><label class="row" style="color:var(--text)"><input type="checkbox" id="pe" ${p.enabled ? 'checked' : ''}> shown when choosing a game</label></div>`,
    [{ label: 'Cancel', value: null }, { label: 'Save', cls: 'primary', check: (m) => $('#pn', m).value.trim() && $('#pp', m).value.trim(), value: (m) => ({ id, name: $('#pn', m).value.trim(), prizeName: $('#pp', m).value.trim(), prizeDescription: $('#ppd', m).value.trim(), description: $('#pd', m).value.trim(), descriptionFil: $('#pf', m).value.trim(), enabled: $('#pe', m).checked }) }]);
  if (r) call('bingo', 'updatePattern', { pattern: { ...r, descriptionEdited: r.description !== p.description || r.descriptionFil !== p.descriptionFil || !!p.descriptionEdited } });
}
// Unsaved edits on the Rules tab live here, so re-renders (state broadcasts) and tab switches never lose typing.
const rd = { tie: null, edit: { round: null, mech: null, rem: null } };
const RULE_KEYS = { round: 'round', mech: 'mechanics', rem: 'reminders' };
function ruleDraft(k) {
  const R = BingoRules.rulesOf(S.bingo.config); const items = R[RULE_KEYS[k]].map((x) => ({ ...x }));
  return k === 'round' ? { title: R.roundTitle, desc: R.roundDesc, descFil: R.roundDescFil, items } : { items };
}
function ruleEditor(k, d, opts) {
  const id = (i, f) => `r-${k}-${i}-${f}`;
  const tag = k === 'rem' ? 'ul' : 'ol';
  return `<${tag} class="redit">${d.items.map((x, i) => `<li><div class="rrow"><div class="grow">
      <textarea id="${id(i, 'en')}" rows="2" data-rk="${k}" data-ri="${i}" data-rf="en" placeholder="English">${esc(x.en)}</textarea>
      <input id="${id(i, 'fil')}" class="fil" data-rk="${k}" data-ri="${i}" data-rf="fil" placeholder="Filipino translation" value="${esc(x.fil)}">
      ${k === 'mech' ? `<label class="small"><input type="checkbox" id="${id(i, 'so')}" data-rk="${k}" data-ri="${i}" data-rf="separateOnly" ${x.separateOnly ? 'checked' : ''}> Separate games only (not shown on stage during a continuous round)</label>` : ''}</div>
      <div class="rbtn"><button title="Move up" data-act="ruleMove" data-k="${k}" data-i="${i}" data-d="-1" ${i ? '' : 'disabled'}>↑</button><button title="Move down" data-act="ruleMove" data-k="${k}" data-i="${i}" data-d="1" ${i < d.items.length - 1 ? '' : 'disabled'}>↓</button><button title="Delete" class="danger" data-act="ruleDel" data-k="${k}" data-i="${i}">✕</button></div></div></li>`).join('')}</${tag}>
    <div class="row" style="margin-top:8px"><button data-act="ruleAdd" data-k="${k}">＋ ${opts.add}</button><div class="grow"></div><button data-act="ruleCancel" data-k="${k}">Cancel</button><button class="primary" data-act="ruleSave" data-k="${k}">Save</button></div>`;
}
const editBtn = (k) => `<button data-act="ruleEdit" data-k="${k}">✎ Edit</button>`;
const ruleList = (items, tag) => `<${tag}>${items.map((r) => `<li>${esc(r.en)}${r.fil ? `<div class="small mute"><i>${esc(r.fil)}</i></div>` : ''}</li>`).join('') || '<li class="mute">(none)</li>'}</${tag}>`;
function renderRules(el) {
  const b = S.bingo;
  const cont = BingoRules.isContinuous(b);
  const R = BingoRules.rulesOf(b.config); const E = rd.edit;
  const tie = rd.tie != null ? rd.tie : b.config.tieRule;
  el.innerHTML = `<div style="max-width:980px;display:flex;flex-direction:column;gap:14px"><div class="card"><h3>Event format</h3>
    <label class="row" style="color:var(--text)"><input type="radio" name="fmt" id="fmt-c" data-fmt="CONTINUOUS" ${cont ? 'checked' : ''}> <b>One continuous round</b> — all patterns count, the round ends on the first verified Full Blackout, each player gets one prize (their highest)</label>
    <label class="row" style="color:var(--text);margin-top:6px"><input type="radio" name="fmt" id="fmt-s" data-fmt="SEPARATE" ${cont ? '' : 'checked'}> Separate games, one pattern per game</label></div>
    <div class="card"><h3>Display options</h3>
    <label class="row" style="color:var(--text)"><input type="checkbox" id="showfil" ${b.config.showFilipino ? 'checked' : ''}> Show Filipino text on the stage screen</label></div>
    <div class="card"><h3>Tie-breaking rule (announce before the first game)</h3><textarea id="tie" rows="3">${esc(tie)}</textarea><div class="row" style="margin-top:8px"><button class="primary" data-act="saveTie">Save rule</button><button data-bingo="stageView" data-args='{"view":"RULES"}'>Show rules on stage</button><span id="tiehint" class="small" style="color:var(--gold)">${rd.tie != null && rd.tie !== b.config.tieRule ? 'Unsaved changes' : ''}</span></div></div>
    <div class="card">${E.round ? `<h3>Continuous round — editing</h3>
        <label class="small">Section title</label><input id="r-round-title" data-rk="round" data-rf="title" style="width:100%" value="${esc(E.round.title)}">
        <label class="small">Description</label><textarea id="r-round-desc" rows="2" data-rk="round" data-rf="desc">${esc(E.round.desc)}</textarea>
        <input id="r-round-descfil" class="fil" data-rk="round" data-rf="descFil" style="width:100%" placeholder="Filipino translation" value="${esc(E.round.descFil)}">
        ${ruleEditor('round', E.round, { add: 'Add rule' })}`
      : `<div class="row"><h3 class="grow" style="margin:0">${esc(R.roundTitle)}</h3>${editBtn('round')}</div>${cont ? '' : '<div class="small mute">Used when the event format is “One continuous round”.</div>'}
        ${R.roundDesc ? `<p style="margin:8px 0 0">${esc(R.roundDesc)}${R.roundDescFil ? `<span class="small mute" style="display:block"><i>${esc(R.roundDescFil)}</i></span>` : ''}</p>` : ''}${ruleList(R.round, 'ol')}`}</div>
    <div class="card">${E.mech ? `<h3>Mechanics — editing</h3>${ruleEditor('mech', E.mech, { add: 'Add mechanic' })}` : `<div class="row"><h3 class="grow" style="margin:0">Mechanics</h3>${editBtn('mech')}</div>${ruleList(R.mechanics, 'ol')}`}
      ${E.rem ? `<h3>Reminders — editing</h3>${ruleEditor('rem', E.rem, { add: 'Add reminder' })}` : `<div class="row"><h3 class="grow" style="margin:0">Reminders</h3>${editBtn('rem')}</div>${ruleList(R.reminders, 'ul')}`}</div>
    <div><button data-act="resetRules">Restore the default rule texts…</button></div></div>`;
}
function renderBingoHistory(el) {
  const h = [...S.bingo.history].reverse();
  el.innerHTML = `<h2>Game history</h2>${h.map((r) => `<div class="card" style="margin-bottom:10px"><div class="row"><b class="grow">Game ${r.gameNumber} · ${esc(r.patternName)}</b><span class="mute small">${r.startedAt ? Fmt.dateTime(r.startedAt) : ''} – ${Fmt.clock(r.endedAt)}</span></div>
    <div style="color:var(--gold)">🎁 ${esc(r.prizeName)}</div><div>🏆 ${r.winners.length ? r.winners.map((w) => esc(w.name)).join(', ') : '<span class="mute">no winner</span>'}${r.callsBeforeWin ? ` <span class="mute">· won on call #${r.callsBeforeWin}</span>` : ''}</div>
    ${r.awards && r.awards.length ? `<table style="margin-top:6px"><tbody>${r.awards.map((a) => `<tr><td><b>${esc(a.player)}</b></td><td>${esc(a.patternName)}</td><td style="color:var(--gold)">🎁 ${esc(a.prizeName)}</td></tr>`).join('')}</tbody></table>` : ''}
    <div class="chips" style="margin-top:6px">${r.called.map((n) => `<span class="chip">${BingoRules.label(n)}</span>`).join('')}</div></div>`).join('') || '<p class="mute">No games finished yet.</p>'}`;
}

// ------------------------------------------------------------------ actions
const actions = {
  'app.import': () => importDialog(), 'app.importFiles': () => importPick('openFiles'), 'app.importFolder': () => importPick('openFolder'),
  dismissImport: () => { if (S.library.importing) S.library.importing.dismissed = true; renderImport(); },
  pick: (d) => playNow(Number(d.id), d.qid ? Number(d.qid) : null),
  clearQueue: async () => { if (await confirmBox('Clear the DJ queue?', 'Remove every item from the DJ queue? (The library is not changed.)', 'Clear')) call('player', 'clearQueue'); },
  exportHistory: async () => { const f = await call('app', 'exportHistory'); if (f) toast('Saved ' + f); },
  clearHistory: async () => { if (await confirmBox('Clear playback history?', 'This removes the history list. Played statuses are not changed.', 'Clear')) call('lib', 'clearHistory'); },
  resetAll: async () => { if (await confirmBox('Reset everything to UNPLAYED?', 'Every item becomes unplayed again (you can UNDO right after).', 'Reset all')) call('lib', 'resetAll'); },
  resetCat: async (d) => { if (await confirmBox('Reset category?', `Mark every item in “${catName(Number(d.id))}” as unplayed?`, 'Reset')) call('lib', 'resetCategory', { id: Number(d.id) }); },
  addCat: async () => { const n = await promptBox('New category', 'Name'); if (n) call('lib', 'addCategory', { name: n }); },
  renameCat: async (d) => { const n = await promptBox('Rename category', 'Name', catName(Number(d.id))); if (n) call('lib', 'renameCategory', { id: Number(d.id), name: n }); },
  delCat: async (d) => { if (await confirmBox('Delete category?', `Delete “${catName(Number(d.id))}”? Its items become Uncategorized (they are not deleted).`, 'Delete')) call('lib', 'deleteCategory', { id: Number(d.id) }); },
  bulk: async (d) => {
    const ids = [...ui.sel];
    if (d.op === 'all') { filtered().forEach((s) => ui.sel.add(s.id)); return renderGrid(); }
    if (d.op === 'none') { ui.sel.clear(); return renderGrid(); }
    if (d.op === 'queue') { await addToQueue(ids); }
    if (d.op === 'played' || d.op === 'unplayed') call('lib', 'setPlayed', { ids, played: d.op === 'played' });
    if (d.op === 'delete') return deleteSongs(ids);
    if (d.op === 'category') {
      const r = await modal('Set category', `<select id="bc" style="width:100%"><option value="">Uncategorized</option>${S.library.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>`,
        [{ label: 'Cancel', value: null }, { label: 'Apply', cls: 'primary', value: (m) => ({ v: $('#bc', m).value }) }]);
      if (r) call('lib', 'setCategory', { ids, categoryId: r.v ? Number(r.v) : null });
    }
  },
  editPattern: (d) => editPattern(d.id),
  restorePatterns: async () => { if (await confirmBox('Restore default patterns?', 'All pattern names and prizes go back to the placeholders ("Prize 1"…).', 'Restore')) call('bingo', 'restoreDefaults'); },
  saveTie: async () => {
    const v = ($('#tie') || {}).value; if (v == null) return;
    const r = await call('bingo', 'setConfig', { config: { tieRule: v.trim() }, message: 'Tie-breaking rule saved' });
    if (r && r.ok) { rd.tie = null; renderMain(); }
  },
  ruleEdit: (d) => { rd.edit[d.k] = ruleDraft(d.k); renderMain(); const f = $(`#r-${d.k}-0-en`) || $('#r-round-title'); if (f) f.focus(); },
  ruleCancel: (d) => { rd.edit[d.k] = null; renderMain(); },
  ruleAdd: (d) => { const e = rd.edit[d.k]; e.items.push({ en: '', fil: '', ...(d.k === 'mech' ? { separateOnly: false } : {}) }); renderMain(); const f = $(`#r-${d.k}-${e.items.length - 1}-en`); if (f) f.focus(); },
  ruleDel: (d) => { rd.edit[d.k].items.splice(Number(d.i), 1); renderMain(); },
  ruleMove: (d) => { const it = rd.edit[d.k].items; const i = Number(d.i), j = i + Number(d.d); if (j < 0 || j >= it.length) return; [it[i], it[j]] = [it[j], it[i]]; renderMain(); },
  ruleSave: async (d) => {
    const e = rd.edit[d.k]; const rules = { [RULE_KEYS[d.k]]: e.items };
    if (d.k === 'round') Object.assign(rules, { roundTitle: e.title.trim() || 'One continuous round', roundDesc: e.desc.trim(), roundDescFil: e.descFil.trim() });
    const r = await call('bingo', 'setRules', { rules, message: { round: 'Continuous round saved', mech: 'Mechanics saved', rem: 'Reminders saved' }[d.k] });
    if (r && r.ok) { rd.edit[d.k] = null; renderMain(); }
  },
  resetRules: async () => {
    if (!(await confirmBox('Restore default rules?', 'The continuous-round text, all mechanics and all reminders go back to the original wording. Your tie-breaking rule, format and display options are kept.', 'Restore'))) return;
    rd.edit = { round: null, mech: null, rem: null }; await call('bingo', 'resetRules');
  },
  callPicked: () => { if (ui.picked) callNumber(ui.picked); },
  declare: async () => {
    const r = await modal('Declare winner', `<div id="wn"><input class="wname" placeholder="Winner's name" style="width:100%;margin-bottom:6px"></div><button type="button" id="addw">＋ Add another winner (same call)</button>`,
      [{ label: 'Cancel', value: null }, { label: 'DECLARE', cls: 'gold', check: (m) => [...m.querySelectorAll('.wname')].some((x) => x.value.trim()), value: (m) => [...m.querySelectorAll('.wname')].map((x) => x.value.trim()).filter(Boolean) }]);
    if (r) call('bingo', 'declare', { names: r });
  },
  endGame: async () => { const g = S.bingo.current; if (await confirmBox(g.continuous ? 'End round & save?' : 'End game & save?', g.continuous ? `Save Round ${g.gameNumber} with ${(g.awards || []).length} prize(s) assigned? No more prizes can be assigned afterwards.` : `End Game ${g.gameNumber} and save it to history${g.winners.length ? '' : ' with no winner'}?`, 'Save', 'primary')) call('bingo', 'end'); },
  resetGame: async () => { if (await confirmBox('Reset this game?', 'All called numbers for this game are cleared. The game number and pattern stay.', 'Reset game')) call('bingo', 'resetGame'); },
  resetEvent: async () => {
    const r = await modal('Reset entire event?', `<p>This clears every game and the game history, and the next game becomes Game 1. Patterns and prizes are kept.</p><label>Type RESET to confirm</label><input id="rs" style="width:100%">`,
      [{ label: 'Cancel', value: null }, { label: 'Reset event', cls: 'danger', check: (m) => $('#rs', m).value.trim().toUpperCase() === 'RESET', value: true }]);
    if (r) call('bingo', 'resetEvent');
  },
  cardCheck: () => cardCheck(),
  removePrize: async (d) => { const a = (S.bingo.current.awards || []).find((x) => x.id === d.id); if (a && await confirmBox('Remove prize?', `Remove ${a.player}'s prize (${a.patternName})? Use this only to correct a mistake.`, 'Remove')) call('bingo', 'removePrize', { id: d.id }); },
  checkCard: async () => {
    const r = await modal('Check a card', `<p class="small mute">Type the numbers on the player's winning line (any separator). The app lists numbers that were NOT called.</p><input id="cn" style="width:100%" placeholder="e.g. 4 19 33 52 70">`,
      [{ label: 'Close', value: null }, { label: 'Check', cls: 'primary', value: (m) => $('#cn', m).value }]);
    if (!r) return;
    const nums = (r.match(/\d+/g) || []).map(Number);
    const res = await call('bingo', 'check', { numbers: nums });
    const x = res.result;
    await modal(x.missing.length ? '✗ Not valid' : '✓ All numbers were called', `<p>Called: ${x.called.map((n) => BingoRules.label(n)).join(', ') || '—'}</p>${x.missing.length ? `<p style="color:#ff8a80;font-weight:700">NOT called: ${x.missing.map((n) => BingoRules.label(n)).join(', ')}</p>` : '<p>Also check that the numbers form the required pattern on the card.</p>'}`, [{ label: 'OK', value: true, cls: 'primary' }]);
  },
};
document.addEventListener('click', (e) => {
  if (e.target.id === 'addw') { const i = document.createElement('input'); i.className = 'wname'; i.placeholder = "Another winner's name"; i.style.cssText = 'width:100%;margin-bottom:6px'; $('#wn').appendChild(i); i.focus(); }
});

async function importPick(kind) { const paths = await call('app', kind); if (paths && paths.length) startImport(paths); }
async function importDialog() {
  const r = await modal('Import music & videos', `<p>Supported: MP3, WAV, M4A, AAC, FLAC, OGG, MP4, MKV. Files are <b>copied</b> into the app; your originals are never changed. Duplicates are skipped automatically.</p>
    <label>Put the new items in category</label><select id="ic" style="width:100%;margin-top:6px"><option value="">Automatic (Christmas songs detected, others uncategorized)</option>${S.library.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
    <p class="small mute">Tip: you can also drag files or whole folders onto this window.</p>`, [{ label: 'Cancel', value: null }, { label: 'Choose a folder…', value: (m) => ({ kind: 'openFolder', cat: $('#ic', m).value }) }, { label: 'Choose files…', cls: 'primary', value: (m) => ({ kind: 'openFiles', cat: $('#ic', m).value }) }]);
  if (!r) return;
  const paths = await call('app', r.kind); if (paths && paths.length) startImport(paths, r.cat ? Number(r.cat) : null);
}
async function startImport(paths, categoryId) {
  ui.mediaTab = 'library'; S.app.section = 'MEDIA'; call('app', 'section', { section: 'MEDIA' }); renderMain();
  const res = await call('lib', 'import', { paths, categoryId: categoryId ?? null });
  if (res && res.error) toast(res.error, { error: true });
  else if (res) toast(`Import finished: ${res.imported} imported, ${res.duplicates} duplicates skipped${res.failures.length ? `, ${res.failures.length} failed` : ''}`);
}

// ------------------------------------------------------------------ video thumbnails (first frame ~10% in)
const thumbJobs = []; const thumbTried = new Set(); let thumbBusy = false;
function queueThumbs() { S.library.songs.forEach((s) => { if (s.isVideo && !s.thumbUrl && s.available && !thumbTried.has(s.id)) { thumbTried.add(s.id); thumbJobs.push({ id: s.id }); } }); runThumbs(); }
function runThumbs() {
  if (thumbBusy || !thumbJobs.length) return;
  const job = thumbJobs.shift(); const s = song(job.id); if (!s) return runThumbs();
  thumbBusy = true; const v = $('#thumbgen');
  const done = () => { thumbBusy = false; v.onloadedmetadata = v.onseeked = v.onerror = null; v.removeAttribute('src'); v.load(); setTimeout(runThumbs, 50); };
  const timer = setTimeout(done, 15000);
  v.onerror = () => { clearTimeout(timer); done(); };
  v.onloadedmetadata = () => { if (!v.videoWidth) { clearTimeout(timer); call('lib', 'audioOnly', { id: s.id }); done(); return; } v.currentTime = Math.min(Math.max(1, v.duration * (job.at || 0.1)), Math.max(0, v.duration - 0.5)); };
  v.onseeked = () => {
    clearTimeout(timer);
    try {
      const c = document.createElement('canvas'); const w = 480, h = Math.round(480 * (v.videoHeight / v.videoWidth || 9 / 16));
      c.width = w; c.height = h; c.getContext('2d').drawImage(v, 0, 0, w, h);
      call('lib', 'saveThumb', { id: s.id, dataUrl: c.toDataURL('image/jpeg', 0.82) });
    } catch (e) { console.warn(e); }
    done();
  };
  v.src = s.url;
}

// ------------------------------------------------------------------ events
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-sec],[data-tab],[data-act],[data-bingo],[data-num],[data-song]'); if (!t) return;
  if (t.dataset.sec) { S.app.section = t.dataset.sec; call('app', 'section', { section: t.dataset.sec }); renderAll(); return; }
  if (t.dataset.tab) { if (S.app.section === 'MEDIA') ui.mediaTab = t.dataset.tab; else ui.bingoTab = t.dataset.tab; saveUi(); renderMain(); return; }
  if (t.dataset.num) {
    const n = Number(t.dataset.num); const g = S.bingo.current;
    if (g && g.called.includes(n)) { toast(`${BingoRules.label(n)} was already called (call #${g.called.indexOf(n) + 1}). Not called again.`, { error: true }); return; }
    if (!g || g.status !== 'RUNNING') { toast(!g || g.status === 'ENDED' ? 'Choose a pattern and start a game first' : g.status === 'READY' ? 'Press START GAME first' : 'Game is paused — press RESUME to continue calling', { error: true }); return; }
    ui.picked = ui.picked === n ? null : n; renderMain(); return;
  }
  if (t.dataset.bingo) {
    const args = t.dataset.args ? JSON.parse(t.dataset.args) : {};
    call('bingo', t.dataset.bingo, args).then((r) => { if (r && !r.ok && r.message) toast(r.message, { error: true }); });
    return;
  }
  if (t.dataset.song) {
    const id = Number(t.dataset.song);
    if (e.ctrlKey || e.metaKey) { ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); ui.lastClickId = id; renderGrid(); return; }
    if (e.shiftKey && ui.lastClickId != null) { const ids = filtered().map((s) => s.id); const a = ids.indexOf(ui.lastClickId), b = ids.indexOf(id); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => ui.sel.add(x)); renderGrid(); return; }
    if (ui.sel.size) { ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); renderGrid(); return; }
    ui.lastClickId = id;
    clearTimeout(t._clk); t._clk = setTimeout(() => { if (e.detail === 1) { editingId = id; songMenu(id); } }, 220);
    return;
  }
  const act = t.dataset.act;
  if (actions[act]) return actions[act](t.dataset);
  const [area, a] = act.split('.');
  if (act === 'app.import') return importDialog();
  const args = t.dataset.args ? JSON.parse(t.dataset.args) : {};
  call(area, a, args);
});
document.addEventListener('dblclick', (e) => { const t = e.target.closest('[data-song]'); if (t) playNow(Number(t.dataset.song)); });
function ruleInput(t) {
  const e = rd.edit[t.dataset.rk]; if (!e) return; const f = t.dataset.rf;
  const v = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.ri != null) e.items[Number(t.dataset.ri)][f] = v; else e[f] = v;
}
document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (e.target.dataset.rk) ruleInput(e.target);
  if (id === 'tie') { rd.tie = e.target.value; const h = $('#tiehint'); if (h) h.textContent = rd.tie !== S.bingo.config.tieRule ? 'Unsaved changes' : ''; }
  if (id === 'search') { ui.search = e.target.value; renderGrid(); }
  if (id === 'seek') e.target.dragging = true;
  if (id === 'vol') call('player', 'volume', { v: e.target.value / 100 });
});
document.addEventListener('change', (e) => {
  const t = e.target, id = t.id;
  if (t.dataset.rk) ruleInput(t);
  if (id === 'seek') { t.dragging = false; call('player', 'seek', { ms: Number(t.value) }); }
  if (id === 'fcat') ui.cat = t.value; if (id === 'fplayed') ui.played = t.value; if (id === 'ftype') ui.type = t.value; if (id === 'fsort') ui.sort = t.value;
  if (['fcat', 'fplayed', 'ftype', 'fsort'].includes(id)) { saveUi(); renderGrid(); }
  if (id === 'stageShows') call('app', 'stageView', { view: t.value });
  if (t.dataset.set) call('player', 'settings', { patch: { [t.dataset.set]: t.checked } });
  if (t.dataset.mode) call('player', 'settings', { patch: { mode: t.dataset.mode } });
  if (id === 'srccat') call('player', 'settings', { patch: { sourceCategoryId: t.value ? Number(t.value) : null } });
  if (id === 'fade') call('player', 'settings', { patch: { fadeSec: Number(t.value) } });
  if (id === 'autoint') call('bingo', 'setConfig', { config: { autoCallIntervalSec: Number(t.value) }, quiet: true });
  if (t.dataset.fmt) call('bingo', 'setFormat', { format: t.dataset.fmt }).then((r) => { if (r && !r.ok) { toast(r.message, { error: true }); renderMain(); } });
  if (id === 'showfil') call('bingo', 'setConfig', { config: { showFilipino: t.checked }, quiet: true });
});
// library drag-to-arrange (my order)
let dragSong = null;
document.addEventListener('dragstart', (e) => { const t = e.target.closest && e.target.closest('[data-song]'); if (t) { dragSong = Number(t.dataset.song); e.dataTransfer.setData('text/x-song', String(dragSong)); } });
document.addEventListener('dragend', () => { dragSong = null; });

let bingoKeys = '', bingoKeyTimer = null;
document.addEventListener('keydown', (e) => {
  if ($('#modal:not(.hidden)')) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (typing) return;
  if (S.app.section === 'BINGO' && ui.bingoTab === 'coord') {
    if (/^[0-9]$/.test(e.key)) { bingoKeys = (bingoKeys + e.key).slice(-2); clearTimeout(bingoKeyTimer); bingoKeyTimer = setTimeout(() => { bingoKeys = ''; }, 2500); const n = Number(bingoKeys); if (n >= 1 && n <= 75) { ui.picked = n; renderMain(); } e.preventDefault(); return; }
    if (e.key === 'Enter' && ui.picked) { bingoKeys = ''; callNumber(ui.picked); e.preventDefault(); return; }
    return;
  }
  if (e.code === 'Space') { e.preventDefault(); call('player', 'toggle'); }
  if (e.ctrlKey && e.key === 'ArrowRight') call('player', 'next');
  if (e.ctrlKey && e.key === 'ArrowLeft') call('player', 'previous');
});

// drag & drop import (files from Explorer)
let dragDepth = 0;
const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (!isFiles(e)) return; dragDepth++; $('#drop').classList.remove('hidden'); });
window.addEventListener('dragleave', (e) => { if (!isFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
window.addEventListener('dragover', (e) => { if (isFiles(e) || dragSong != null) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (dragSong != null) {
    const t = e.target.closest('[data-song]'); if (!t) return;
    const target = Number(t.dataset.song); if (target === dragSong) return;
    const ids = [...S.library.songs].sort((a, b) => a.order - b.order).map((s) => s.id);
    ids.splice(ids.indexOf(dragSong), 1); ids.splice(ids.indexOf(target) + (e.offsetX > t.offsetWidth / 2 ? 1 : 0), 0, dragSong);
    call('lib', 'reorder', { ids }); return;
  }
  dragDepth = 0; $('#drop').classList.add('hidden');
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length) startImport(paths);
});

// ------------------------------------------------------------------ state from main
function renderAll() { renderTop(); renderMain(); renderBar(); }
api.on('library', (l) => { const imp = S.library.importing; S.library = l; if (imp && l.importing && imp.dismissed && l.importing.finished) l.importing.dismissed = true; if (S.app.section !== 'BINGO') { renderMain(); renderBar(); } queueThumbs(); });
api.on('import', (p) => { S.library.importing = p; renderImport(); });
api.on('player', (p) => { S.player = p; renderBar(); if (S.app.section === 'MEDIA') renderMain(); if (!p.current) ui.preview = null; });
api.on('status', updateStatus);
api.on('toast', (t) => toast(t.message, { batch: t.batch }));
api.on('bingo', (b) => { S.bingo = b; if (S.app.section !== 'MEDIA') renderMain(); });
api.on('bingoMessage', (m) => toast(m.message, { error: !m.ok }));
api.on('app', (a) => { S.app = a; renderTop(); });
api.on('stageInfo', (si) => { S.stageInfo = si; renderTop(); if (S.app.section !== 'MENU') renderMain(); });
api.on('preview', (url) => { ui.preview = url; const a = $('#djart'); if (a) { a.style.backgroundImage = `url('${url}')`; a.style.backgroundSize = 'contain'; a.textContent = ''; } });
api.invoke('app', 'state').then((st) => { S = { ...S, ...st }; renderAll(); queueThumbs(); });
