'use strict';
/* End-to-end test driver. Loaded inside the real app's main process by main.js when PHASES_TEST and PHASES_E2E are set
   (started by tests/run_e2e.js). Clicks through the real control window, records checks + screenshots, then quits.
   File dialogs are replaced by fixed answers so the test runs unattended. Uses only the temporary data folders. */
const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');

module.exports = (ph) => { run(ph).catch((e) => { fail('driver crashed', e && e.stack || String(e)); finish(); }); };

const OUT = process.env.PHASES_E2E_DIR;
const SHOTS = path.join(OUT, 'shots');
const results = [];
const audits = {};
const consoleErrors = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail != null ? '  — ' + detail : ''}`); };
const fail = (name, detail) => check(name, false, detail);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let finished = false;
function finish() {
  if (finished) return; finished = true;
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, audits, consoleErrors }, null, 2));
  setTimeout(() => app.quit(), 300);
}

let nextOpen = null, nextSave = null;
dialog.showOpenDialog = async () => (nextOpen ? { canceled: false, filePaths: [nextOpen] } : { canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => (nextSave ? { canceled: false, filePath: nextSave } : { canceled: true });

async function run(ph) {
  fs.mkdirSync(SHOTS, { recursive: true });
  setTimeout(() => { fail('overall time limit', 'test took longer than 8 minutes'); finish(); }, 8 * 60000);
  const win = ph.control(); const wc = win.webContents;
  wc.on('console-message', (e) => { if (e.level === 'error') consoleErrors.push(e.message); });
  if (wc.isLoading()) await new Promise((r) => wc.once('did-finish-load', r));
  await sleep(500);
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = async (code, ms = 60000, label) => {
    const t = Date.now(); let last;
    while (Date.now() - t < ms) { try { last = await js(code); if (last) return last; } catch (e) { last = e.message; } await sleep(150); }
    throw new Error('Timed out waiting for ' + (label || code) + ' (last: ' + last + ')');
  };
  const click = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('not found: ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
  const setVal = (sel, v, ev = 'input') => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('not found: ' + ${JSON.stringify(sel)}); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); return true; })()`);
  const shot = async (name) => { await sleep(350); const img = await win.capturePage(); fs.writeFileSync(path.join(SHOTS, name + '.png'), img.toPNG()); };
  const C = (expr) => js(`(() => { const C = Cards.state(); return ${expr}; })()`);
  const step = async (name, fn) => { try { await fn(); } catch (e) { fail(name, e && e.message || String(e)); } };
  await js(`window.__errs = []; window.addEventListener('error', (e) => __errs.push(e.message)); window.addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason && e.reason.message || e.reason))); 0`);
  await js(AUDIT_SRC + ';0');
  const audit = async (name) => { await sleep(250); audits[name] = await js('__audit()'); };
  const tab = async (sec, t) => { await click(`#top [data-sec="${sec}"]`); await sleep(150); if (t) { await click(`.side [data-tab="${t}"]`); await sleep(300); } };

  win.setSize(1366, 860); win.center();

  // ---------------------------------------------------------------- 8. name everywhere
  await step('8 product name', async () => {
    const r = await js(`({ title: document.title, logo: document.querySelector('#top .logo').textContent })`);
    check('8a window document title', r.title === 'PHASES CHRISTMAS APP', r.title);
    check('8b header logo', r.logo.includes('PHASES CHRISTMAS APP'), r.logo);
    check('8c control window title bar', win.getTitle() === 'PHASES CHRISTMAS APP', win.getTitle());
    check('8d stage window title bar', ph.stage().getTitle() === 'PHASES CHRISTMAS APP – Stage', ph.stage().getTitle());
    const ver = await ph.cards.request('hello');
    check('8e card engine product/version', ver.version === '2.2.0' && ver.module === 'Bingo Cards', JSON.stringify({ v: ver.version, m: ver.module }));
  });

  // ---------------------------------------------------------------- main menu
  await step('menu', async () => {
    await click('#top [data-sec="MENU"]'); await sleep(300);
    await wait(`typeof Cards !== 'undefined' && Cards.state().ready`, 60000, 'card engine ready');
    await click('#top [data-sec="MEDIA"]'); await click('#top [data-sec="MENU"]'); await sleep(200);
    const r = await js(`({ h1: document.querySelector('.menu h1').textContent, tiles: [...document.querySelectorAll('.menu .tile')].map((t) => t.textContent.replace(/\\s+/g, ' ').trim()) })`);
    check('8f main-menu heading', r.h1.includes('PHASES CHRISTMAS APP'), r.h1);
    check('2a main menu has Media, Bingo Blackout and Bingo Cards tiles', r.tiles.length === 3 && /MEDIA PLAYER/.test(r.tiles[0]) && /BINGO BLACKOUT/.test(r.tiles[1]) && /BINGO CARDS/.test(r.tiles[2]), r.tiles.join(' | '));
    await shot('01_menu'); await audit('menu');
  });

  // ---------------------------------------------------------------- 1. Christmas modules
  await step('1 media player', async () => {
    const wav = path.join(OUT, 'e2e_tone.wav');
    ph.handlers.lib.import({ paths: [wav] });
    const t = Date.now(); while (ph.lib.snapshot().songs.length < 1 && Date.now() - t < 30000) await sleep(200);
    check('1a media import (library)', ph.lib.snapshot().songs.length === 1, ph.lib.snapshot().songs.map((s) => s.title).join(', '));
    for (const t2 of ['dj', 'library', 'history', 'dashboard', 'settings']) {
      await tab('MEDIA', t2);
      const len = await js(`document.querySelector('#main .content').innerHTML.length`);
      check(`1b media screen "${t2}" renders`, len > 100, len + ' chars');
      await shot('02_media_' + t2); await audit('media_' + t2);
    }
  });
  await step('1 bingo blackout live game', async () => {
    const pid = ph.bingo.snapshot().config.patterns.find((p) => p.enabled).id;
    ph.bingo.dispatch('newGame', { patternId: pid }); ph.bingo.dispatch('start');
    const a = ph.bingo.dispatch('call', { n: 5 }); const dup = ph.bingo.dispatch('call', { n: 5 }); ph.bingo.dispatch('call', { n: 33 });
    const g = ph.bingo.snapshot().current;
    check('1c live game: start + call numbers', a.ok && g.status === 'RUNNING' && g.called.join(',') === '5,33', g.status + ' ' + g.called.join(','));
    check('1d live game: duplicate call refused (unchanged rules)', dup.ok === false, dup.message);
    for (const t2 of ['coord', 'patterns', 'rules', 'bhistory']) {
      await tab('BINGO', t2);
      const len = await js(`document.querySelector('#main .content').innerHTML.length`);
      check(`1e bingo screen "${t2}" renders`, len > 40, len + ' chars');
      await shot('03_bingo_' + t2); await audit('bingo_' + t2);
    }
    await click('#top [data-sec="MENU"]'); await sleep(200);
  });

  // ---------------------------------------------------------------- 2. open Bingo Cards from the main app
  await step('2 open bingo cards', async () => {
    await click('.menu .tile.cards'); await sleep(400);
    const r = await js(`({ sec: S.app.section, tab: ui.bingoTab, root: !!document.querySelector('.cb-root[data-ctab-root="cgen"]'), side: [...document.querySelectorAll('.side button')].map((b) => b.textContent.trim()) })`);
    check('2b menu tile opens Bingo Cards → Generate cards', r.sec === 'BINGO' && r.tab === 'cgen' && r.root, JSON.stringify({ sec: r.sec, tab: r.tab }));
    const need = ['Generate cards', 'Design editor', 'Preview cards', 'Print cards (PDF)', 'Card settings'];
    check('2c sidebar has all five card screens', need.every((n) => r.side.some((s) => s.includes(n))), r.side.join(' | '));
  });

  // ---------------------------------------------------------------- 3. generate + validate 400
  await step('3 generate', async () => {
    await shot('10_cards_generate_empty'); await audit('cards_generate_empty');
    await setVal('#cb-count', 400);
    await click('#cb-genbtn');
    await wait(`Cards.state().st.cardCount === 400 && !Cards.state().busy`, 180000, '400 cards');
    await sleep(500);
    const r = await C(`({ n: C.st.cardCount, rep: C.st.report, fps: C.st.cards.map((c) => c.numbers.slice().sort((a, b) => a - b).join('-')), serials: C.st.cards.map((c) => c.serial), errs: C.st.cards.filter((c) => c.errors.length).length, path: C.st.path })`);
    check('3a 400 cards generated', r.n === 400, r.n);
    check('3b engine validation passed (400 unique, 0 duplicates, 0 invalid)', r.rep.ok && r.rep.unique === 400 && r.rep.duplicates === 0 && r.rep.invalid === 0 && r.rep.serialsOk, JSON.stringify({ ok: r.rep.ok, u: r.rep.unique, d: r.rep.duplicates, i: r.rep.invalid }));
    check('3c independent check: 400 different number sets', new Set(r.fps).size === 400, new Set(r.fps).size);
    check('3d independent check: serials 1–400 in order', r.serials.every((s, i) => s === i + 1));
    check('3e no card breaks the rules', r.errs === 0, r.errs);
    check('3f project auto-saved after generating', !!r.path && fs.existsSync(r.path), r.path);
    const txt = await js(`document.querySelector('.cb-badge').textContent`);
    check('3g validation shown on screen', /PASSED/.test(txt), txt);
    // a live-game broadcast must not rebuild (and reset) the card screen
    await js(`document.querySelector('.cb-root').dataset.mark = 'x'`);
    ph.bingo.dispatch('call', { n: 61 }); await sleep(400);
    check('3h live-game update does not reset the card screen', await js(`document.querySelector('.cb-root').dataset.mark === 'x'`));
    await shot('11_cards_generate_done'); await audit('cards_generate_done');
  });

  // ---------------------------------------------------------------- 4/5. design editor + logo upload
  await step('4 design editor', async () => {
    await click('.side [data-tab="cdesign"]');
    await wait(`(document.querySelector('#cb-img') || {}).src && document.querySelector('#cb-img').src.startsWith('data:image/png')`, 30000, 'design preview');
    const names = await C(`C.design.text_elements.map((e) => e.name + '=' + e.text)`);
    check('4a Name and Pattern fields on the card', names.some((n) => n.startsWith('Player information=Name:')) && names.some((n) => n.startsWith('Pattern=Pattern:')), names.join(' | '));
    const before = await js(`document.querySelector('#cb-img').src.length`);
    await setVal('[data-cp="header.title"]', 'E2E CHRISTMAS BINGO');
    await wait(`document.querySelector('#cb-img').src.length !== ${before}`, 15000, 'preview refresh');
    await sleep(800);
    const eng = await ph.cards.request('state', { cards: false });
    check('4b title edit reaches the engine (and preview refreshes)', eng.design.header.title === 'E2E CHRISTMAS BINGO', eng.design.header.title);
    // select a text element and move it with the keyboard and the mouse
    await click('[data-cdt="text"]'); await sleep(100);
    await click('[data-cid]'); await sleep(150);
    const x0 = await C(`C.design.text_elements.find((e) => e.id === C.sel).x_mm`);
    const r = await js(`(() => { const ov = document.querySelector('#cb-ov'); ov.focus();
      const k = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }); ov.dispatchEvent(k);
      const sp = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }); ov.dispatchEvent(sp);
      return { space: sp.defaultPrevented }; })()`);
    const x1 = await C(`C.design.text_elements.find((e) => e.id === C.sel).x_mm`);
    check('4c arrow key nudges the selected text box', Math.abs(x1 - x0 - 0.5) < 1e-6, `${x0} → ${x1}`);
    check('4d Space on the card does not play/pause music', r.space);
    const box = await js(`(() => { const b = document.querySelector('.cb-box.sel').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    const y0 = await C(`C.design.text_elements.find((e) => e.id === C.sel).y_mm`);
    win.focus(); wc.focus();
    wc.sendInputEvent({ type: 'mouseDown', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 5; i++) { wc.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y - 6 * i, button: 'left' }); await sleep(30); }
    wc.sendInputEvent({ type: 'mouseUp', x: box.x, y: box.y - 30, button: 'left', clickCount: 1 }); await sleep(300);
    const y1 = await C(`C.design.text_elements.find((e) => e.id === C.sel).y_mm`);
    check('4e dragging a text box with the mouse moves it', y1 < y0 - 2, `${y0} → ${y1} mm`);
    await shot('20_design_text'); await audit('design_text');
    for (const t of ['grid', 'footer', 'card']) { await click(`[data-cdt="${t}"]`); await sleep(200); await shot('21_design_' + t); await audit('design_' + t); }
    await click('[data-cdt="grid"]'); await click('[data-cact="fitGrid"]'); await sleep(500);
  });
  await step('5 logo upload', async () => {
    const icon = path.join(__dirname, '..', 'build', 'icon.png');
    await click('[data-cdt="header"]'); await sleep(150);
    nextOpen = icon; await click('[data-cact="uploadImage"][data-cimg="logo"]');
    await wait(`(Cards.state().design.header.logo_png_b64 || '').length > 100`, 20000, 'logo');
    await sleep(600); await shot('22_design_header_logo'); await audit('design_header');
    await click('[data-cdt="grid"]'); await sleep(150);
    await click('[data-cact="uploadImage"][data-cimg="free"]');
    await wait(`(Cards.state().design.grid.free_image_b64 || '').length > 100`, 20000, 'free image');
    await setVal('[data-cp="grid.free_image_size_pct"]', 60);
    await sleep(1200); nextOpen = null;
    const eng = await ph.cards.request('state', { cards: false });
    check('5a header logo uploaded and stored in the design', eng.design.header.logo_png_b64.length > 100, eng.design.header.logo_png_b64.length + ' b64 chars');
    check('5b FREE-space image uploaded, size 60 %', eng.design.grid.free_image_b64.length > 100 && eng.design.grid.free_image_size_pct === 60, eng.design.grid.free_image_size_pct);
    const warn = await js(`document.querySelector('#cb-pwarn').textContent`);
    check('5c preview renders with the images (no errors)', !/error/i.test(warn), warn || 'no warnings');
    await shot('23_design_grid_free_image');
    // templates
    const tpl = path.join(OUT, 'e2e_template.phdesign');
    nextSave = tpl; await click('[data-cact="saveTemplate"]'); await sleep(1000); nextSave = null;
    check('4f design template saved', fs.existsSync(tpl), tpl);
    await setVal('[data-cp="grid.free_text"]', 'CHANGED');
    nextOpen = tpl; await click('[data-cact="loadTemplate"]'); await sleep(1200); nextOpen = null;
    const t2 = await C(`C.design.grid.free_text + '|' + C.design.header.title + '|' + (C.design.header.logo_png_b64.length > 100)`);
    check('4g design template loads back (incl. logo)', t2 === 'FREE|E2E CHRISTMAS BINGO|true', t2);
  });

  // ---------------------------------------------------------------- preview
  await step('preview', async () => {
    await click('.side [data-tab="cprev"]');
    await wait(`(document.querySelector('#cb-pimg') || {}).src && document.querySelector('#cb-pimg').src.startsWith('data:image')`, 30000, 'card preview');
    await click('[data-cact="pvNext"]'); await sleep(300);
    const pos = await js(`document.querySelector('#cb-ppos').textContent`);
    check('P1 next card navigation', pos === 'Card 2 of 400', pos);
    await setVal('#cb-psearch', '125'); await sleep(150);
    const list = await js(`[...document.querySelectorAll('#cb-plistbox button')].map((b) => b.textContent)`);
    check('P2 search by serial', list.includes('Card 125'), list.slice(0, 5).join(', '));
    await setVal('#cb-psearch', '');
    const live = await js(`!!document.querySelector('[data-cact="useLive"]')`);
    if (live) { await click('[data-cact="useLive"]'); await sleep(150); }
    const called = await C(`C.pv.called`);
    check('P3 "use live game numbers" copies the called numbers', live && called === '5 33 61', called);
    await setVal('#cb-called', Array.from({ length: 75 }, (_, i) => i + 1).join(' '));
    await click('[data-cact="findWinners"]'); await sleep(300);
    const v = await js(`document.querySelector('#cb-verify').textContent`);
    check('P4 claim check: all 75 called → all 400 cards win', /400 card\(s\)/.test(v), v.slice(0, 80));
    await setVal('#cb-called', '5 33 61'); await click('[data-cact="checkCard"]'); await sleep(200);
    await shot('30_preview'); await audit('preview');
  });

  // ---------------------------------------------------------------- 6. export PDF
  await step('6 export', async () => {
    await click('.side [data-tab="cexport"]');
    await wait(`!!document.querySelector('#cb-page img')`, 30000, 'page preview');
    await click('input[data-cx="cards_per_page"][value="1"]'); await sleep(700);
    const p1 = await C(`C.st.expectedPages`);
    await click('input[data-cx="cards_per_page"][value="4"]'); await sleep(700);
    const p4 = await C(`C.st.expectedPages`);
    check('6a expected pages: 1 per page = 400, 4 per page = 100', p1 === 400 && p4 === 100, `${p1} / ${p4}`);
    const lay = await js(`document.querySelector('#cb-layout').textContent`);
    check('6b A4 default: four 105 × 148.5 mm cards', /A4 – 210 × 297 mm/.test(lay) && /105\.0 × 148\.5 mm \(A6\)/.test(lay), lay);
    await setVal('#cb-efolder', OUT, 'change');
    if (await js(`document.querySelector('#cb-eopen').checked`)) await click('#cb-eopen');
    // other paper sizes: the layout text and the page preview must update at once, then export each
    const papers = [['long', '215.9 × 330.2', '107.95 × 165.1'], ['short', '215.9 × 279.4', '107.95 × 139.7']];
    for (const [key, page, card] of papers) {
      const before = await js(`(document.querySelector('#cb-page img') || {}).src || ''`);
      await setVal('#cb-paper', key, 'change');
      const ok = await wait(`(() => { const t = document.querySelector('#cb-layout').textContent; const i = document.querySelector('#cb-page img');
        return t.includes('${page} mm') && t.includes('${card} mm') && i && i.src !== ${JSON.stringify(before)}; })()`, 20000, key + ' preview');
      const t = await js(`document.querySelector('#cb-layout').textContent`);
      check(`6g ${key} bond paper: layout + preview update (${card} mm cards)`, !!ok, t);
      await shot(`42_export_${key}`);
      await setVal('#cb-efile', `e2e_cards_${key}.pdf`, 'change');
      await click('#cb-ebtn');
      await wait(`/Exported|failed/.test(Cards.state().exp.result || '') && !Cards.state().busy`, 240000, key + ' export');
      const r = await C(`C.exp.result`);
      check(`6h ${key} bond PDF exported (400 cards, 100 pages)`, fs.existsSync(path.join(OUT, `e2e_cards_${key}.pdf`)) && /Exported 400 cards on 100 pages/.test(r), r.replace(/\n/g, ' '));
    }
    await setVal('#cb-paper', 'a4', 'change');
    await wait(`document.querySelector('#cb-layout').textContent.includes('105.0 × 148.5 mm')`, 20000, 'back to A4');
    await setVal('#cb-efile', 'e2e_cards.pdf', 'change');
    await shot('40_export_before'); await audit('export');
    await click('#cb-ebtn');
    await wait(`/Exported|failed/.test(Cards.state().exp.result || '') && !Cards.state().busy`, 240000, 'pdf export');
    const res = await C(`C.exp.result`);
    const pdf = path.join(OUT, 'e2e_cards.pdf');
    check('6c PDF exported (400 cards, 100 pages)', fs.existsSync(pdf) && /Exported 400 cards on 100 pages/.test(res), res.replace(/\n/g, ' '));
    await shot('41_export_done');
    const csv = path.join(OUT, 'e2e_cards.csv');
    nextSave = csv; await click('[data-cact="exportCsv"]'); await sleep(1500); nextSave = null;
    check('6d CSV backup exported', fs.existsSync(csv) && fs.readFileSync(csv, 'utf8').split(/\r?\n/).filter(Boolean).length >= 401, csv);
  });

  // ---------------------------------------------------------------- R. Bingo Blackout results (v2.2)
  await step('R results', async () => {
    const PRIZES = { h: '₱300', v: '₱300', d: '₱400', th: '₱500', tv: '₱500', lp: '₱1200', lh: '₱1000', la: '₱1500', ls: '₱2000', le: '2000', lf: '₱2000', lz: '₱1000', n8: '₱2500', x: '₱800', e: '₱1800', b: '₱20,000' };
    const pats = ph.bingo.snapshot().config.patterns;
    check('R1 Two Lines split into Two Horizontal Lines + Two Vertical Lines (₱500 each)', !pats.some((p) => p.id === 't') && pats.find((p) => p.id === 'th').prizeName === '₱500' && pats.find((p) => p.id === 'tv').prizeName === '₱500', pats.map((p) => p.name).join(', '));
    for (const [id, prizeName] of Object.entries(PRIZES)) ph.bingo.dispatch('updatePattern', { pattern: { id, prizeName } });
    await tab('BINGO', 'patterns'); await sleep(300);
    const order = await js(`[...document.querySelectorAll('.prow2 b')].map((b) => b.textContent)`);
    check('R2 Patterns & prizes sorted highest prize first', order[0] === 'Full House / Blackout' && order[1] === 'Number 8' && order.indexOf('Two Horizontal Lines') + 1 === order.indexOf('Two Vertical Lines') && order[order.length - 1] === 'Single Line – Vertical', order.join(' > '));
    await shot('70_patterns_sorted'); await audit('patterns_sorted');
    ph.bingo.dispatch('updatePattern', { pattern: { id: 'h', prizeName: '₱3000' } }); await sleep(300);
    const order2 = await js(`[...document.querySelectorAll('.prow2 b')].map((b) => b.textContent)`);
    check('R3 changing a prize re-sorts the list', order2[1] === 'Single Line – Horizontal', order2.slice(0, 3).join(' > '));
    ph.bingo.dispatch('updatePattern', { pattern: { id: 'h', prizeName: '₱300' } });

    // Play a full round in the app with the 400 generated cards: call until the first card has every number.
    const proj = await ph.cards.request('results.cards');
    const cells = (c) => [].concat(...c.grid);
    ph.bingo.dispatch('resetGame'); ph.bingo.dispatch('newGame', { patternId: 'b' }); ph.bingo.dispatch('start');
    const set = new Set(); let blackout = null; let seed = 7;
    const order75 = Array.from({ length: 75 }, (_, i) => i + 1).sort(() => ((seed = (seed * 9301 + 49297) % 233280) / 233280) - 0.5);
    for (const n of order75) { ph.bingo.dispatch('call', { n }); set.add(n); blackout = proj.cards.find((c) => cells(c).every((v) => v === 0 || set.has(v))); if (blackout) break; }
    ph.bingo.dispatch('pause', { checkingCard: true });
    const d = ph.bingo.dispatch('declare', { names: ['Blackout Winner'], cells: cells(blackout) });
    // Naive independent count (rows / columns from the marked board) for the two-line patterns.
    const marks = (c) => c.grid.map((row, r) => row.map((v, k) => (r === 2 && k === 2) || set.has(v)));
    const rowsDone = (m) => m.filter((row) => row.every(Boolean)).length, colsDone = (m) => [0, 1, 2, 3, 4].filter((k) => m.every((row) => row[k])).length;
    const naive = { th: 0, tv: 0, h: 0, v: 0 };
    for (const c of proj.cards) { const m = marks(c); if (rowsDone(m) >= 2) naive.th++; if (colsDone(m) >= 2) naive.tv++; if (rowsDone(m) >= 1) naive.h++; if (colsDone(m) >= 1) naive.v++; }
    // A second player claims a prize during the game (Check card & assign prize) – the results must agree.
    const claim = proj.cards.find((c) => c !== blackout && rowsDone(marks(c)) >= 2);
    const ap = ph.bingo.dispatch('assignPrize', { player: 'Second Player', cells: cells(claim) });
    ph.bingo.dispatch('end');
    check('R4 round played to the first Full Blackout and saved', d.ok && ap.ok && ph.bingo.snapshot().history.slice(-1)[0].called.length === set.size, `${set.size} calls, card ${blackout.label}`);

    await tab('BINGO', 'results');
    await wait(`Results.state().result && !Results.state().busy`, 60000, 'results computed');
    const r = await js(`(() => { const r = Results.state().result; return { status: r.status, s: r.summary, p: Object.fromEntries(r.patterns.map((p) => [p.id, [p.completed, p.percent]])), checks: r.checks.map((c) => c.name + ':' + c.status), rec: r.recorded.map((x) => x.status), sum: r.awards.reduce((t, a) => t + a.value, 0), multi: r.cards.filter((c) => c.completed.length > 1).length }; })()`);
    check('R5 results status PASSED (incl. independent recomputation)', r.status === 'PASSED' && r.checks.includes('Independent recomputation:PASS'), r.checks.join(' | '));
    check('R6 first Full Blackout = the declared card, on the last call', r.s.blackoutCall === set.size && r.s.blackoutCards.includes(blackout.label), JSON.stringify([r.s.blackoutCall, r.s.blackoutCards]));
    check('R7 two-line and single-line counts match a naive row/column count', ['th', 'tv', 'h', 'v'].every((k) => r.p[k][0] === naive[k]), JSON.stringify({ app: { th: r.p.th[0], tv: r.p.tv[0], h: r.p.h[0], v: r.p.v[0] }, naive }));
    check('R8 percentages use the 400 participating cards', r.p.th[1] === Math.round(naive.th / 400 * 10000) / 100, `${r.p.th[0]} / 400 = ${r.p.th[1]}%`);
    check('R9 one prize per card; total = sum of the individual prizes', r.s.prizesAwarded === r.s.winningCards && r.sum === r.s.totalPrize && r.multi > 0, `${r.s.prizesAwarded} prizes, ₱${r.s.totalPrize}, ${r.multi} cards completed 2+ patterns`);
    check('R10 prizes recorded during the game agree', r.rec.length === 2 && r.rec.every((x) => x === 'MATCHES'), r.rec.join(','));
    await sleep(1200); await shot('71_results'); await audit('results');
    await js(`document.querySelector('.content').scrollTop = 99999`); await shot('72_results_bottom'); await audit('results_bottom');
    // participating cards 1-200: the denominator changes
    await setVal('#rs-part', '1-200', 'change');
    await wait(`Results.state().result && !Results.state().busy && Results.state().result.summary && Results.state().result.summary.participating === 200`, 30000, 'participating 200');
    check('R11 participating cards (1-200) used as the denominator', true, '200 cards');
    await setVal('#rs-part', '', 'change');
    await wait(`Results.state().result && !Results.state().busy && Results.state().result.summary && Results.state().result.summary.participating === 400`, 30000, 'participating all');

    await click('.side [data-tab="rexport"]'); await sleep(1500);
    await shot('73_export_results'); await audit('export_results');
    for (const f of ['pdf', 'xlsx', 'csv']) {
      const out = path.join(OUT, 'round_results.' + f); nextSave = out;
      await click(`[data-ract="exp"][data-f="${f}"]`);
      const t = Date.now(); while (!fs.existsSync(out) && Date.now() - t < 60000) await sleep(200); await sleep(300); nextSave = null;
      const head = fs.existsSync(out) ? fs.readFileSync(out).subarray(0, 4).toString('latin1') : '';
      check(`R12 results exported as ${f.toUpperCase()}`, f === 'pdf' ? head === '%PDF' : f === 'xlsx' ? head.startsWith('PK') : fs.readFileSync(out, 'utf8').split(/\r?\n/).filter(Boolean).length === 401, out);
    }
    const game = path.join(OUT, 'round_game.json'); nextSave = game; await click('[data-ract="saveGame"]'); await sleep(800); nextSave = null;
    const before = await js(`JSON.stringify({ s: Results.state().result.summary, p: Results.state().result.patterns, a: Results.state().result.awards })`);
    nextOpen = game; await click('[data-ract="openGame"]');
    await wait(`Results.state().source === 'imported' && Results.state().result && !Results.state().busy`, 30000, 'imported game'); nextOpen = null;
    const after = await js(`JSON.stringify({ s: Results.state().result.summary, p: Results.state().result.patterns, a: Results.state().result.awards })`);
    check('R13 game file saved and reopened: identical results (PC ↔ Android transfer)', fs.existsSync(game) && before === after, `${fs.existsSync(game) ? fs.statSync(game).size : 0} bytes`);
  });

  // ---------------------------------------------------------------- settings + save as
  await step('settings', async () => {
    await click('.side [data-tab="cset"]'); await sleep(400);
    const dd = await C(`C.st.settings.dataDir`);
    check('S1 card data folder is the test folder (separate Bingo storage)', path.resolve(dd) === path.resolve(process.env.PHASES_BINGO_DATA_DIR), dd);
    await shot('50_settings'); await audit('settings');
    const proj = path.join(OUT, 'e2e_saved.phbingo');
    nextSave = proj; await click('[data-cact="saveProjectAs"]'); await sleep(1500); nextSave = null;
    check('S2 project “Save as” writes the file', fs.existsSync(proj), proj);
  });

  // ---------------------------------------------------------------- 7. old projects reopen
  const opened = async (file, label) => {
    nextOpen = file; await click('[data-cact="openProject"]');
    await wait(`Cards.state().st.path && Cards.state().st.path.toLowerCase() === ${JSON.stringify(file.toLowerCase())}`, 30000, label);
    nextOpen = null; await sleep(500);
    await js(`document.querySelectorAll('#modal button.primary').forEach((b) => b.click())`); await sleep(200);
    return C(`({ n: C.st.cardCount, ok: C.st.report && C.st.report.ok, name: C.st.name, logo: !!C.design.header.logo_png_b64 })`);
  };
  await step('7 reopen v1.0 project', async () => {
    const r = await opened(path.join(OUT, 'old_v1_0.phbingo'), 'v1.0 project');
    check('7a project from Bingo Generator v1.0 reopens with its cards and validates', r.n === 400 && r.ok, JSON.stringify(r));
    await click('.side [data-tab="cprev"]');
    await wait(`(document.querySelector('#cb-pimg') || {}).src && document.querySelector('#cb-pimg').src.startsWith('data:image')`, 30000, 'old card preview');
    await shot('60_old_project_preview');
  });
  const userCopy = path.join(OUT, 'user_project_copy.phbingo');
  if (fs.existsSync(userCopy)) await step('7 reopen user project copy', async () => {
    await click('.side [data-tab="cgen"]'); await sleep(200);
    const r = await opened(userCopy, 'user project copy');
    check('7b copy of the real saved project (v1.1) reopens and validates', r.n > 0 && r.ok, JSON.stringify(r));
  });
  const userTpls = fs.readdirSync(OUT).filter((f) => f.startsWith('user_template_') && f.endsWith('.phdesign'));
  for (const f of userTpls) await step('7 user template ' + f, async () => {
    await click('.side [data-tab="cdesign"]'); await sleep(300);
    nextOpen = path.join(OUT, f); await click('[data-cact="loadTemplate"]'); await sleep(1500); nextOpen = null;
    const err = await js(`document.querySelector('.toast.err') ? document.querySelector('.toast.err').textContent : ''`);
    check(`7c copy of saved template “${f}” loads`, !err, err || 'loaded');
  });

  // ---------------------------------------------------------------- errors + done
  const errs = await js('window.__errs');
  check('9a no JavaScript errors in the control window', errs.length === 0 && consoleErrors.length === 0, [...errs, ...consoleErrors].join(' | '));
  const low = Object.entries(audits).flatMap(([k, v]) => v.map((x) => `${k}: "${x.text}" ${x.ratio}:1 (${x.fg} on ${x.bg})`));
  check('9b all text meets 4.5:1 contrast (WCAG AA)', low.length === 0, low.length ? low.slice(0, 40).join('\n') : 'all screens OK');
  finish();
}

/* Contrast audit run inside the page: every visible text node vs the colour actually behind it. */
const AUDIT_SRC = `
window.__audit = () => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const mix = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none' && !/url\\(/.test(cs.backgroundImage)) { const m = cs.backgroundImage.match(/rgba?\\([^)]+\\)/g); if (m) { const c = m.map(parse); layers.push({ r: c.reduce((s, x) => s + x.r, 0) / c.length, g: c.reduce((s, x) => s + x.g, 0) / c.length, b: c.reduce((s, x) => s + x.b, 0) / c.length, a: 1 }); break; } } const c = parse(cs.backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    let col = { r: 11, g: 31, b: 23, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) col = mix(layers[i], col); return col; };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const out = []; const seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n.textContent.trim(); if (!t) continue;
    const el = n.parentElement; if (!el || el.closest('.hidden,#modal.hidden,option,script,style,[disabled],:disabled')) continue;
    if (el.closest('label') && el.closest('label').querySelector(':disabled')) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    if (op < 0.6) continue;
    const bg = bgOf(el); let fg = parse(cs.color); fg = mix(fg, bg);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) { const k = t.slice(0, 40) + hex(fg) + hex(bg); if (seen.has(k)) continue; seen.add(k); out.push({ text: t.slice(0, 40), ratio: Math.round(ratio * 100) / 100, fg: hex(fg), bg: hex(bg) }); }
  }
  return out;
};`;
