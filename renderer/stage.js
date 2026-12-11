'use strict';
/* Stage / projector window: hosts the one <video> element that plays ALL media (audio and video), and draws the audience screens. */
const el = document.getElementById('media');
const view = document.getElementById('view');
let S = { app: { section: 'MENU', stageShows: 'AUTO' }, bingo: null, player: null, library: null };
let loadedSongId = null, fadeTimer = null, targetVolume = 0.85, lastBall = null, previewTimer = null;

// ------------------------------------------------------------------ media element
function rampTo(vol, ms, done) {
  clearInterval(fadeTimer);
  if (!ms) { el.volume = vol; if (done) done(); return; }
  const from = el.volume, t0 = performance.now();
  fadeTimer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    el.volume = Math.max(0, Math.min(1, from + (vol - from) * k));
    if (k >= 1) { clearInterval(fadeTimer); if (done) done(); }
  }, 30);
}
function report() { api.report('status', { playing: !el.paused && !el.ended && loadedSongId != null, positionMs: Math.round((el.currentTime || 0) * 1000), durationMs: Math.round((el.duration || 0) * 1000) || 0 }); }
async function safePlay() { try { await el.play(); } catch (e) { if (e.name !== 'AbortError') api.report('error', e.message || 'Playback failed'); } }

api.on('stage:media', (m) => {
  switch (m.cmd) {
    case 'load':
      clearInterval(fadeTimer);
      loadedSongId = m.songId; targetVolume = m.volume;
      el.src = m.url; el.currentTime = (m.startMs || 0) / 1000;
      el.volume = m.autoplay && m.fadeMs ? 0 : targetVolume;
      if (m.autoplay) safePlay().then(() => rampTo(targetVolume, m.fadeMs));
      render(); break;
    case 'play':
      if (!loadedSongId) return;
      el.volume = m.fadeMs ? 0 : targetVolume; safePlay().then(() => rampTo(targetVolume, m.fadeMs)); break;
    case 'pause': rampTo(0, m.fadeMs, () => { el.pause(); el.volume = targetVolume; report(); }); break;
    case 'stop': rampTo(0, m.fadeMs, () => { el.pause(); el.currentTime = 0; el.volume = targetVolume; report(); }); break;
    case 'seek': el.currentTime = (m.ms || 0) / 1000; report(); break;
    case 'volume': targetVolume = m.volume; clearInterval(fadeTimer); el.volume = targetVolume; break;
    case 'unload': clearInterval(fadeTimer); el.pause(); el.removeAttribute('src'); el.load(); loadedSongId = null; report(); render(); break;
  }
});
el.addEventListener('ended', () => api.report('ended'));
el.addEventListener('error', () => {
  if (!loadedSongId) return;
  const code = el.error && el.error.code;
  api.report('error', code === 4 ? 'the file format or codec is not supported' : code === 3 ? 'the file is damaged (decode error)' : 'the file could not be read');
});
['play', 'pause', 'seeked', 'loadedmetadata'].forEach((ev) => el.addEventListener(ev, () => { report(); render(); }));
setInterval(() => { if (loadedSongId) report(); }, 250);

// Small live preview for the DJ's control window while a video plays.
const pc = document.createElement('canvas'); pc.width = 384; pc.height = 216; const pctx = pc.getContext('2d');
setInterval(() => {
  if (!loadedSongId || !el.videoWidth || el.paused) return;
  const r = Math.min(pc.width / el.videoWidth, pc.height / el.videoHeight), w = el.videoWidth * r, h = el.videoHeight * r;
  pctx.fillStyle = '#000'; pctx.fillRect(0, 0, pc.width, pc.height); pctx.drawImage(el, (pc.width - w) / 2, (pc.height - h) / 2, w, h);
  api.report('preview', pc.toDataURL('image/jpeg', 0.6));
}, 500);

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'F11') { e.preventDefault(); api.report('key', e.key); } });

// ------------------------------------------------------------------ screens
const esc = Fmt.esc;
function decide() {
  const shows = S.app.stageShows || 'AUTO';
  if (shows === 'BINGO') return 'BINGO';
  if (shows === 'MEDIA') return 'MEDIA';
  if (shows === 'IDLE') return 'IDLE';
  return S.app.section === 'BINGO' ? 'BINGO' : 'MEDIA';
}
function currentSong() { return S.player && S.player.current ? S.player.current.song : null; }

