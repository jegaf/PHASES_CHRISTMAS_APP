'use strict';
/* Bingo Cards module (printed cards) of PHASES CHRISTMAS APP.
   Screens: Generate cards · Design editor · Preview cards · Export PDF · Card settings.
   All card work (generation, duplicate validation, rendering, PDF/CSV, projects) is done by the
   original Python Bingo Generator engine in the main process (main/bingoCards.js).
   Uses helpers from control.js: $, esc, call, toast, modal, confirmBox, ui, S, saveUi, renderAll, actions.
   Attribute names here never use data-act/-tab/-sec/-set/-mode/-fmt (those belong to control.js). */
const Cards = (() => {
  const CARD_W = 105, CARD_H = 148.5;
  const C = {
    ready: false, error: null, hello: null, st: null, design: null, pending: null, count: null,
    busy: null, sel: null, dtab: 'header', prevSerial: 1, addKind: 'Custom text',
    pv: { index: 0, search: '', called: '', result: null },
    exp: { folder: '', filename: '', openAfter: true, result: null, resultOk: true, progress: 0 },
    gen: { progress: 0, status: '' },
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const run = async (cmd, args) => { const r = await call('cards', 'run', { cmd, args: args || {} }); if (!r || !r.ok) throw new Error(r ? r.error : 'No answer from the Bingo Cards engine'); return r.result; };
  const act = async (action, args) => { const r = await call('cards', action, args || {}); if (!r || !r.ok) throw new Error(r ? r.error : 'Failed'); return r.result; };
  const fail = (e) => toast(e && e.message ? e.message : String(e), { error: true, ms: 9000 });
  const isCardTab = (t) => ['cgen', 'cdesign', 'cprev', 'cexport', 'cset'].includes(t);
  const visible = () => S.app.section === 'BINGO' && isCardTab(ui.bingoTab);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

  // ------------------------------------------------------------------ state
  function setState(st, { resetPending = false } = {}) {
    C.st = st; C.design = clone(st.design);
    if (resetPending || !C.pending) C.pending = clone(st.rules);
    if (C.count == null || resetPending) C.count = st.cardCount || (st.settings && st.settings.defaultCardCount) || 400;
    if (!C.exp.folder) C.exp.folder = st.settings.pdfFolder;
    C.exp.filename = st.print.filename || C.hello.defaultPdfName;
    C.prevSerial = Math.min(Math.max(1, C.prevSerial), Math.max(1, st.cardCount));
    if (C.pv.index >= st.cardCount) C.pv.index = 0;
    if (C.sel && !C.design.text_elements.some((e) => e.id === C.sel)) C.sel = null;
  }
  function markDirty() { if (C.st) { C.st.dirty = true; updateProjBar(); } }

  async function init() {
    try {
      C.hello = await run('hello');
      const r = await run('startup');
      setState(r.state, { resetPending: true });
      C.ready = true; C.error = null;
      if (r.message) toast(r.message, { error: true, ms: 9000 });
      if (r.state.integrityWarning) toast(r.state.integrityWarning, { error: true, ms: 12000 });
    } catch (e) { C.error = e.message; }
    if (visible()) refresh();
    if (S.app.section === 'MENU') renderMain();
  }

  function refresh() {
    const el = document.querySelector('#main .content');
    if (!el || !visible()) return;
    const top = el.scrollTop;
    build(el, ui.bingoTab);
    el.scrollTop = top;
  }

  /** Called by control.js renderMain. Builds the screen once; live-game updates do not rebuild it. */
  function render(el, tab) {
    if (el.querySelector(`.cb-root[data-ctab-root="${tab}"]`)) return;
    build(el, tab);
  }

  function build(el, tab) {
    if (!C.ready) {
      el.innerHTML = `<div class="cb-root" data-ctab-root="${tab}"><div class="card"><h2>Bingo Cards</h2>${C.error
        ? `<p class="cb-bad">${nl2br(C.error)}</p><button data-cact="retryEngine" class="primary">Try again</button>`
        : '<p class="mute">Starting the Bingo card engine…</p>'}</div></div>`;
      return;
    }
    const body = { cgen: genHtml, cdesign: designHtml, cprev: prevHtml, cexport: exportHtml, cset: setHtml }[tab]();
    el.innerHTML = `<div class="cb-root" data-ctab-root="${tab}">${projBarHtml()}${body}</div>`;
    ({ cgen: afterGen, cdesign: afterDesign, cprev: afterPrev, cexport: afterExport, cset: () => {} })[tab]();
  }

  function menuLine() {
    if (!C.st) return 'Generate & print up to 400 unique cards';
    return C.st.cardCount ? `${C.st.cardCount} cards · ${C.st.name}` : 'Generate & print up to 400 unique cards';
  }

  // ------------------------------------------------------------------ project bar (all card screens)
  function projBarHtml() {
    const st = C.st, recent = st.settings.recentProjects.filter((p) => p !== st.path);
    return `<div class="cb-proj card"><div class="grow" id="cb-projname">${projNameHtml()}</div>
      <div class="row"><button data-cact="newProject">New project</button><button data-cact="openProject">Open…</button>
      ${recent.length ? `<select id="cb-recent" title="Open a recent project"><option value="">Recent…</option>${recent.map((p) => `<option value="${esc(p)}">${esc(p.split(/[\\/]/).pop())}</option>`).join('')}</select>` : ''}
      <button data-cact="saveProject">Save</button><button data-cact="saveProjectAs">Save as…</button></div></div>`;
  }
  function projNameHtml() {
    const st = C.st;
    return `<span class="mute small">BINGO CARD PROJECT</span><div><b>${esc(st.name)}</b>${st.dirty ? ' <span class="cb-warn small">• unsaved changes</span>' : st.path ? ' <span class="cb-ok small">✓ saved</span>' : ''}
      <span class="mute small"> · ${st.cardCount} cards${st.report ? (st.report.ok ? ' · ✔ validated' : ' · ✖ validation failed') : ''}</span></div>`;
  }
  function updateProjBar() { const n = $('#cb-projname'); if (n && C.st) n.innerHTML = projNameHtml(); }

  // ================================================================== GENERATE CARDS
  function genHtml() {
    const r = C.pending, h = C.hello, custom = r.game_type === 'custom';
    const dis = custom ? '' : 'disabled';
    const has = C.st.cardCount > 0;
    return `<h2>▦ Generate cards</h2><p class="mute">Choose the Bingo game, enter how many cards you need (up to ${h.maxCards}) and click Generate.
      Every card gets a unique number combination and a serial number. The batch is checked for duplicates automatically.</p>
    <div class="cb-cols2"><div class="col">
      <div class="card"><h3>1. Game rules</h3><div class="form">
        <label>Game type</label><select data-cg="game_type">${h.games.map((g) => `<option value="${g.key}" ${r.game_type === g.key ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select>
        <label>Grid</label><div class="row"><input type="number" data-cg="rows" min="1" max="10" value="${r.rows}" ${dis} class="cb-n"> rows × <input type="number" data-cg="cols" min="1" max="10" value="${r.cols}" ${dis} class="cb-n"> columns</div>
        <label>Numbers</label><div class="row"><input type="number" data-cg="min_number" min="1" max="999" value="${r.min_number}" ${dis} class="cb-n"> to <input type="number" data-cg="max_number" min="1" max="999" value="${r.max_number}" ${dis} class="cb-n"></div>
        <label>Numbers per row</label><div class="row"><input type="number" data-cg="numbers_per_row" min="0" max="10" value="${r.numbers_per_row}" ${dis} class="cb-n"><span class="mute small">0 = every cell has a number</span></div>
        <span></span><label class="cb-chk"><input type="checkbox" data-cg="column_ranges" ${r.column_ranges ? 'checked' : ''} ${dis}> Each column has its own number range (B 1–15, I 16–30 …)</label>
        <span></span><label class="cb-chk"><input type="checkbox" data-cg="sort_columns" ${r.sort_columns ? 'checked' : ''} ${custom && r.column_ranges ? '' : 'disabled'}> Sort numbers from low to high in each column</label>
        <span></span><label class="cb-chk"><input type="checkbox" data-cg="free_center" ${r.free_center ? 'checked' : ''} ${custom && !r.numbers_per_row ? '' : 'disabled'}> FREE space in the centre cell</label>
        <label>Column letters</label><input data-cg="header_letters" value="${esc(r.header_letters)}" placeholder="e.g. BINGO (empty = no letter row)" ${dis}>
      </div><div id="cb-ruleinfo" class="cb-info">${ruleInfoHtml(C.st.rulesInfo)}</div></div>
      <div class="card" style="margin-top:12px"><h3>2. Generate</h3>
        <div class="row"><label>Number of cards</label><input type="number" id="cb-count" min="1" max="${h.maxCards}" value="${C.count}" class="cb-n"><span class="mute small">(maximum ${h.maxCards})</span></div>
        <div class="row" style="margin-top:10px"><button class="primary big" data-cact="generate" id="cb-genbtn" ${has ? 'disabled' : ''}>Generate cards</button>
          <button class="warn" data-cact="regenerate" id="cb-regenbtn" ${has ? '' : 'disabled'}>Regenerate all cards…</button></div>
        <div class="progress" style="margin-top:12px"><i id="cb-genbar" style="width:${has ? 100 : C.gen.progress}%"></i></div>
        <div id="cb-genstatus" class="cb-status">${genStatusText()}</div>
        <div id="cb-rulesnote" class="cb-warn small"></div>
      </div></div>
      <div class="col">${validationHtml()}</div></div>`;
  }
  function genStatusText() {
    const st = C.st;
    if (C.busy === 'generate') return 'Generating…';
    if (!st.cardCount) return 'No cards generated yet.';
    let when = '';
    if (st.generatedAt) { const d = new Date(st.generatedAt); if (!isNaN(d)) when = ' on ' + d.toLocaleString(); }
    return `✔ ${st.cardCount} cards successfully generated${when}.`;
  }
  function ruleInfoHtml(info) {
    if (!info) return '';
    if (info.errors && info.errors.length) return `<div class="cb-bad">${info.errors.map((e) => '⚠ ' + esc(e)).join('<br>')}</div>`;
    return `<div class="cb-ok2">${esc(info.describe)}.<br>Possible unique cards: ${esc(info.capacity)}.${info.lettersIgnored ? `<br><span class="cb-warn">Column letters ignored: enter exactly one letter per column.</span>` : ''}</div>`;
  }
  function validationHtml() {
    const rep = C.st.report, has = C.st.cardCount > 0;
    let badge = `<div class="cb-badge none">NO CARDS YET</div>`;
    if (has && rep) badge = rep.ok ? `<div class="cb-badge ok">✔ PASSED – all ${rep.total} cards are unique and valid</div>` : `<div class="cb-badge bad">✖ FAILED – export is blocked</div>`;
    const v = (x) => (has && rep ? x : '–');
    return `<div class="card"><h3>3. Unique card validation</h3>${badge}
      <table class="cb-kv"><tr><td>Total cards generated</td><td>${v(rep && rep.total)}</td></tr><tr><td>Total unique cards</td><td>${v(rep && rep.unique)}</td></tr>
      <tr><td>Duplicate cards</td><td>${v(rep && rep.duplicates)}</td></tr><tr><td>Invalid cards</td><td>${v(rep && rep.invalid)}</td></tr>
      <tr><td>Serial numbers</td><td>${has && rep ? (rep.serialsOk ? `sequential 001–${String(rep.total).padStart(3, '0')}` : '<span class="cb-bad">NOT sequential</span>') : '–'}</td></tr>
      <tr><td>Duplicates rejected while generating</td><td>${has ? C.st.rejected : '–'}</td></tr></table>
      <textarea readonly rows="4" class="cb-problems" placeholder="Problems found during validation are listed here.">${has && rep ? esc(rep.problems.length ? rep.problems.join('\n') : 'No problems found.') : ''}</textarea>
      <div class="row" style="margin-top:8px"><button data-cact="validate" ${has ? '' : 'disabled'}>Run validation again</button></div>
      <p class="mute small">Each card is turned into a signature (its sorted numbers). Two cards with the same numbers – even in a different
      arrangement – count as duplicates, because they would complete a Blackout at the same moment. PDF export is blocked unless all checks pass.</p></div>`;
  }
  function afterGen() { updateRulesNote(); }
  function readGenForm() {
    const r = clone(C.pending);
    document.querySelectorAll('[data-cg]').forEach((i) => {
      const k = i.dataset.cg;
      if (k === 'game_type') return;
      if (i.type === 'checkbox') r[k] = i.checked;
      else if (i.type === 'number') { const n = parseInt(i.value, 10); if (!isNaN(n)) r[k] = n; }
      else r[k] = i.value.trim();
    });
    return r;
  }
  const pushRules = debounce(async () => {
    try {
      const res = await run('rules.set', { rules: C.pending });
      C.st.rulesInfo = res.rulesInfo;
      if (!C.st.cardCount) { C.st.rules = clone(C.pending); C.design = clone(res.design); C.st.design = clone(res.design); markDirty(); }
      const info = $('#cb-ruleinfo'); if (info) info.innerHTML = ruleInfoHtml(res.rulesInfo);
      const ok = !(res.rulesInfo.errors && res.rulesInfo.errors.length);
      const g = $('#cb-genbtn'), rg = $('#cb-regenbtn');
      if (g) g.disabled = !ok || C.st.cardCount > 0 || !!C.busy;
      if (rg) rg.disabled = !ok || !C.st.cardCount || !!C.busy;
      updateRulesNote(res.differsFromCards);
    } catch (e) { fail(e); }
  }, 200);
  function updateRulesNote(differs) {
    const n = $('#cb-rulesnote'); if (!n) return;
    const d = differs != null ? differs : (C.st.cardCount > 0 && JSON.stringify(C.pending) !== JSON.stringify(C.st.rules));
    n.textContent = d ? 'Note: the rules above differ from the rules used for the current cards. The existing cards are unchanged; click “Regenerate all cards” to create new cards with these rules.' : '';
  }
  async function generate(replace) {
    const count = parseInt(($('#cb-count') || {}).value, 10);
    if (!(count >= 1 && count <= C.hello.maxCards)) { toast(`The number of cards must be between 1 and ${C.hello.maxCards}.`, { error: true }); return; }
    if (C.st.cardCount) {
      const ok = await confirmBox('Replace all cards?', `This project already has ${C.st.cardCount} cards.\n\nRegenerating will REPLACE ALL of them with ${count} new cards with different numbers. Cards that were already printed will no longer match this project.\n\nDo you want to continue?`, 'Replace all cards');
      if (!ok) return;
    }
    C.count = count; C.busy = 'generate'; C.gen.progress = 0;
    const g = $('#cb-genbtn'), rg = $('#cb-regenbtn'), s = $('#cb-genstatus'), bar = $('#cb-genbar');
    if (g) g.disabled = true; if (rg) rg.disabled = true; if (s) s.textContent = 'Generating…'; if (bar) bar.style.width = '0%';
    try {
      const res = await run('cards.generate', { rules: C.pending, count, replace: !!replace });
      C.busy = null; C.pv.index = 0; C.prevSerial = 1;
      setState(res.state, { resetPending: true });
      toast(`${res.state.cardCount} unique cards generated${res.saved ? ' and saved' : ''}.`);
      if (res.warning) toast(res.warning, { error: true });
    } catch (e) { C.busy = null; fail(e); }
    refresh();
  }

  // ================================================================== DESIGN EDITOR
  const TAB_LABELS = [['header', 'Header'], ['grid', 'Grid'], ['text', 'Text elements'], ['footer', 'Footer'], ['card', 'Card']];
  const ALIGN = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
  const FIELDS = {
    header: [
      ['h', 'Main title'], ['text', 'header.title', 'Text'], ['style', 'header.title_style', 'Style'],
      ['h', 'Subtitle'], ['text', 'header.subtitle', 'Text'], ['style', 'header.subtitle_style', 'Style'],
      ['h', 'Company name (optional)'], ['text', 'header.company', 'Text'], ['style', 'header.company_style', 'Style'],
      ['num', 'header.height_mm', 'Header height', 5, 80, 0.5, 'mm'],
      ['h', 'Logo (optional, PNG or JPG)'], ['image', 'header.logo_png_b64', 'logo'],
      ['select', 'header.logo_position', 'Logo position', [['left', 'Left of the title'], ['right', 'Right of the title'], ['top', 'Above the title']]],
      ['num', 'header.logo_height_mm', 'Logo height', 3, 60, 0.5, 'mm'],
      ['hint', 'Long titles are wrapped and shrunk automatically so they always fit inside the header.'],
    ],
    grid: [
      ['button', 'fitGrid', 'Fit grid to card', 'Choose a cell size that fills the space between header and footer'],
      ['num', 'grid.top_mm', 'Grid top position', 0, 140, 0.5, 'mm'], ['num', 'grid.cell_w_mm', 'Cell width', 4, 40, 0.5, 'mm'],
      ['num', 'grid.cell_h_mm', 'Cell height', 4, 40, 0.5, 'mm'], ['num', 'grid.spacing_mm', 'Cell spacing', 0, 10, 0.2, 'mm'],
      ['color', 'grid.cell_bg', 'Cell background'], ['color', 'grid.line_color', 'Grid line colour'],
      ['num', 'grid.line_width_pt', 'Grid line thickness', 0, 5, 0.1, 'pt'], ['color', 'grid.border_color', 'Outer border colour'],
      ['num', 'grid.border_width_pt', 'Outer border thickness', 0, 8, 0.25, 'pt'],
      ['h', 'Numbers'], ['style', 'grid.number_style', 'Number style', false],
      ['h', 'Column letters (e.g. B I N G O)'], ['check', 'grid.show_letters', 'Show the letter row'],
      ['style', 'grid.letter_style', 'Letter style', false], ['color', 'grid.letter_bg', 'Letter background'],
      ['h', 'FREE space and empty cells'], ['text', 'grid.free_text', 'FREE text'], ['style', 'grid.free_style', 'FREE style', false],
      ['color', 'grid.free_bg', 'FREE background'],
      ['h', 'FREE space image (optional, PNG or JPG)'], ['image', 'grid.free_image_b64', 'free'],
      ['num', 'grid.free_image_size_pct', 'Image size', 10, 100, 5, '%'],
      ['hint', 'The image replaces the FREE text. It is always centred in the FREE cell, keeps its proportions and never extends past the cell. Remove it to show the FREE text again. Only grids with a FREE centre (e.g. 75-ball) use it.'],
      ['color', 'grid.blank_bg', 'Empty cell colour'],
      ['hint', 'If the grid is too big for the card it is shrunk automatically so nothing is cut off; a note appears under the preview.'],
    ],
    footer: [
      ['text', 'footer.text', 'Footer text'], ['check', 'footer.show_serial', 'Show serial number'], ['text', 'footer.serial_format', 'Serial format'],
      ['check', 'footer.show_card_id', 'Show custom card ID'], ['text', 'footer.card_id_template', 'Card ID format'],
      ['style', 'footer.style', 'Style'], ['num', 'footer.height_mm', 'Footer height', 0, 40, 0.5, 'mm'],
      ['hint', '{serial} is replaced by the card’s serial number (001, 002 …), {total} by the number of cards. Example card ID: PHASES-2026-{serial}.'],
    ],
    card: [
      ['color', 'background_color', 'Background colour'], ['color', 'card_border_color', 'Card border colour'],
      ['num', 'card_border_width_pt', 'Card border thickness', 0, 6, 0.25, 'pt'], ['num', 'padding_mm', 'Inner margin', 0, 20, 0.5, 'mm'],
      ['hint', 'The inner margin keeps the header, grid and footer away from the cut edge. 5 mm or more is recommended because printers cannot print to the paper edge.'],
    ],
  };
  const getP = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  const setP = (obj, path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], obj)[last] = v; };
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#000000');
  const numAttr = (min, max, step) => `min="${min}" max="${max}" step="${step}"`;

  function styleHtml(prefix, base, withAlign = true) {
    const s = getP(base, prefix.replace(/^el\./, '')) || {};
    const fonts = C.hello.fonts.includes(s.font) ? C.hello.fonts : [s.font, ...C.hello.fonts];
    return `<div class="row cb-style"><select data-cp="${prefix}.font" title="Font">${fonts.map((f) => `<option ${f === s.font ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <input type="number" data-cp="${prefix}.size" ${numAttr(3, 120, 0.5)} value="${s.size}" class="cb-n" title="Font size (pt)"><span class="mute small">pt</span>
      <label class="cb-chk"><input type="checkbox" data-cp="${prefix}.bold" ${s.bold ? 'checked' : ''}> Bold</label>
      <input type="color" data-cp="${prefix}.color" value="${hex(s.color)}" title="Colour">
      ${withAlign ? `<select data-cp="${prefix}.align" title="Alignment">${ALIGN.map(([k, l]) => `<option value="${k}" ${s.align === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}</div>`;
  }
  function fieldHtml(f) {
    const d = C.design;
    const [kind, path, label] = f;
    switch (kind) {
      case 'h': return `<div class="full cb-h">${esc(path)}</div>`;
      case 'hint': return `<div class="full mute small">${esc(path)}</div>`;
      case 'text': return `<label>${esc(label)}</label><input data-cp="${path}" value="${esc(getP(d, path) || '')}">`;
      case 'num': return `<label>${esc(label)}</label><div class="row"><input type="number" data-cp="${path}" ${numAttr(f[3], f[4], f[5])} value="${getP(d, path)}" class="cb-n"><span class="mute small">${f[6]}</span></div>`;
      case 'check': return `<span></span><label class="cb-chk"><input type="checkbox" data-cp="${path}" ${getP(d, path) ? 'checked' : ''}> ${esc(label)}</label>`;
      case 'color': return `<label>${esc(label)}</label><div class="row"><input type="color" data-cp="${path}" value="${hex(getP(d, path))}"><span class="mute small cb-hex">${esc(getP(d, path) || '')}</span></div>`;
      case 'select': return `<label>${esc(label)}</label><select data-cp="${path}">${f[3].map(([k, l]) => `<option value="${k}" ${getP(d, path) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      case 'style': return `<label>${esc(label)}</label>${styleHtml(path, d, f[3] !== false)}`;
      case 'button': return `<div class="full"><button data-cact="${path}" title="${esc(f[3] || '')}">${esc(label)}</button></div>`;
      case 'image': {
        const has = !!getP(d, path); const which = label;
        const free = which === 'free';
        const note = free && !C.st.rulesInfo.hasFree ? `<div class="mute small">The current game has no FREE centre cell, so the image is not shown.</div>` : '';
        return `<div class="full"><div class="row"><button data-cact="uploadImage" data-cimg="${which}">${has ? 'Replace image…' : 'Upload image…'}</button>
          <button data-cact="removeImage" data-cimg="${which}" ${has ? '' : 'disabled'}>Remove image</button>
          <span class="${has ? 'cb-ok' : 'mute'} small">${has ? '✔ image loaded' : free ? 'no image (FREE text is shown)' : 'no logo'}</span></div>${note}</div>`;
      }
      default: return '';
    }
  }
  function designHtml() {
    const n = C.st.cardCount;
    return `<div class="row"><h2 class="grow">🎨 Design editor</h2><label>Preview card no.</label>
        <input type="number" id="cb-pserial" min="1" max="${Math.max(1, n)}" value="${C.prevSerial}" class="cb-n" ${n ? '' : 'disabled'}></div>
      <p class="mute small">Changes affect the appearance only – card numbers never change. Click a text box on the preview to select it,
      drag to move it, drag its blue corner to resize, or use the arrow keys to nudge it (Shift = bigger steps).</p>
      <div class="cb-design"><div class="cb-left"><div class="cb-pv" id="cb-pv"><img id="cb-img" alt="Card preview"><div class="cb-ov" id="cb-ov" tabindex="0"></div></div>
        <div id="cb-pwarn" class="cb-warn small"></div><div class="mute small" style="text-align:center">Card size: A6, 105 × 148.5 mm</div></div>
      <div class="cb-right card"><div class="cb-dtabs">${TAB_LABELS.map(([k, l]) => `<button data-cact="dtab" data-cdt="${k}" class="${C.dtab === k ? 'cur' : ''}">${l}</button>`).join('')}</div>
        <div id="cb-dform">${dformHtml()}</div>
        <div class="row cb-dbtns"><button data-cact="resetDesign" class="danger">Reset to default design</button><div class="grow"></div>
          <button data-cact="saveTemplate">Save template…</button><button data-cact="loadTemplate">Load template…</button></div></div></div>`;
  }
  function dformHtml() {
    if (C.dtab === 'text') return textTabHtml();
    return `<div class="form cb-form">${FIELDS[C.dtab].map(fieldHtml).join('')}</div>`;
  }
  function textTabHtml() {
    const els = C.design.text_elements, el = els.find((e) => e.id === C.sel);
    const list = els.map((e) => `<button data-cact="selEl" data-cid="${e.id}" class="${e.id === C.sel ? 'cur' : ''}"><b>${esc(e.name)}</b> <span class="mute">– ${esc(e.text.replace(/\n/g, ' ').slice(0, 40))}</span></button>`).join('');
    const fe = el ? `<div class="form cb-form">
        <label>Name</label><input data-ce="name" value="${esc(el.name)}">
        <label>Text</label><textarea data-ce="text" rows="3">${esc(el.text)}</textarea>
        <label>Style</label>${styleHtml('el.style', { style: el.style })}
        <label>Position</label><div class="row">X <input type="number" data-ce="x_mm" ${numAttr(0, CARD_W, 0.5)} value="${el.x_mm}" class="cb-n"> Y <input type="number" data-ce="y_mm" ${numAttr(0, CARD_H, 0.5)} value="${el.y_mm}" class="cb-n"><span class="mute small">mm</span></div>
        <label>Box size</label><div class="row">W <input type="number" data-ce="w_mm" ${numAttr(2, CARD_W, 0.5)} value="${el.w_mm}" class="cb-n"> H <input type="number" data-ce="h_mm" ${numAttr(2, CARD_H, 0.5)} value="${el.h_mm}" class="cb-n"><span class="mute small">mm</span></div>
        <span></span><label class="cb-chk"><input type="checkbox" data-ce="border" ${el.border ? 'checked' : ''}> Draw a border around the box</label></div>`
      : `<p class="mute">Select a text element in the list or on the preview to edit it.</p>`;
    return `<div class="row"><select id="cb-addkind">${C.hello.textPresets.map((k) => `<option ${k === C.addKind ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
        <button data-cact="addEl" class="primary">＋ Add text element</button><button data-cact="dupEl" ${el ? '' : 'disabled'}>Duplicate</button><button data-cact="delEl" class="danger" ${el ? '' : 'disabled'}>Delete</button></div>
      <div class="cb-ellist">${list || '<span class="mute">No text elements.</span>'}</div>${fe}
      <p class="mute small">Position is measured from the top-left corner of the card. Text that is too long for its box is shrunk automatically.
      You can use {serial}, {card_id} and {total} in any text; they are replaced on each card.</p>`;
  }
  function afterDesign() { drawOverlay(); renderPreview(); }
  function rebuildDform() { const f = $('#cb-dform'); if (f) f.innerHTML = dformHtml(); drawOverlay(); }

  let renderSeq = 0;
  const renderPreview = debounce(async () => {
    const img = $('#cb-img'); if (!img) return;
    const seq = ++renderSeq;
    const width = Math.max(200, Math.round((img.parentElement.clientWidth || 420) * (window.devicePixelRatio || 1)));
    try {
      const r = await run('render.card', { serial: C.st.cardCount ? C.prevSerial : null, width, design: C.design });
      if (seq !== renderSeq) return;
      const i2 = $('#cb-img'); if (i2) i2.src = 'data:image/png;base64,' + r.png;
      const w = $('#cb-pwarn'); if (w) w.textContent = r.warnings.join(' ');
    } catch (e) { const w = $('#cb-pwarn'); if (w) w.textContent = 'Preview error: ' + e.message; }
  }, 120);
  const pushDesign = debounce(async () => {
    try { await run('design.set', { design: C.design }); C.st.design = clone(C.design); markDirty(); } catch (e) { fail(e); }
  }, 250);
  function designChanged({ preview = true } = {}) { markDirty(); pushDesign(); if (preview) renderPreview(); }

  function drawOverlay() {
    const ov = $('#cb-ov'); if (!ov) return;
    ov.innerHTML = C.design.text_elements.map((e) => `<div class="cb-box ${e.id === C.sel ? 'sel' : ''}" data-cbox="${e.id}" style="left:${e.x_mm / CARD_W * 100}%;top:${e.y_mm / CARD_H * 100}%;width:${e.w_mm / CARD_W * 100}%;height:${e.h_mm / CARD_H * 100}%">${e.id === C.sel ? '<i class="cb-handle"></i>' : ''}</div>`).join('');
  }
  function placeBox(e) {
    const b = document.querySelector(`[data-cbox="${e.id}"]`); if (!b) return;
    Object.assign(b.style, { left: e.x_mm / CARD_W * 100 + '%', top: e.y_mm / CARD_H * 100 + '%', width: e.w_mm / CARD_W * 100 + '%', height: e.h_mm / CARD_H * 100 + '%' });
    for (const k of ['x_mm', 'y_mm', 'w_mm', 'h_mm']) { const i = document.querySelector(`[data-ce="${k}"]`); if (i && document.activeElement !== i) i.value = e[k]; }
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  function selectEl(id) {
    C.sel = id || null;
    if (id && C.dtab !== 'text') { C.dtab = 'text'; document.querySelectorAll('[data-cdt]').forEach((b) => b.classList.toggle('cur', b.dataset.cdt === 'text')); }
    rebuildDform();
  }
  let drag = null;
  document.addEventListener('pointerdown', (ev) => {
    const ov = ev.target.closest && ev.target.closest('#cb-ov'); if (!ov || ev.button !== 0) return;
    const box = ev.target.closest('[data-cbox]');
    if (!box) { if (C.sel) selectEl(null); return; }
    const el = C.design.text_elements.find((e) => e.id === box.dataset.cbox); if (!el) return;
    if (C.sel !== el.id) selectEl(el.id);
    const k = ov.clientWidth / CARD_W;
    drag = { el, mode: ev.target.classList.contains('cb-handle') ? 'resize' : 'move', x: ev.clientX, y: ev.clientY, k, start: [el.x_mm, el.y_mm, el.w_mm, el.h_mm], moved: false };
    ov.setPointerCapture(ev.pointerId); ov.focus(); ev.preventDefault();
  });
  document.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const { el, k, start: [x, y, w, h] } = drag;
    const dx = (ev.clientX - drag.x) / k, dy = (ev.clientY - drag.y) / k;
    if (Math.abs(dx) + Math.abs(dy) < 0.05) return;
    drag.moved = true;
    if (drag.mode === 'move') { el.x_mm = r1(Math.min(Math.max(0, x + dx), CARD_W - el.w_mm)); el.y_mm = r1(Math.min(Math.max(0, y + dy), CARD_H - el.h_mm)); }
    else { el.w_mm = r1(Math.min(Math.max(4, w + dx), CARD_W - el.x_mm)); el.h_mm = r1(Math.min(Math.max(3, h + dy), CARD_H - el.y_mm)); }
    placeBox(el);
  });
  document.addEventListener('pointerup', () => { if (drag) { const m = drag.moved; drag = null; if (m) designChanged(); } });
  document.addEventListener('keydown', (ev) => {
    if (ev.target.id !== 'cb-ov') return;
    if (ev.code === 'Space') { ev.preventDefault(); ev.stopPropagation(); return; }   // not play/pause while editing the card
    if (!C.sel) return;
    const el = C.design.text_elements.find((e) => e.id === C.sel); if (!el) return;
    const st = ev.shiftKey ? 2 : 0.5;
    const mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[ev.key];
    if (ev.key === 'Delete') { ev.preventDefault(); ev.stopPropagation(); delEl(); return; }
    if (!mv || ev.ctrlKey) return;
    ev.preventDefault(); ev.stopPropagation();   // keep arrows/space away from the music player shortcuts
    el.x_mm = r1(Math.min(Math.max(0, el.x_mm + mv[0]), CARD_W - el.w_mm));
    el.y_mm = r1(Math.min(Math.max(0, el.y_mm + mv[1]), CARD_H - el.h_mm));
    placeBox(el); designChanged();
  }, true);

  async function addEl() {
    const kind = ($('#cb-addkind') || {}).value || 'Custom text'; C.addKind = kind;
    try {
      const { element } = await run('design.newElement', { kind });
      const d = C.design, bottom = CARD_H - d.padding_mm - d.footer.height_mm;
      const ys = d.text_elements.map((e) => e.y_mm + e.h_mm + 1);
      element.y_mm = r1(Math.max(0, Math.min(bottom - element.h_mm, ys.length ? Math.max(...ys) : bottom - element.h_mm)));
      d.text_elements.push(element); C.sel = element.id; rebuildDform(); designChanged();
    } catch (e) { fail(e); }
  }
  function dupEl() {
    const el = C.design.text_elements.find((e) => e.id === C.sel); if (!el) return;
    const n = clone(el); n.id = Math.random().toString(16).slice(2, 10); n.name = el.name + ' copy';
    n.y_mm = r1(Math.min(CARD_H - n.h_mm, el.y_mm + el.h_mm + 1));
    C.design.text_elements.push(n); C.sel = n.id; rebuildDform(); designChanged();
  }
  function delEl() {
    const i = C.design.text_elements.findIndex((e) => e.id === C.sel); if (i < 0) return;
    C.design.text_elements.splice(i, 1); C.sel = null; rebuildDform(); designChanged();
  }

  // ================================================================== PREVIEW CARDS
  function parseNumbers(text) {
    const nums = new Set(), bad = [];
    for (let tok of String(text).trim().split(/[\s,;]+/)) {
      if (!tok) continue;
      tok = tok.toUpperCase().replace(/^[A-Z]-?/, '');
      if (/^\d+$/.test(tok)) nums.add(Number(tok)); else bad.push(tok);
    }
    return { nums, bad };
  }
  function prevHtml() {
    const n = C.st.cardCount;
    if (!n) return `<h2>🔍 Preview cards</h2><div class="card"><p>No cards yet. Go to <b>Generate cards</b> first.</p><button data-tab="cgen" class="primary">▦ Generate cards</button></div>`;
    const live = S.bingo && S.bingo.current && S.bingo.current.called && S.bingo.current.called.length;
    return `<h2>🔍 Preview cards</h2><div class="cb-prev">
      <div class="cb-plist"><label>Search by serial number</label><input id="cb-psearch" placeholder="e.g. 125" value="${esc(C.pv.search)}"><div id="cb-plistbox" class="cb-listbox">${listHtml()}</div></div>
      <div class="cb-pmid"><div class="cb-pv cb-pv2"><img id="cb-pimg" alt="Card"></div>
        <div class="row cb-nav"><button data-cact="pvFirst" title="First card">⏮</button><button data-cact="pvPrev">◀ Previous</button><div class="grow" id="cb-ppos" style="text-align:center"></div><button data-cact="pvNext">Next ▶</button><button data-cact="pvLast" title="Last card">⏭</button></div></div>
      <div class="cb-pright"><div class="card"><h3>Card details</h3><table class="cb-kv" id="cb-pdet"></table></div>
        <div class="card"><table class="cb-ntab" id="cb-ptab"></table></div>
        <div class="card"><h3>Verify a Blackout claim</h3><p class="mute small">Type or paste the numbers that have been called (separated by spaces or commas). Called numbers are highlighted green.</p>
          <textarea id="cb-called" rows="3" placeholder="e.g. 3 17 B12 45 61 …">${esc(C.pv.called)}</textarea>
          <div class="row" style="margin-top:8px"><button data-cact="checkCard" class="primary">Check this card</button><button data-cact="findWinners">Find all winning cards</button>
          ${live ? `<button data-cact="useLive" title="Copy the numbers called so far in the live Bingo game">Use live game numbers (${S.bingo.current.called.length})</button>` : ''}</div>
          <div id="cb-verify" class="cb-verify"></div></div></div></div>`;
  }
  function listHtml() {
    const q = C.pv.search.trim().replace(/^0+(?=\d)/, '');
    return C.st.cards.filter((c) => !q || String(c.serial).includes(q)).map((c) => `<button data-cact="pvGo" data-ci="${c.serial - 1}" class="${c.serial - 1 === C.pv.index ? 'cur' : ''}">Card ${c.label}</button>`).join('') || '<span class="mute small">No match</span>';
  }
  function afterPrev() { if (C.st.cardCount) showCard(C.pv.index, true); }
  let prevSeq = 0;
  async function showCard(i, keepVerify) {
    const cards = C.st.cards; if (!cards.length) return;
    C.pv.index = Math.max(0, Math.min(i, cards.length - 1));
    const c = cards[C.pv.index];
    const pos = $('#cb-ppos'); if (pos) pos.textContent = `Card ${C.pv.index + 1} of ${cards.length}`;
    document.querySelectorAll('[data-ci]').forEach((b) => b.classList.toggle('cur', Number(b.dataset.ci) === C.pv.index));
    const cur = document.querySelector(`[data-ci="${C.pv.index}"]`); if (cur) cur.scrollIntoView({ block: 'nearest' });
    const det = $('#cb-pdet');
    if (det) det.innerHTML = `<tr><td>Serial number</td><td><b>${c.label}</b></td></tr><tr><td>Card ID</td><td>${esc(c.cardId)}</td></tr><tr><td>Fingerprint</td><td>${esc(c.fingerprint)}</td></tr>
      <tr><td>Check</td><td>${c.errors.length ? `<span class="cb-bad">✖ ${esc(c.errors.join('; '))}</span>` : `<span class="cb-ok">✔ valid – ${c.numbers.length} numbers follow the rules</span>`}</td></tr>`;
    fillTable();
    if (!keepVerify) { const v = $('#cb-verify'); if (v) { v.textContent = ''; v.className = 'cb-verify'; } }
    const seq = ++prevSeq; const img = $('#cb-pimg'); if (!img) return;
    try {
      const r = await run('render.card', { serial: c.serial, width: Math.round((img.parentElement.clientWidth || 380) * (window.devicePixelRatio || 1)) });
      if (seq === prevSeq) { const i2 = $('#cb-pimg'); if (i2) i2.src = 'data:image/png;base64,' + r.png; }
    } catch (e) { fail(e); }
  }
  function fillTable() {
    const t = $('#cb-ptab'); if (!t) return;
    const c = C.st.cards[C.pv.index], r = C.st.rules, called = parseNumbers(C.pv.called).nums;
    const letters = C.st.rulesInfo.letters && C.st.rulesInfo.letters.length ? C.st.rulesInfo.letters : Array.from({ length: r.cols }, (_, i) => String(i + 1));
    t.innerHTML = `<tr>${letters.map((l) => `<th>${esc(l)}</th>`).join('')}</tr>` + c.grid.map((row) => `<tr>${row.map((v) =>
      v === null ? '<td class="blank"></td>' : v === 0 ? '<td class="free">FREE</td>' : `<td class="${called.has(v) ? 'hit' : ''}">${v}</td>`).join('')}</tr>`).join('');
  }
  function verifyMsg(html, cls) { const v = $('#cb-verify'); if (v) { v.innerHTML = html; v.className = 'cb-verify ' + (cls || ''); } }
  function checkCard() {
    const { nums, bad } = parseNumbers(C.pv.called); const c = C.st.cards[C.pv.index];
    const missing = c.numbers.filter((n) => !nums.has(n)).sort((a, b) => a - b);
    let pre = bad.length ? `Ignored (not numbers): ${esc(bad.slice(0, 10).join(', '))}<br>` : '';
    if (!nums.size) verifyMsg(pre + 'Enter the called numbers first.');
    else if (!missing.length) verifyMsg(pre + `✔ BLACKOUT – card ${c.label}: all ${c.numbers.length} numbers have been called.`, 'good');
    else verifyMsg(pre + `✖ Not complete – card ${c.label} has ${c.numbers.length - missing.length} of ${c.numbers.length} numbers called.<br>Still missing: ${missing.join(', ')}`, 'bad');
    fillTable();
  }
  function findWinners() {
    const { nums } = parseNumbers(C.pv.called);
    if (!nums.size) { verifyMsg('Enter the called numbers first.'); return; }
    const cards = C.st.cards, winners = cards.filter((c) => c.numbers.every((n) => nums.has(n)));
    if (winners.length) {
      showCard(winners[0].serial - 1, true);
      verifyMsg(`✔ ${winners.length} card(s) have a complete Blackout: ${winners.map((c) => c.label).join(', ')}`, 'good');
    } else {
      let best = cards[0], got = -1;
      for (const c of cards) { const g = c.numbers.filter((n) => nums.has(n)).length; if (g > got) { got = g; best = c; } }
      verifyMsg(`No card is complete yet. Closest: card ${best.label} with ${got} of ${best.numbers.length} numbers.`, 'warn');
    }
    fillTable();
  }

  // ================================================================== EXPORT PDF
  function exportHtml() {
    const st = C.st, ps = st.print, n = st.cardCount, rep = st.report;
    const valid = !n ? '<span class="cb-warn">No cards generated yet.</span>' : rep && rep.ok ? `<span class="cb-ok">✔ Passed – ${rep.unique} unique, 0 duplicates, 0 invalid</span>` : '<span class="cb-bad">✖ Failed – see Generate cards</span>';
    return `<h2>🖨 Export PDF</h2><div class="cb-exp"><div class="col">
      <div class="card"><h3>Summary</h3><table class="cb-kv"><tr><td>Total cards</td><td class="cb-big">${n}</td></tr>
        <tr><td>Expected PDF pages</td><td class="cb-big" id="cb-epages">${pagesText()}</td></tr><tr><td>Validation</td><td>${valid}</td></tr></table></div>
      <div class="card"><h3>Paper layout</h3><div class="form">
        <label>Paper size</label><select data-cx="paper" id="cb-paper">${(C.hello.papers || []).map((pp) => `<option value="${pp.key}" ${ps.paper === pp.key ? 'selected' : ''}>${esc(pp.label)} – ${fmtMm(pp.w)} × ${fmtMm(pp.h)} mm</option>`).join('')}</select>
        <label>Cards per page</label><div class="row"><label class="cb-chk"><input type="radio" name="cb-cpp" data-cx="cards_per_page" value="4" ${ps.cards_per_page === 4 ? 'checked' : ''}> 4 cards per page (2 × 2)</label>
          <label class="cb-chk"><input type="radio" name="cb-cpp" data-cx="cards_per_page" value="1" ${ps.cards_per_page === 1 ? 'checked' : ''}> 1 card per page</label></div>
        <label>Page margins</label><div class="row"><input type="number" data-cx="margin_mm" ${numAttr(0, 50, 0.5)} value="${ps.margin_mm}" class="cb-n"><span class="mute small">mm (0 = cards fill the whole sheet)</span></div>
        <label>Space between cards</label><div class="row"><input type="number" data-cx="spacing_mm" ${numAttr(0, 30, 0.5)} value="${ps.spacing_mm}" class="cb-n"><span class="mute small">mm</span></div>
        <span></span><label class="cb-chk"><input type="checkbox" data-cx="cutting_guides" ${ps.cutting_guides ? 'checked' : ''}> Print cutting guides</label>
      </div><div id="cb-layout" class="cb-status small">${layoutText()}</div></div>
      <div class="card"><h3>Output</h3><div class="form">
        <label>Folder</label><div class="row"><input id="cb-efolder" class="grow" value="${esc(C.exp.folder)}"><button data-cact="browseFolder">Browse…</button></div>
        <label>File name</label><input id="cb-efile" value="${esc(C.exp.filename)}">
        <span></span><label class="cb-chk"><input type="checkbox" id="cb-eopen" ${C.exp.openAfter ? 'checked' : ''}> Open the PDF after export</label></div>
        <div class="row" style="margin-top:10px"><button class="primary big" data-cact="exportPdf" id="cb-ebtn" ${n && st.layout.ok && !C.busy ? '' : 'disabled'}>Export PDF</button>
          <button data-cact="exportCsv" ${n ? '' : 'disabled'}>Export CSV backup…</button></div>
        <div class="progress" style="margin-top:12px"><i id="cb-ebar" style="width:${C.exp.progress}%"></i></div>
        <div id="cb-eresult" class="${C.exp.resultOk ? 'cb-ok' : 'cb-bad'}" style="margin-top:8px;user-select:text">${C.exp.result ? nl2br(C.exp.result) : ''}</div></div></div>
      <div class="col"><div class="card"><h3>First page preview</h3><div class="cb-page" id="cb-page"><span class="mute">${n ? 'Loading…' : 'No cards to preview'}</span></div>
        <p class="mute small">The card size follows the paper: the design is scaled to fill each card, and text and logos keep their shape. Printing tip: load the same paper size in the printer and print at 100 % / “Actual size”, not “Fit to page”.</p></div></div></div>`;
  }
  function fmtMm(v) { return String(Math.round(Number(v) * 10) / 10); }
  // card size: up to 2 decimals (107.95), at least 1 (105.0)
  function mm2(v) { const s = Number(v).toFixed(2); return s.endsWith('0') ? s.slice(0, -1) : s; }
  function pagesText() { const cpp = C.st.print.cards_per_page; return `${C.st.expectedPages} <span class="mute small">(${cpp} card${cpp > 1 ? 's' : ''} per page)</span>`; }
  function layoutText() {
    const l = C.st.layout;
    if (!l.ok) return `<span class="cb-bad">✖ ${nl2br(l.error)}</span>`;
    const grid = l.cols === 2 ? '4 cards (2 × 2)' : '1 card';
    return `<table class="cb-kv cb-laykv"><tr><td>Paper</td><td>${esc(l.paperLabel)} – ${fmtMm(l.pageW)} × ${fmtMm(l.pageH)} mm, portrait</td></tr>
      <tr><td>Layout</td><td>${grid} per page, centred</td></tr>
      <tr><td>Each card</td><td class="cb-ok"><b>${mm2(l.cardW)} × ${mm2(l.cardH)} mm</b>${l.exact ? ' (A6)' : ''}</td></tr>
      <tr><td>Margins / spacing</td><td>${fmtMm(l.margin)} mm / ${fmtMm(l.spacing)} mm</td></tr></table>`;
  }
  function afterExport() { renderPage(); }
  const renderPage = debounce(async () => {
    const box = $('#cb-page'); if (!box || !C.st.cardCount) return;
    try {
      const r = await run('render.page', { width: Math.round(box.clientWidth * (window.devicePixelRatio || 1)) || 500 });
      const b2 = $('#cb-page'); if (!b2) return;
      b2.innerHTML = r.png ? `<img src="data:image/png;base64,${r.png}" alt="First page">` : `<span class="cb-bad">${esc(r.error || 'The layout does not fit the page')}</span>`;
    } catch (e) { fail(e); }
  }, 200);
  const pushPrint = debounce(async () => {
    try {
      const r = await run('print.set', { print: C.st.print });
      C.st.layout = r.layout; C.st.expectedPages = r.expectedPages; markDirty();
      const l = $('#cb-layout'); if (l) l.innerHTML = layoutText();
      const p = $('#cb-epages'); if (p) p.innerHTML = pagesText();
      const b = $('#cb-ebtn'); if (b) b.disabled = !C.st.cardCount || !r.layout.ok || !!C.busy;
      renderPage();
    } catch (e) { fail(e); }
  }, 150);
  async function exportPdf() {
    const folder = ($('#cb-efolder') || {}).value.trim(); let name = (($('#cb-efile') || {}).value || '').trim() || C.hello.defaultPdfName;
    if (/[<>:"/\\|?*]/.test(name)) { toast('The file name cannot contain any of these characters:  < > : " / \\ | ? *', { error: true }); return; }
    if (!name.toLowerCase().endsWith('.pdf')) name += '.pdf';
    C.exp.folder = folder; C.exp.filename = name; C.exp.openAfter = ($('#cb-eopen') || {}).checked;
    const full = folder.replace(/[\\/]+$/, '') + '\\' + name;
    try { if (await act('fileExists', { path: full }) && !(await confirmBox('Replace file?', `${name} already exists.\nDo you want to replace it?`, 'Replace', 'warn'))) return; } catch {}
    C.busy = 'export'; C.exp.progress = 0;
    const btn = $('#cb-ebtn'); if (btn) btn.disabled = true;
    const res = $('#cb-eresult'); if (res) { res.className = ''; res.textContent = 'Exporting…'; }
    try {
      const r = await act('exportPdf', { folder, filename: name });
      C.st.report = r.report; C.exp.progress = 100;
      C.exp.result = `✔ Exported ${r.cards} cards on ${r.pages} pages:\n${r.path}`; C.exp.resultOk = true;
      if (C.exp.openAfter) call('cards', 'openPath', { path: r.path });
    } catch (e) { C.exp.result = 'Export failed.\n' + e.message; C.exp.resultOk = false; await modal('Export failed', `<p>${nl2br(e.message)}</p>`, [{ label: 'OK', cls: 'primary' }]); }
    C.busy = null; refresh();
  }
  async function exportCsv() {
    const folder = (($('#cb-efolder') || {}).value || C.st.settings.pdfFolder).trim();
    const base = ((($('#cb-efile') || {}).value || C.hello.defaultPdfName).trim()).replace(/\.pdf$/i, '');
    try {
      const r = await act('exportCsv', { defaultPath: folder.replace(/[\\/]+$/, '') + '\\' + base + '_backup.csv' });
      if (!r) return;
      C.exp.result = `✔ CSV backup saved (${r.cards} cards):\n${r.path}`; C.exp.resultOk = true;
      const el = $('#cb-eresult'); if (el) { el.className = 'cb-ok'; el.innerHTML = nl2br(C.exp.result); }
    } catch (e) { fail(e); }
  }

  // ================================================================== SETTINGS
  function setHtml() {
    const s = C.st.settings;
    return `<h2>⚙ Card settings</h2><div class="cb-cols2"><div class="col">
      <div class="card"><h3>Defaults for new card projects</h3><div class="form">
        <label>Number of cards</label><input type="number" data-cs="defaultCardCount" min="1" max="${C.hello.maxCards}" value="${s.defaultCardCount}" class="cb-n">
        <label>Game type</label><select data-cs="defaultGame">${C.hello.games.map((g) => `<option value="${g.key}" ${s.defaultGame === g.key ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select>
        <label>PDF export folder</label><div class="row"><input data-cs="exportFolder" class="grow" value="${esc(s.exportFolder)}" placeholder="Documents folder"><button data-cact="browseDefaultFolder">Browse…</button></div></div></div>
      <div class="card"><h3>Saving</h3>
        <label class="cb-chk"><input type="checkbox" data-cs="autosave" ${s.autosave ? 'checked' : ''}> Save the card project automatically (after generating cards and after design changes)</label><br>
        <label class="cb-chk"><input type="checkbox" data-cs="reopenLastProject" ${s.reopenLastProject ? 'checked' : ''}> Reopen the last card project when the app starts</label>
        <div class="form" style="margin-top:10px"><label>Data folder</label><div class="row"><span class="cb-path grow">${esc(s.dataDir)}</span><button data-cact="openDataDir">Open folder</button></div></div>
        <p class="mute small">Card projects, design templates and these settings are stored on this computer only (the same folder the stand-alone PHASES Bingo Generator used). No internet connection or account is needed.</p>
        <button data-cact="restoreSettings" class="danger">Restore default card settings</button></div></div>
      <div class="col"><div class="card"><h3>Recent card projects</h3>${s.recentProjects.length ? s.recentProjects.map((p) => `<div class="row cb-recent"><span class="grow cb-path">${esc(p)}</span><button data-cact="openRecent" data-cpath="${esc(p)}">Open</button></div>`).join('') : '<p class="mute">No recent projects.</p>'}</div></div></div>`;
  }
  async function saveSetting(patch) {
    try { const r = await run('settings.set', { patch }); C.st.settings = r.settings; } catch (e) { fail(e); }
  }

  // ================================================================== project actions
  async function confirmLeave() {
    if (!C.st.dirty || C.st.settings.autosave && (C.st.path || C.st.cardCount)) {
      if (C.st.dirty) { try { await run('project.autosave'); } catch {} }
      return true;
    }
    const r = await modal('Unsaved changes', `<p>Save changes to the Bingo card project “${esc(C.st.name)}” first?</p>`,
      [{ label: 'Cancel', value: null }, { label: 'Don’t save', value: 'discard', cls: 'danger' }, { label: 'Save', value: 'save', cls: 'primary' }]);
    if (r === 'save') return saveProject();
    return r === 'discard';
  }
  async function afterOpen(res) {
    if (!res) return;
    C.sel = null; C.pv = { index: 0, search: '', called: '', result: null }; C.prevSerial = 1; C.exp.result = null; C.exp.progress = 0;
    setState(res.state, { resetPending: true });
    toast(`Opened card project “${res.state.name}” with ${res.state.cardCount} cards.`);
    for (const w of res.warnings || []) await modal('Project check', `<p>${nl2br(w)}</p>`, [{ label: 'OK', cls: 'primary' }]);
    refresh();
  }
  async function saveProject() {
    try {
      if (!C.st.path) return saveProjectAs();
      const r = await run('project.save', {}); C.st.path = r.path; C.st.name = r.name; C.st.dirty = false; updateProjBar(); toast('Card project saved: ' + r.path); return true;
    } catch (e) { fail(e); return false; }
  }
  async function saveProjectAs() {
    try {
      const def = C.st.path || (C.st.settings.projectsDir + '\\PHASES Bingo.phbingo');
      const r = await act('saveProjectAs', { defaultPath: def }); if (!r) return false;
      C.st.path = r.path; C.st.name = r.name; C.st.dirty = false; const st = await run('state', { cards: false }); C.st.settings = st.settings; refresh(); toast('Card project saved: ' + r.path); return true;
    } catch (e) { fail(e); return false; }
  }

  const handlers = {
    retryEngine: () => { C.error = null; refresh(); init(); },
    newProject: async () => { if (!(await confirmLeave())) return; try { const r = await run('project.new'); C.sel = null; C.exp.result = null; C.pv.index = 0; setState(r.state, { resetPending: true }); refresh(); } catch (e) { fail(e); } },
    openProject: async () => { if (!(await confirmLeave())) return; try { afterOpen(await act('openProject', { dir: C.st.settings.projectsDir })); } catch (e) { fail(e); } },
    openRecent: async (d) => { if (!(await confirmLeave())) return; try { afterOpen(await act('openProjectPath', { path: d.cpath })); } catch (e) { fail(e); } },
    saveProject, saveProjectAs,
    generate: () => generate(false), regenerate: () => generate(true),
    validate: async () => { try { C.st.report = (await run('cards.validate')).report; refresh(); toast(C.st.report.ok ? 'Validation passed.' : 'Validation FAILED – export is blocked.', { error: !C.st.report.ok }); } catch (e) { fail(e); } },
    dtab: (d) => { C.dtab = d.cdt; document.querySelectorAll('[data-cdt]').forEach((b) => b.classList.toggle('cur', b.dataset.cdt === C.dtab)); rebuildDform(); },
    fitGrid: async () => { try { C.design = (await run('design.fitGrid', { design: C.design })).design; C.st.design = clone(C.design); markDirty(); rebuildDform(); renderPreview(); } catch (e) { fail(e); } },
    resetDesign: async () => {
      if (!(await confirmBox('Reset design', 'Reset the card design to the default design?\n\nCard numbers are not affected.', 'Reset design'))) return;
      try { C.design = (await run('design.reset')).design; C.st.design = clone(C.design); C.sel = null; markDirty(); rebuildDform(); renderPreview(); } catch (e) { fail(e); }
    },
    saveTemplate: async () => { try { const r = await act('saveTemplate', { design: C.design, dir: C.st.settings.templatesDir }); if (r) toast('Design template saved: ' + r.path); } catch (e) { fail(e); } },
    loadTemplate: async () => {
      try { const r = await act('loadTemplate', { dir: C.st.settings.templatesDir }); if (!r) return; C.design = r.design; C.st.design = clone(r.design); C.sel = null; markDirty(); rebuildDform(); renderPreview(); toast('Design template loaded. Card numbers are unchanged.'); } catch (e) { fail(e); }
    },
    uploadImage: async (d) => {
      const free = d.cimg === 'free';
      try {
        const r = await act('chooseImage', { title: free ? 'Choose FREE space image' : 'Choose logo' }); if (!r) return;
        if (free) C.design.grid.free_image_b64 = r.b64; else C.design.header.logo_png_b64 = r.b64;
        rebuildDform(); designChanged();
        if (free && !C.st.rulesInfo.hasFree) toast('Image saved in the design. The current game has no FREE centre cell, so it is not shown.');
      } catch (e) { fail(e); }
    },
    removeImage: (d) => { if (d.cimg === 'free') C.design.grid.free_image_b64 = ''; else C.design.header.logo_png_b64 = ''; rebuildDform(); designChanged(); },
    selEl: (d) => selectEl(d.cid), addEl, dupEl, delEl,
    pvGo: (d) => showCard(Number(d.ci)), pvFirst: () => showCard(0), pvPrev: () => showCard(C.pv.index - 1),
    pvNext: () => showCard(C.pv.index + 1), pvLast: () => showCard(C.st.cardCount - 1),
    checkCard, findWinners,
    useLive: () => { const g = S.bingo && S.bingo.current; if (!g) return; C.pv.called = g.called.join(' '); const t = $('#cb-called'); if (t) t.value = C.pv.called; fillTable(); toast(`${g.called.length} numbers copied from live game ${g.gameNumber}.`); },
    browseFolder: async () => { try { const f = await act('chooseFolder', { start: ($('#cb-efolder') || {}).value }); if (f) { C.exp.folder = f; const i = $('#cb-efolder'); if (i) i.value = f; } } catch (e) { fail(e); } },
    browseDefaultFolder: async () => { try { const f = await act('chooseFolder', { start: C.st.settings.exportFolder }); if (f) { await saveSetting({ exportFolder: f }); C.exp.folder = f; refresh(); } } catch (e) { fail(e); } },
    exportPdf, exportCsv,
    openDataDir: () => call('cards', 'openPath', { path: C.st.settings.dataDir }),
    restoreSettings: async () => { if (await confirmBox('Restore defaults', 'Restore all Bingo card settings to their defaults?', 'Restore')) { await saveSetting({ restoreDefaults: true }); refresh(); } },
  };

  // ------------------------------------------------------------------ events (own attribute names only)
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-cact]'); if (!t || t.disabled) return;
    const h = handlers[t.dataset.cact]; if (h) h(t.dataset);
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.cp) onDesignField(t, false);
    else if (t.dataset.ce) onElementField(t, false);
    else if (t.dataset.cg && t.type !== 'checkbox' && t.tagName !== 'SELECT') { C.pending = readGenForm(); pushRules(); }
    else if (t.id === 'cb-psearch') { C.pv.search = t.value; const b = $('#cb-plistbox'); if (b) b.innerHTML = listHtml(); }
    else if (t.id === 'cb-called') { C.pv.called = t.value; fillTable(); }
    else if (t.dataset.cx && t.type === 'number') onPrintField(t);
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.cp && (t.type === 'checkbox' || t.tagName === 'SELECT')) onDesignField(t, true);
    else if (t.dataset.ce && t.type === 'checkbox') onElementField(t, true);
    else if (t.dataset.cg) {
      if (t.dataset.cg === 'game_type') { const p = C.hello.presets[t.value]; C.pending = t.value === 'custom' ? { ...readGenForm(), game_type: 'custom' } : clone(p); const el = document.querySelector('#main .content'); if (el) build(el, 'cgen'); pushRules(); }
      else { C.pending = readGenForm(); if (t.type === 'checkbox') { const el = document.querySelector('#main .content'); if (el) { build(el, 'cgen'); } } pushRules(); }
    } else if (t.id === 'cb-pserial') { const n = parseInt(t.value, 10); if (n >= 1 && n <= C.st.cardCount) { C.prevSerial = n; renderPreview(); } }
    else if (t.id === 'cb-addkind') C.addKind = t.value;
    else if (t.id === 'cb-recent' && t.value) handlers.openRecent({ cpath: t.value });
    else if (t.dataset.cx) onPrintField(t);
    else if (t.dataset.cs) {
      const k = t.dataset.cs; let v = t.type === 'checkbox' ? t.checked : t.value;
      if (k === 'defaultCardCount') { v = parseInt(v, 10); if (!(v >= 1 && v <= C.hello.maxCards)) { toast(`Enter a number from 1 to ${C.hello.maxCards}.`, { error: true }); return; } }
      saveSetting({ [k]: v });
    } else if (t.id === 'cb-efolder') C.exp.folder = t.value.trim();
    else if (t.id === 'cb-efile') C.exp.filename = t.value.trim();
    else if (t.id === 'cb-eopen') C.exp.openAfter = t.checked;
  });
  function readValue(t) {
    if (t.type === 'checkbox') return t.checked;
    if (t.type === 'number') { const n = parseFloat(t.value); if (isNaN(n)) return undefined; const mn = parseFloat(t.min), mx = parseFloat(t.max); return Math.min(isNaN(mx) ? n : mx, Math.max(isNaN(mn) ? n : mn, n)); }
    if (t.type === 'color') return t.value.toUpperCase();
    return t.value;
  }
  function onDesignField(t) {
    const v = readValue(t); if (v === undefined) return;
    if (t.dataset.cp.startsWith('el.')) { const el = C.design.text_elements.find((e) => e.id === C.sel); if (!el) return; setP(el, t.dataset.cp.slice(3), v); }
    else setP(C.design, t.dataset.cp, v);
    if (t.type === 'color') { const h = t.parentElement.querySelector('.cb-hex'); if (h) h.textContent = v; }
    designChanged();
  }
  function onElementField(t) {
    const el = C.design.text_elements.find((e) => e.id === C.sel); if (!el) return;
    const k = t.dataset.ce, v = readValue(t); if (v === undefined) return;
    el[k] = v;
    if (['x_mm', 'y_mm', 'w_mm', 'h_mm'].includes(k)) placeBox(el);
    if (k === 'name' || k === 'text') { const b = document.querySelector(`[data-cid="${el.id}"]`); if (b) b.innerHTML = `<b>${esc(el.name)}</b> <span class="mute">– ${esc(el.text.replace(/\n/g, ' ').slice(0, 40))}</span>`; }
    designChanged();
  }
  function onPrintField(t) {
    const ps = C.st.print, k = t.dataset.cx;
    if (k === 'cards_per_page') ps.cards_per_page = Number(t.value);
    else if (k === 'cutting_guides') ps.cutting_guides = t.checked;
    else if (k === 'paper') ps.paper = t.value;
    else { const v = readValue(t); if (v === undefined) return; ps[k] = v; }
    pushPrint();
  }

  api.on('cardsProgress', (d) => {
    const pct = Math.round(d.done * 100 / Math.max(1, d.total));
    if (d.task === 'generate') { C.gen.progress = pct; const b = $('#cb-genbar'); if (b) b.style.width = pct + '%'; const s = $('#cb-genstatus'); if (s) s.textContent = `Generating… ${d.done} of ${d.total}`; }
    if (d.task === 'export') { C.exp.progress = pct; const b = $('#cb-ebar'); if (b) b.style.width = pct + '%'; const s = $('#cb-eresult'); if (s) s.textContent = `Exporting… ${d.done} of ${d.total} cards`; }
  });
  api.on('cardsSaved', () => { if (C.st) { C.st.dirty = false; updateProjBar(); } });
  api.on('cardsEngine', (e) => {
    toast(e.error, { error: true, ms: 10000 });
    // The engine is restarted on the next request; reload the (auto-saved) project so the screen matches it again.
    if (C.ready) { C.ready = false; C.busy = null; if (visible()) refresh(); setTimeout(init, 800); }
  });
  window.addEventListener('resize', debounce(() => { if (!visible()) return; if (ui.bingoTab === 'cdesign') renderPreview(); if (ui.bingoTab === 'cexport') renderPage(); if (ui.bingoTab === 'cprev') showCard(C.pv.index, true); }, 300));

  // Main-menu tile → Bingo section, Generate cards tab
  actions['cards.home'] = () => { ui.bingoTab = 'cgen'; saveUi(); S.app.section = 'BINGO'; call('app', 'section', { section: 'BINGO' }); renderAll(); };

  init();
  return { render, menuLine, state: () => C, refresh };
})();
