'use strict';
/* Bingo Blackout – Results & analytics and Export results (PHASES CHRISTMAS APP).
   After a round: checks every participating card against the called numbers and the Patterns & prizes list
   (shared/bingoResults.js – same code on Windows and Android), then the Python engine recomputes everything
   independently. Exports: PDF report, Excel workbook, CSV data, and a game file to move a round between PC and phone.
   Uses helpers from control.js: $, esc, call, toast, modal, S, ui, renderMain.
   Attribute names use data-ract / data-rsrc only (data-act/-tab/-sec belong to control.js). */
const Results = (() => {
  const RS = {
    source: null, manual: '', imported: null, data: null, result: null, busy: false, error: null,
    sort: 'count', lookup: '', computedCalls: null, exports: [],
  };
  const peso = (v) => BingoResults.peso(v);
  const pct = (v) => `${Number(v).toFixed(2)}%`;
  const cfg = () => (S.bingo && S.bingo.config.results) || {};
  const STATUS = { PASSED: ['ok', '✓ PASSED', 'All results verified.'], WARNING: ['warn', '⚠ WARNING', 'Results computed, but some items need checking (see Validation).'],
    FAILED: ['bad', '✗ FAILED', 'Results cannot be reliably computed. Nothing here should be used for prizes.'] };

  // ------------------------------------------------------------------ rounds that can be analysed
  function rounds() {
    const b = S.bingo; if (!b) return [];
    const out = [];
    const g = b.current;
    if (g && g.continuous && g.called.length && g.status !== 'ENDED')
      out.push({ key: 'current', label: `Round ${g.gameNumber} – ${BingoRules.roundOver(g) ? 'Blackout declared, assigning prizes' : 'in progress'} (${g.called.length} called)`, round: g, n: g.gameNumber });
    b.history.forEach((h, i) => { if (h.continuous && h.called.length) out.push({ key: 'h' + i, label: `Round ${h.gameNumber} – saved ${Fmt.dateTime(h.endedAt)} (${h.called.length} called)`, round: h, n: h.gameNumber }); });
    out.reverse();
    if (RS.imported) out.unshift({ key: 'imported', label: `Imported game file – ${RS.imported.event && RS.imported.event.roundLabel || ''} (${RS.imported.called.length} called)` });
    out.push({ key: 'manual', label: 'Enter the called numbers by hand…' });
    return out;
  }
  function pickDefaultSource() {
    const list = rounds();
    if (!RS.source || !list.some((r) => r.key === RS.source)) RS.source = list[0] ? list[0].key : 'manual';
  }

  // ------------------------------------------------------------------ inputs
  async function gather() {
    if (RS.source === 'imported') return RS.imported;
    const c = cfg();
    const r = await call('cards', 'run', { cmd: 'results.cards', args: {} });
    if (!r || !r.ok) throw new Error(r ? r.error : 'The Bingo Cards engine did not answer.');
    const proj = r.result;
    let called, awards = [], winners = [], roundLabel, source;
    if (RS.source === 'manual') {
      called = (RS.manual.match(/\d+/g) || []).map(Number);
      roundLabel = 'Round (called numbers entered by hand)'; source = 'Entered by hand in Results & analytics';
    } else {
      const it = rounds().find((x) => x.key === RS.source); if (!it) throw new Error('Choose a round.');
      ({ called } = it.round); awards = it.round.awards || []; winners = it.round.winners || [];
      roundLabel = `Round ${it.n}`; source = it.key === 'current' ? `This app – Round ${it.n} (current)` : `This app – Round ${it.n}, saved ${Fmt.dateTime(it.round.endedAt)}`;
    }
    return BingoResults.gameData({
      event: { name: c.eventName || 'PHASES Christmas Party', roundLabel, source },
      project: { name: proj.name || '(unsaved project)', path: proj.path || '', generatedAt: proj.generatedAt || null },
      rules: proj.rules, cards: proj.cards, called, awards, winners,
      patterns: S.bingo.config.patterns, participating: c.participating || '', budget: c.budget === '' || c.budget == null ? null : Number(c.budget),
      generatedAt: new Date().toLocaleString(),
    });
  }

  async function compute() {
    if (RS.busy) return;
    RS.busy = true; RS.error = null; paint();
    try {
      const data = await gather();
      const local = BingoResults.analyze(data);
      // Second, independent program (Python engine) – adds its check and the final status.
      const v = await call('cards', 'run', { cmd: 'results.verify', args: { data, result: local } });
      if (!v || !v.ok) throw new Error('The independent check could not run: ' + (v ? v.error : 'no answer'));
      RS.data = data; RS.result = v.result;
      const it = rounds().find((x) => x.key === RS.source);
      RS.computedCalls = it && it.round ? it.round.called.length : null;
    } catch (e) { RS.error = e.message; RS.result = null; }
    RS.busy = false; paint();
  }

  // ------------------------------------------------------------------ rendering
  let el = null, tab = null;
  function render(node, t) {
    el = node; tab = t;
    if (el.querySelector(`.rs-root[data-rtab="${t}"]`)) { staleNote(); return; }   // live-game broadcasts: keep the screen
    pickDefaultSource();
    paint();
    if (!RS.result && !RS.busy && !RS.error && RS.source !== 'manual') compute();
  }
  function paint() {
    if (!el || !document.body.contains(el)) return;
    const top = el.scrollTop;
    el.innerHTML = `<div class="rs-root" data-rtab="${tab}">${setupHtml()}${tab === 'rexport' ? exportHtml() : resultsHtml()}</div>`;
    el.scrollTop = top; staleNote();
  }
  function staleNote() {
    const n = el && el.querySelector('#rs-stale'); if (!n) return;
    const it = rounds().find((x) => x.key === RS.source);
    const now = it && it.round ? it.round.called.length : null;
    n.textContent = RS.result && RS.computedCalls != null && now !== RS.computedCalls ? `${now - RS.computedCalls} new number(s) called since these results – press Compute again.` : '';
  }

  function setupHtml() {
    const c = cfg(); const list = rounds();
    const st = typeof Cards !== 'undefined' && Cards.state().st;
    const proj = RS.source === 'imported' && RS.imported ? `${esc(RS.imported.project.name)} · ${RS.imported.cards.length} cards (from the game file)`
      : st ? `${esc(st.name || 'Unsaved project')} · ${st.cardCount} cards` : 'loading…';
    return `<div class="card rs-setup"><div class="row"><h2 class="grow" style="margin:0">${tab === 'rexport' ? 'Export results' : 'Results &amp; analytics'}</h2>
      <button class="primary" data-ract="compute" ${RS.busy ? 'disabled' : ''}>${RS.busy ? 'Computing…' : '↻ Compute results'}</button></div>
      <div class="rs-form">
        <label for="rs-src">Round / called numbers</label><select id="rs-src">${list.map((r) => `<option value="${r.key}" ${RS.source === r.key ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
        ${RS.source === 'manual' ? `<label for="rs-manual">Called numbers, in calling order</label><textarea id="rs-manual" rows="2" placeholder="e.g. 12 47 3 68 …">${esc(RS.manual)}</textarea>` : ''}
        <label>Cards</label><div>${proj} <span class="small mute">– the card project open in Bingo Cards (Generate cards). Open the project whose cards were played.</span></div>
        <label for="rs-part">Participating cards</label><div><input id="rs-part" value="${esc(c.participating || '')}" placeholder="all" style="width:220px" ${RS.source === 'imported' ? 'disabled' : ''}>
          <span class="small mute">card numbers given out, e.g. <b>1-350</b> or <b>1-300, 321-340</b>. Empty = all cards. This is the denominator for every %.</span></div>
        <label for="rs-budget">Prize budget (optional)</label><div><input id="rs-budget" inputmode="decimal" value="${esc(c.budget == null ? '' : c.budget)}" placeholder="e.g. 300000" style="width:160px" ${RS.source === 'imported' ? 'disabled' : ''}>
          <label for="rs-event" style="margin-left:14px">Event name</label> <input id="rs-event" value="${esc(c.eventName || 'PHASES Christmas Party')}" style="width:240px" ${RS.source === 'imported' ? 'disabled' : ''}></div>
      </div><div id="rs-stale" class="small" style="color:var(--orange)"></div></div>`;
  }

  function banner(r) {
    const [cls, label, text] = STATUS[r.status];
    return `<div class="rs-banner ${cls}"><b>${label}</b><span>${text}</span>${r.final ? '' : '<span class="rs-prov">PROVISIONAL – no Full Blackout yet</span>'}</div>`;
  }

  function resultsHtml() {
    if (RS.error) return `<div class="rs-banner bad"><b>✗ FAILED</b><span>${esc(RS.error)}</span></div>`;
    const r = RS.result;
    if (!r) return `<div class="card mute">${RS.busy ? 'Checking every card…' : RS.source === 'manual' ? 'Type the called numbers, then press Compute results.' : 'Press Compute results.'}</div>`;
    if (!r.summary) return banner(r) + checksHtml(r);
    const s = r.summary;
    const tiles = [['Total prize liability', peso(s.totalPrize), 'big'], ['Prizes awarded', s.prizesAwarded, 'big'], ['Winning cards', s.winningCards],
      ['Highest prize', peso(s.highestPrize)], ['Participating cards', s.participating], ['Numbers called', s.calledCount],
      ['First Full Blackout', s.blackoutCall ? `call #${s.blackoutCall} · card ${s.blackoutCards.map((x) => '#' + x).join(', ')}` : 'not yet'],
      ...(s.budget != null ? [['Remaining budget', peso(s.remaining), s.remaining < 0 ? 'neg' : '']] : [])];
    const sorted = BingoResults.sortPatterns(r.patterns, RS.sort);
    const maxC = Math.max(1, ...r.patterns.map((p) => p.completed));
    const awarded = r.patterns.filter((p) => p.awards).sort((a, b) => (b.awardTotal || 0) - (a.awardTotal || 0) || a.order - b.order);
    const maxA = Math.max(1, ...awarded.map((p) => p.awardTotal || 0));
    const byCount = BingoResults.sortPatterns(r.patterns, 'count');
    return `${banner(r)}
      <div class="rs-tiles">${tiles.map(([k, v, c]) => `<div class="rs-tile ${c || ''}"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
      <div class="card"><div class="row"><h3 class="grow" style="margin:0">PATTERN STATISTICS <span class="mute small">– every pattern each card completed (a card can complete several)</span></h3>
        <label for="rs-sort" class="small">Sort</label><select id="rs-sort">${Object.entries(BingoResults.SORTS).map(([k, [l]]) => `<option value="${k}" ${RS.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="rs-scroll"><table class="rs-table"><thead><tr><th>Pattern</th><th class="n">Cards completed</th><th class="n">Completion %</th><th class="n">Prize</th><th class="n">Prizes awarded</th><th class="n">Prize total</th><th class="n">First call</th></tr></thead>
        <tbody>${sorted.map((p) => `<tr class="${p.completed ? '' : 'zero'}"><td><div class="row" style="flex-wrap:nowrap">${miniHtml(p.kind)}<b>${esc(p.name)}</b></div></td><td class="n">${p.completed}</td><td class="n">${pct(p.percent)}</td>
          <td class="n">${p.value == null ? `<span class="rs-miss">${esc(p.prizeName)}</span>` : peso(p.value)}</td><td class="n">${p.awards}</td><td class="n">${p.awardTotal == null ? '<span class="rs-miss">amount not set</span>' : peso(p.awardTotal)}</td><td class="n">${p.firstCall ? '#' + p.firstCall : '—'}</td></tr>`).join('')}
        <tr class="tot"><td>TOTAL</td><td class="n">${s.completionsTotal}</td><td class="n mute small">completions</td><td></td><td class="n">${s.prizesAwarded}</td><td class="n">${peso(s.totalPrize)}</td><td></td></tr></tbody></table></div>
        <div class="small mute" style="margin-top:6px">Completion % = cards that completed the pattern ÷ ${s.participating} participating cards. Prizes awarded / prize total: each card gets only its highest prize.${r.offPatterns && r.offPatterns.length ? ` Switched off (not counted): ${esc(r.offPatterns.join(', '))}.` : ''}</div></div>
      <div class="rs-two">
        <div class="card"><h3>CARDS COMPLETING EACH PATTERN <span class="mute small">(count · % of ${s.participating})</span></h3>
          <div class="rs-bars">${byCount.map((p) => `<div class="rs-bar" title="${esc(p.name)}: ${p.completed} of ${s.participating} cards (${pct(p.percent)})"><span class="l">${esc(p.name)}</span><span class="t"><i style="width:${(p.completed / maxC) * 100}%"></i></span><span class="v">${p.completed} · ${pct(p.percent)}</span></div>`).join('')}</div></div>
        <div class="card"><h3>PRIZE MONEY AWARDED BY PATTERN <span class="mute small">(one prize per card)</span></h3>
          <div class="rs-bars gold">${awarded.map((p) => `<div class="rs-bar" title="${esc(p.name)}: ${p.awards} × ${peso(p.value)} = ${peso(p.awardTotal)}"><span class="l">${esc(p.name)}</span><span class="t"><i style="width:${((p.awardTotal || 0) / maxA) * 100}%"></i></span><span class="v">${peso(p.awardTotal)} · ${p.awards}×</span></div>`).join('') || '<div class="mute">No prizes.</div>'}</div>
          <div class="rs-total">TOTAL ${peso(s.totalPrize)} <span>· ${s.prizesAwarded} prize${s.prizesAwarded === 1 ? '' : 's'}</span></div></div>
      </div>
      ${lookupHtml(r)}
      <div class="card"><h3>PRIZE AWARDS – WINNING CARDS (${r.awards.length})</h3>
        <div class="rs-scroll" style="max-height:340px"><table class="rs-table"><thead><tr><th>Card #</th><th>Card ID</th><th>Prize pattern (highest only)</th><th class="n">Prize</th><th class="n">Completed on call</th><th class="n">Patterns on card</th></tr></thead>
        <tbody>${[...r.awards].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.serial - b.serial).map((a) => { const c = r.cards.find((x) => x.serial === a.serial); return `<tr><td><b>${esc(a.label)}</b></td><td>${esc(a.cardId)}</td><td>${esc(a.name)}</td><td class="n">${peso(a.value)}</td><td class="n">#${a.atCall}</td><td class="n">${c.completed.length}</td></tr>`; }).join('')}</tbody></table></div></div>
      ${r.recorded && r.recorded.length ? `<div class="card"><h3>PRIZES RECORDED DURING THE GAME</h3><table class="rs-table"><thead><tr><th>Player</th><th>Recorded</th><th>Card #</th><th>Computed for that card</th><th>Agreement</th></tr></thead>
        <tbody>${r.recorded.map((x) => `<tr><td>${esc(x.player)}</td><td>${esc(x.patternName)} – ${esc(x.prizeName)}</td><td>${esc(x.label || '')}</td><td>${esc(x.expected)}</td><td class="${x.status === 'MATCHES' ? 'rs-ok' : x.status === 'NAME ONLY' ? 'mute' : 'rs-miss'}">${x.status}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${checksHtml(r)}`;
  }

  function lookupHtml(r) {
    const q = RS.lookup.trim(); let body = '<div class="small mute">Type a card number to see every pattern that card completed and its prize.</div>';
    if (q) {
      const c = r.cards.find((x) => x.label === q || String(x.serial) === q.replace(/^0+/, ''));
      if (!c) body = `<div class="rs-miss">Card ${esc(q)} is not one of the participating cards.</div>`;
      else {
        const name = (id) => r.patterns.find((p) => p.id === id);
        body = `<div class="row" style="align-items:flex-start;gap:16px">${cardGrid(c)}<div class="grow">
          <div><b>Card #${esc(c.label)}</b> <span class="mute">${esc(c.cardId)}</span> · ${c.marked} of 25 squares called</div>
          ${c.completed.length ? `<table class="rs-table" style="margin-top:6px"><tbody>${c.completed.map((id) => name(id)).sort((a, b) => (b.value ?? -1) - (a.value ?? -1)).map((p) => `<tr class="${c.prize && c.prize.patternId === p.id ? 'best' : ''}"><td>${miniHtml(p.kind)}</td><td><b>${esc(p.name)}</b></td><td>${p.value == null ? esc(p.prizeName) : peso(p.value)}</td><td class="mute small">completed on call #${c.completedAt[p.id]}</td></tr>`).join('')}</tbody></table>
            <div style="margin-top:6px">${c.prize ? `<span class="rs-ok">Prize: <b>${esc(c.prize.name)} – ${peso(c.prize.value)}</b></span> (the highest; one prize per card)` : '<span class="rs-miss">REVIEW: a completed pattern has no prize amount, so the highest prize cannot be chosen.</span>'}</div>`
            : '<div class="mute" style="margin-top:6px">No pattern completed. No prize.</div>'}</div></div>`;
      }
    }
    return `<div class="card"><div class="row"><h3 class="grow" style="margin:0">CARD LOOKUP</h3><input id="rs-look" placeholder="Card number, e.g. 042" value="${esc(RS.lookup)}" style="width:200px"></div><div id="rs-lookbody" style="margin-top:8px">${body}</div></div>`;
  }
  function cardGrid(c) {
    const called = new Set(RS.result.called);
    return `<div class="rs-card">${[...'BINGO'].map((l) => `<b>${l}</b>`).join('')}${c.numbers.map((n, i) => `<span class="${i === BingoRules.FREE || called.has(n) ? 'on' : ''}">${i === BingoRules.FREE ? 'FREE' : n}</span>`).join('')}</div>`;
  }
  function checksHtml(r) {
    return `<div class="card"><h3>VALIDATION</h3><table class="rs-table"><tbody>${r.checks.map((c) => `<tr><td style="width:230px"><b>${esc(c.name)}</b></td><td style="width:70px" class="${c.status === 'PASS' ? 'rs-ok' : c.status === 'WARN' ? 'rs-warn' : 'rs-miss'}">${c.status === 'WARN' ? 'WARNING' : c.status}</td><td>${esc(c.detail)}</td></tr>`).join('')}</tbody></table>
      <div class="small mute" style="margin-top:6px">Results come only from the card data and the called-number record – nothing is estimated. The Python card engine recomputes every result independently; any difference makes the status FAILED.</div></div>`;
  }

  function exportHtml() {
    const r = RS.result;
    const can = r && r.summary;
    return `${RS.error ? `<div class="rs-banner bad"><b>✗ FAILED</b><span>${esc(RS.error)}</span></div>` : r ? banner(r) : `<div class="card mute">${RS.busy ? 'Checking every card…' : 'Press Compute results first.'}</div>`}
      <div class="card"><h3>EXPORT THE ROUND RESULTS</h3>
        <div class="rs-exp">
          <button class="big primary" data-ract="exp" data-f="pdf" ${can ? '' : 'disabled'}>📄 PDF report<small>printable final game report</small></button>
          <button class="big primary" data-ract="exp" data-f="xlsx" ${can ? '' : 'disabled'}>📊 Excel (.xlsx)<small>Game Summary · Pattern Statistics · Individual Card Results · Prize Awards · Called Numbers</small></button>
          <button class="big primary" data-ract="exp" data-f="csv" ${can ? '' : 'disabled'}>🧾 CSV<small>raw pattern completion data, one row per card</small></button>
        </div>
        ${r && r.status !== 'PASSED' && can ? `<div class="small" style="color:var(--orange);margin-top:8px">The files will show the status ${r.status} and the validation details.</div>` : ''}
        ${RS.exports.length ? `<div class="list" style="margin-top:10px">${RS.exports.map((x, i) => `<div class="item" style="padding:6px 8px"><span class="grow small" style="word-break:break-all">${esc(x)}</span><button data-ract="open" data-i="${i}">Open</button></div>`).join('')}</div>` : ''}</div>
      <div class="card"><h3>MOVE A ROUND BETWEEN PC AND ANDROID</h3>
        <p class="small mute">The game file holds everything needed to redo the analysis: all card numbers, the called numbers, the patterns &amp; prizes and the prizes recorded during the game. Open it on the other device (Results &amp; analytics → Round → Imported game file); both give identical results.</p>
        <div class="row"><button data-ract="saveGame" ${RS.data ? '' : 'disabled'}>💾 Save game file (.json)</button><button data-ract="openGame">📂 Open a game file…</button></div></div>`;
  }

  // ------------------------------------------------------------------ events
  const saveCfg = (patch) => call('bingo', 'setConfig', { config: { results: { ...cfg(), ...patch } }, quiet: true });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t.closest || !t.closest('.rs-root')) return;
    if (t.id === 'rs-src') { RS.source = t.value; RS.result = null; RS.error = null; paint(); if (RS.source !== 'manual') compute(); }
    if (t.id === 'rs-sort') { RS.sort = t.value; paint(); }
    if (t.id === 'rs-part') { try { BingoResults.parseSerials(t.value); } catch (err) { toast(err.message, { error: true }); return; } saveCfg({ participating: t.value.trim() }).then(compute); }
    if (t.id === 'rs-budget') { const v = t.value.replace(/[₱,\s]/g, ''); if (v && !(Number(v) >= 0)) { toast('Enter the budget as a number, e.g. 300000', { error: true }); return; } saveCfg({ budget: v === '' ? null : Number(v) }).then(compute); }
    if (t.id === 'rs-event') saveCfg({ eventName: t.value.trim() }).then(compute);
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'rs-manual') RS.manual = t.value;
    if (t.id === 'rs-look') { RS.lookup = t.value; const b = document.getElementById('rs-lookbody'); if (b && RS.result) { const tmp = document.createElement('div'); tmp.innerHTML = lookupHtml(RS.result); b.innerHTML = tmp.querySelector('#rs-lookbody').innerHTML; } }
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-ract]'); if (!b) return;
    const a = b.dataset.ract;
    if (a === 'compute') compute();
    if (a === 'exp') {
      b.disabled = true;
      const label = (RS.data.event.roundLabel || 'Round').replace(/[^\w]+/g, '_');
      const r = await call('results', 'export', { format: b.dataset.f, data: RS.data, result: RS.result, name: `PHASES_Bingo_${label}_Results` });
      b.disabled = false;
      if (r && r.ok && r.result) { RS.exports.unshift(r.result.path); toast('Saved ' + r.result.path); paint(); } else if (r && !r.ok) toast(r.error, { error: true, ms: 9000 });
    }
    if (a === 'open') call('cards', 'openPath', { path: RS.exports[Number(b.dataset.i)] });
    if (a === 'saveGame') {
      const label = (RS.data.event.roundLabel || 'Round').replace(/[^\w]+/g, '_');
      const r = await call('results', 'saveGame', { data: RS.data, name: `PHASES_Bingo_${label}_GameData.json` });
      if (r && r.ok && r.result) { RS.exports.unshift(r.result); toast('Saved ' + r.result); paint(); } else if (r && !r.ok) toast(r.error, { error: true });
    }
    if (a === 'openGame') {
      const r = await call('results', 'openGame', {});
      if (!r || !r.ok) { if (r) toast(r.error, { error: true }); return; }
      if (!r.result) return;
      try { RS.imported = BingoResults.readGameData(JSON.parse(r.result)); } catch (err) { toast(err.message || 'Not a valid game file', { error: true }); return; }
      RS.source = 'imported'; RS.result = null; ui.bingoTab = 'results'; saveUi(); renderMain(); compute();
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'rs-manual' && !e.shiftKey) { e.preventDefault(); compute(); } });

  return { render, compute, state: () => RS };
})();