/* 5×5 illustration: gold = part of the pattern, dark green = not; the FREE centre keeps its own mark (★ when it is part of the shape). */
function mini(kind, cls) {
  const on = new Set(BingoRules.display(kind));
  return `<div class="mini ${cls || ''}">${Array.from({ length: 25 }, (_, i) => `<i class="${on.has(i) ? 'on' : ''} ${i === BingoRules.FREE ? 'free' : ''}"></i>`).join('')}</div>`;
}
function confetti() {
  const colors = ['#f4c542', '#c62828', '#2e7d32', '#fff', '#64b5f6'];
  return `<div class="confetti">${Array.from({ length: 70 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % 5]};animation-duration:${3 + (i % 7) * 0.6}s;animation-delay:-${(i % 11) * 0.5}s"></i>`).join('')}</div>`;
}

function bingoHtml() {
  const b = S.bingo; if (!b) return '';
  const g = b.current; const fil = b.config.showFilipino;
  if (b.stageView === 'PATTERNS') return patternsHtml(b);
  if (b.stageView === 'WINNERS') return winnersHtml(b);
  if (b.stageView === 'RULES') {
    const cont = BingoRules.isContinuous(b); const R = BingoRules.rulesOf(b.config);
    const list = BingoRules.stageRules(b.config, cont);
    const head = cont ? `<div class="rhead"><b>${esc(R.roundTitle)}</b>${R.roundDesc ? ` · ${esc(R.roundDesc)}` : ''}${fil && R.roundDescFil ? `<span class="fil">${esc(R.roundDescFil)}</span>` : ''}</div>` : '';
    const rem = R.reminders.length ? `<ul class="rem">${R.reminders.map((r) => `<li>${esc(r.en)}${fil && r.fil ? `<span class="fil">${esc(r.fil)}</span>` : ''}</li>`).join('')}</ul>` : '';
    return `<div class="bg"></div><div class="list rl"><h1>HOW TO PLAY${fil ? ' · PAANO MAGLARO' : ''}</h1>${head}<ol class="rules">${list.map((r) => `<li>${esc(r.en)}${fil && r.fil ? `<span class="fil">${esc(r.fil)}</span>` : ''}</li>`).join('')}</ol>
      ${rem}${b.config.tieRule ? `<div class="tie">⚖ ${esc(b.config.tieRule)}</div>` : ''}</div>`;
  }
  const latest = BingoRules.latest(g);
  const called = new Set(g ? g.called : []);
  const status = !g ? 'WAITING' : g.status === 'READY' ? 'GET READY' : g.status === 'RUNNING' ? 'NOW CALLING' : g.status === 'PAUSED' ? 'PAUSED' : 'GAME OVER';
  let html = `<div class="bg"></div><div class="snow"></div><div class="stage">
    <div class="hdr"><div class="brand">🎄 PHASES CHRISTMAS PARTY</div>
      <div class="game">${g && g.continuous ? `ONE CONTINUOUS ROUND · ALL PATTERNS<small>🎁 Grand Prize ${esc(g.prizeName)} · the first verified Full Blackout ends the round</small>`
        : g ? `GAME ${g.gameNumber} · ${esc(g.patternName)}<small>🎁 ${esc(g.prizeName)}${g.prizeDescription ? ' — ' + esc(g.prizeDescription) : ''}</small>` : 'BINGO BLACKOUT'}</div>
      <div class="status ${g ? g.status : ''}">${status}</div></div>
    <div class="main"><div class="left">
      <div class="ball ${latest ? '' : 'empty'} ${latest && latest !== lastBall ? 'pop' : ''}">${latest ? `<div class="l">${BingoRules.letter(latest)}</div><div class="n">${latest}</div>` : '<div class="n">BINGO!</div>'}</div>
      <div class="prevlbl">PREVIOUS NUMBERS</div><div class="prev">${BingoRules.previous5(g).map((n) => `<div>${BingoRules.letter(n)}${n}</div>`).join('') || '<div>–</div>'}</div>
      <div class="count">${g ? g.called.length : 0} of 75 numbers called</div>
      ${g && g.continuous ? `<div class="pat">${mini('BLACKOUT')}<div><div class="t">Every pattern counts</div><div class="p">Ends on FULL BLACKOUT</div>${fil ? '<div class="f">Isang premyo lang bawat manlalaro.</div>' : '<div class="f">One prize per player.</div>'}</div></div>`
        : g ? `<div class="pat">${mini(g.patternKind)}<div><div class="t">${esc(g.patternName)}</div>${fil ? `<div class="f">${esc((b.config.patterns.find((p) => p.id === g.patternId) || {}).descriptionFil || '')}</div>` : ''}</div></div>` : ''}
    </div><div class="board">${[0, 1, 2, 3, 4].map((c) => `<div class="row"><div class="L">${BingoRules.LETTERS[c]}</div>${BingoRules.column(c).map((n) => `<div class="cell ${called.has(n) ? 'on' : ''} ${n === latest ? 'last' : ''}">${n}</div>`).join('')}</div>`).join('')}</div></div></div>`;
  lastBall = latest;
  if (b.announcement) {
    const a = b.announcement;
    html += `<div class="overlay">${confetti()}<h1>${a.blackout ? '🎉 FULL BLACKOUT! 🎉' : '🎉 BINGO! 🎉'}</h1><h2>${a.blackout ? 'GRAND PRIZE WINNER' + (a.names.length > 1 ? 'S' : '') : a.names.length > 1 ? 'WE HAVE WINNERS!' : 'WE HAVE A WINNER!'}</h2>
      <div class="names">${a.names.map(esc).join('<br>')}</div><div class="prize">🎁 ${esc(a.prizeName)}${a.prizeDescription ? ' — ' + esc(a.prizeDescription) : ''}</div>
      <div class="sub">Game ${a.gameNumber} · ${esc(a.patternName)}${fil ? ' · Binabati namin kayo!' : ''}</div></div>`;
  } else if (g && g.checkingCard) {
    html += `<div class="overlay"><h1>BINGO?</h1><h2>Please wait — checking a BINGO card</h2>${fil ? '<div class="sub">Sandali lang po — sinusuri ang card.</div>' : ''}</div>`;
  }
  return html;
}

/* The patterns board: the original card style, sorted by prize, sized so all patterns fit one 16:9 projector screen. */
function patternsHtml(b) {
  const g = b.current; const fil = b.config.showFilipino;
  const list = b.config.patterns.filter((p) => p.enabled);
  const card = (p) => `<div class="c ${g && g.status !== 'ENDED' && (g.continuous ? p.id === 'b' : g.patternId === p.id) ? 'cur' : ''}">${mini(p.kind)}
    <div class="ct"><div class="t">${esc(p.name)}</div><div class="p">🎁 ${esc(p.prizeName)}${p.prizeDescription ? ' — ' + esc(p.prizeDescription) : ''}</div>
    <div class="f">${esc(p.description)}</div>${fil ? `<div class="f i">${esc(p.descriptionFil)}</div>` : ''}</div></div>`;
  // One block, highest prize first (equal prizes together, standard order).
  const groups = [{ k: 'ALL', label: 'Highest prize first', items: BingoRules.byPrize(list) }];
  // Pack the groups into rows of 4 columns (e.g. Special + Grand prize share the last row). Every card gets the same size.
  const COLS = 4; const rows = []; let row = null;
  for (const x of groups) {
    const span = Math.min(COLS, x.items.length);
    if (!row || row.used + span > COLS) { row = { used: 0, secs: [] }; rows.push(row); }
    row.used += span; row.secs.push({ ...x, span, cardRows: Math.ceil(x.items.length / span) });
  }
  const body = rows.map((r) => { const n = Math.max(...r.secs.map((x) => x.cardRows));
    return `<div class="prow" style="flex:${n} ${n} var(--lab)">${r.secs.map((x) => `<section style="grid-column:span ${x.span}"><div class="glabel">${esc(x.label.toUpperCase())}</div>
      <div class="cards" style="grid-template-columns:repeat(${x.span},minmax(0,1fr));grid-template-rows:repeat(${n},minmax(0,1fr))">${x.items.map(card).join('')}</div></section>`).join('')}</div>`; }).join('');
  return `<div class="bg"></div><div class="snow"></div><div class="list pl"><h1>BINGO PATTERNS &amp; PRIZES</h1>
    ${BingoRules.isContinuous(b) ? `<div class="sub2">One continuous round · ends on the first verified Full Blackout · one prize per player (the highest)${fil ? ' · <i>Isang premyo lang bawat manlalaro</i>' : ''}</div>` : ''}
    <div class="pgrid">${body}</div></div>`;
}
function winnersHtml(b) {
  const g = b.current; const awards = (g && g.awards) || [];
  const order = new Map(b.config.patterns.map((p, i) => [p.id, i]));
  const sorted = [...awards].sort((x, y) => (BingoRules.prizeValue(y.prizeName) ?? -1) - (BingoRules.prizeValue(x.prizeName) ?? -1) || (order.get(y.patternId) - order.get(x.patternId)));
  return `<div class="bg"></div><div class="snow"></div><div class="list"><h1>🏆 PRIZE WINNERS</h1><div class="wlist">${sorted.map((a) => `<div class="w"><span class="wn">${esc(a.player)}</span><span class="wp">${esc(a.patternName)}</span><span class="wz">🎁 ${esc(a.prizeName)}</span></div>`).join('') || '<div class="tie">Prizes will appear here as they are assigned.</div>'}</div></div>`;
}

function mediaHtml() {
  const s = currentSong();
  if (s && s.isVideo && loadedSongId === s.id) return '';
  if (!s) return idleHtml();
  const st = S.player.status || {};
  const pct = st.durationMs ? Math.min(100, (st.positionMs / st.durationMs) * 100) : 0;
  return `<div class="bg"></div><div class="snow"></div><div class="np"><div class="art" style="${s.thumbUrl ? `background-image:url('${s.thumbUrl}')` : ''}">${s.thumbUrl ? '' : '♪'}</div>
    <div class="txt"><div class="k">${st.playing ? 'NOW PLAYING' : 'PAUSED'}</div><div class="t">${esc(s.title)}</div><div class="a">${esc(s.artist || '')}</div><div class="bar"><i id="npbar" style="width:${pct}%"></i></div></div></div>`;
}
function idleHtml() {
  return `<div class="bg"></div><div class="snow"></div><div class="idle"><div class="k">PHASES ELECTRICAL CONTRACTOR CORPORATION</div><div class="t">🎄 Merry Christmas! 🎄</div><div class="s">Company Christmas Party</div></div>`;
}

let lastHtml = '';
function render() {
  const mode = decide();
  const s = currentSong();
  const showVideo = mode === 'MEDIA' && s && s.isVideo && loadedSongId === s.id;
  el.classList.toggle('show', !!showVideo);
  const html = mode === 'BINGO' ? bingoHtml() : mode === 'IDLE' ? idleHtml() : mediaHtml();
  view.classList.toggle('passthrough', !!showVideo);
  if (html !== lastHtml) { view.innerHTML = html; lastHtml = html; fitRules(); }
}

api.on('app', (a) => { S.app = a; render(); });
api.on('bingo', (b) => { S.bingo = b; render(); });
api.on('player', (p) => { S.player = p; render(); });
api.on('status', (st) => { if (S.player) { const was = S.player.status && S.player.status.playing; S.player.status = st; if (was !== st.playing) render(); const bar = document.getElementById('npbar'); if (bar && st.durationMs) bar.style.width = Math.min(100, st.positionMs / st.durationMs * 100) + '%'; } });
api.invoke('app', 'state').then((st) => { S = { ...S, ...st }; render(); api.report('ready'); });

/** The organiser can add any number of rules: shrink the rules page's text until everything fits on screen. */
function fitRules() {
  const l = document.querySelector('.list.rl'); if (!l) return;
  let k = 1; l.style.setProperty('--rs', k);
  while (k > 0.45 && l.scrollHeight > l.clientHeight + 1) { k -= 0.04; l.style.setProperty('--rs', k.toFixed(2)); }
}
window.addEventListener('resize', fitRules);
