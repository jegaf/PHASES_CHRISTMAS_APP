'use strict';
/**
 * Desktop test of the Android web app (www/), run in Electron with a stand-in for the Java plugin
 * (preload.js) and the real Python engine via android_bridge.py. Checks the Android-specific host
 * code: start-up, saved data, media import + playback through the in-app stage, the live Bingo game,
 * 400 cards, PDF export to Download/PHASES on long bond paper, save-as and restart.
 *   ..\node_modules\.bin\electron test-harness\main.js      (from the android-app folder)
 */
const { app, BrowserWindow, protocol, net } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'phases_android_web_'));
const SHOTS = path.join(OUT, 'shots'); fs.mkdirSync(SHOTS);
const results = []; const errors = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail != null ? '  — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a 3-second 440 Hz tone and the app icon as test files
function wav(file) {
  const rate = 22050, n = rate * 3, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 8000), 44 + i * 2);
  fs.writeFileSync(file, buf);
}
const tone = path.join(OUT, 'Jingle Bells - PHASES Test.wav'); wav(tone);
process.env.PHASES_HARNESS = JSON.stringify({
  root: path.join(OUT, 'device'), py: path.resolve(ROOT, '..', 'engine', '.venv', 'Scripts', 'python.exe'),
  musicMetadata: require.resolve('music-metadata', { paths: [path.resolve(ROOT, '..')] }),
  pick: { files: [tone], image: path.resolve(ROOT, '..', 'build', 'icon.png') },
});

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

async function run(win) {
  const wc = win.webContents;
  wc.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = async (code, ms = 60000, label) => {
    const t = Date.now(); let last;
    while (Date.now() - t < ms) { try { last = await js(code); if (last) return last; } catch (e) { last = e.message; } await sleep(150); }
    throw new Error('Timed out: ' + (label || code) + ' (last: ' + last + ')');
  };
  const click = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('not found: ${sel}'); el.click(); return 1; })()`);
  const shot = async (n) => { await sleep(300); fs.writeFileSync(path.join(SHOTS, n + '.png'), (await win.capturePage()).toPNG()); };
  const step = async (n, fn) => { try { await fn(); } catch (e) { check(n, false, e.message); } };

  await step('A start-up', async () => {
    await wait(`!!(window.__phases && window.__phases.player && document.querySelector('.menu .tile'))`, 30000, 'menu');
    const r = await js(`({ title: document.title, tiles: document.querySelectorAll('.menu .tile').length, stage: !!document.querySelector('#ph-stage') })`);
    check('A1 app starts and shows the main menu with 3 tiles', r.tiles === 3 && r.title === 'PHASES CHRISTMAS APP', JSON.stringify(r));
    check('A2 built-in stage layer created (hidden)', r.stage && !(await js(`document.body.classList.contains('ph-stage-visible')`)));
    await wait(`typeof Cards !== 'undefined' && Cards.state().ready`, 60000, 'card engine');
    check('A3 Python card engine started through android_bridge.py', true);
    await shot('01_menu');
  });

  await step('B media', async () => {
    await js(`__phases.handlers.app.openFiles().then((items) => __phases.handlers.lib.import({ paths: items, categoryId: null })); 0`);
    await wait(`__phases.lib.snapshot().songs.length === 1 && __phases.lib.snapshot().importing.finished`, 30000, 'import');
    const s = await js(`(() => { const s = __phases.lib.snapshot().songs[0]; return { title: s.title, artist: s.artist, ms: s.durationMs, cat: s.categoryName, available: s.available, url: s.url }; })()`);
    check('B1 import: copied into the app, title/artist from the file name (as on Windows), duration read', s.available && s.ms > 2900 && s.ms < 3100 && /Jingle Bells/.test(s.title + s.artist) && /PHASES Test/.test(s.title + s.artist), JSON.stringify(s));
    check('B2 Christmas song auto-sorted into "Christmas Songs"', s.cat === 'Christmas Songs', s.cat);
    await js(`__phases.handlers.app.openFiles().then((items) => __phases.handlers.lib.import({ paths: items })); 0`);
    await wait(`__phases.lib.snapshot().importing.finished && __phases.lib.snapshot().importing.duplicates === 1`, 30000, 'dup');
    check('B3 importing the same file again is detected as a duplicate (SHA-256)', (await js(`__phases.lib.snapshot().songs.length`)) === 1);
    const id = await js(`__phases.lib.snapshot().songs[0].id`);
    await js(`__phases.handlers.player.play({ songId: ${id} }); 0`);
    await wait(`__phases.player.snapshot().status && __phases.player.status.playing && __phases.player.status.positionMs > 500`, 15000, 'playing');
    check('B4 playback through the in-app stage (audio element reports progress)', true, await js(`JSON.stringify(__phases.player.status)`));
    await click('#top [data-sec="MEDIA"]'); await sleep(400); await shot('02_media');
    await wait(`__phases.lib.snapshot().history.length === 1`, 15000, 'completed');
    check('B5 song played to the end → marked PLAYED and in history', await js(`__phases.lib.snapshot().songs[0].played === true && __phases.lib.snapshot().history[0].status === 'COMPLETED'`));
    await js(`__phases.handlers.app.stageShow({ fullscreen: true }); 0`); await sleep(400);
    check('B6 "Stage full screen" shows the stage layer', await js(`document.body.classList.contains('ph-stage-visible')`));
    await shot('03_stage');
    await js(`document.getElementById('ph-stage-close').click(); 0`); await sleep(200);
    check('B7 "Close stage" hides it again', !(await js(`document.body.classList.contains('ph-stage-visible')`)));
  });

  await step('C bingo game', async () => {
    const r = await js(`(() => { const b = __phases.bingo; const pid = b.snapshot().config.patterns.find((p) => p.enabled).id;
      b.dispatch('newGame', { patternId: pid }); b.dispatch('start'); const a = b.dispatch('call', { n: 5 }); const d = b.dispatch('call', { n: 5 }); b.dispatch('call', { n: 33 });
      return { a: a.ok, dup: d.ok, called: b.snapshot().current.called.join(',') }; })()`);
    check('C1 live Bingo game: start, call numbers, duplicate refused', r.a && r.dup === false && r.called === '5,33', JSON.stringify(r));
    await click('#top [data-sec="BINGO"]'); await sleep(400); await shot('04_bingo');
  });

  await step('D cards', async () => {
    await click('#top [data-sec="MENU"]'); await sleep(200); await click('.menu .tile.cards'); await sleep(500);
    await click('#cb-genbtn');
    await wait(`Cards.state().st.cardCount === 400 && !Cards.state().busy`, 180000, '400 cards');
    check('D1 400 cards generated and validated', await js(`Cards.state().st.report.ok && Cards.state().st.report.unique === 400`));
    await click('.side [data-tab="cdesign"]');
    await wait(`(document.querySelector('#cb-img') || {}).src && document.querySelector('#cb-img').src.startsWith('data:image/png')`, 30000, 'design preview');
    check('D2 card preview picture (PDF → PNG through the Android path)', true);
    await click('[data-cdt="header"]'); await sleep(150);
    await click('[data-cact="uploadImage"][data-cimg="logo"]');
    await wait(`(Cards.state().design.header.logo_png_b64 || '').length > 100`, 20000, 'logo');
    check('D3 logo chosen with the Android image picker', true);
    await shot('05_design');
    await click('.side [data-tab="cexport"]');
    await wait(`!!document.querySelector('#cb-page img')`, 30000, 'page preview');
    await js(`(() => { const s = document.querySelector('#cb-paper'); s.value = 'long'; s.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
    await wait(`document.querySelector('#cb-layout').textContent.includes('107.95 × 165.1 mm')`, 20000, 'long bond');
    await click('#cb-ebtn');
    await wait(`/Exported|failed|✖/.test(Cards.state().exp.result || '') && !Cards.state().busy`, 240000, 'export');
    const res = await js(`Cards.state().exp.result`);
    const dl = await js(`window.__harnessDownloads`);
    const pdf = path.join(dl, 'PHASES_BINGO_CARDS.pdf');
    check('D4 PDF exported and copied to Download/PHASES', /Exported 400 cards on 100 pages/.test(res) && /Download\/PHASES\/PHASES_BINGO_CARDS\.pdf/.test(res) && fs.existsSync(pdf), res.replace(/\n/g, ' '));
    await shot('06_export');
    fs.writeFileSync(path.join(OUT, 'export_path.txt'), pdf);
    // Save as: the name is asked with the app's own dialog
    await js(`setTimeout(() => { const i = document.querySelector('#modal input'); i.value = 'Party 2026'; document.querySelector('#modal .acts button:last-child').click(); }, 400); 0`);
    const r = await js(`__phases.handlers.cards.saveProjectAs({ defaultPath: 'x.phbingo' })`);
    check('D5 Save as: project saved in the app and a copy in Download/PHASES', r.ok && /Party 2026\.phbingo$/.test(r.result.path) && fs.existsSync(path.join(dl, 'Party 2026.phbingo')), JSON.stringify(r).slice(0, 200));
  });

  await step('E back button', async () => {
    await js(`__harnessEmit('app:backButton'); 0`); await sleep(300);
    check('E1 Android Back goes to the main menu first', await js(`!!document.querySelector('.menu .tile')`));
    await js(`__harnessEmit('app:backButton'); 0`); await sleep(200);
    check('E2 Back on the main menu minimises the app (does not quit)', (await js(`__harnessLog.join('|')`)).includes('minimize'));
  });

  await step('F restart keeps everything', async () => {
    await js(`__harnessEmit('app:pause'); 0`); await sleep(2500);
    wc.reload();
    await wait(`!!(window.__phases && window.__phases.player && document.querySelector('.menu, #main'))`, 30000, 'restart');
    await wait(`typeof Cards !== 'undefined' && Cards.state().ready && Cards.state().st && Cards.state().st.cardCount === 400`, 60000, 'cards after restart');
    const r = await js(`({ songs: __phases.lib.snapshot().songs.length, played: __phases.lib.snapshot().songs[0].played, called: __phases.bingo.snapshot().current.called.join(','), cards: Cards.state().st.cardCount, name: Cards.state().st.name })`);
    check('F1 after restart: library, played status, Bingo game and the 400-card project are all restored', r.songs === 1 && r.played && r.called === '5,33' && r.cards === 400, JSON.stringify(r));
  });

  await step('R round results (v2.2)', async () => {
    if (win.isMinimized()) win.restore(); win.show();   // the Back-button test minimised the window; screenshots need it visible
    // Organiser prizes, then a full round played to the first Full Blackout with the 400 generated cards.
    const played = await js(`(async () => {
      const b = __phases.bingo; const P = { h: '₱300', v: '₱300', d: '₱400', th: '₱500', tv: '₱500', lp: '₱1200', lh: '₱1000', la: '₱1500', ls: '₱2000', le: '2000', lf: '₱2000', lz: '₱1000', n8: '₱2500', x: '₱800', e: '₱1800', b: '₱20,000' };
      for (const [id, prizeName] of Object.entries(P)) b.dispatch('updatePattern', { pattern: { id, prizeName } });
      const proj = (await __phases.handlers.cards.run({ cmd: 'results.cards', args: {} })).result;
      b.dispatch('resetGame'); b.dispatch('newGame', { patternId: 'b' }); b.dispatch('start');
      const cells = (c) => [].concat(...c.grid); const set = new Set(); let win = null;
      for (let i = 0; i < 75 && !win; i++) { const n = ((i * 37) % 75) + 1; b.dispatch('call', { n }); set.add(n); win = proj.cards.find((c) => cells(c).every((v) => v === 0 || set.has(v))); }
      b.dispatch('pause', { checkingCard: true }); const d = b.dispatch('declare', { names: ['Winner'], cells: cells(win) }); b.dispatch('end');
      return { ok: d.ok, calls: set.size, card: win.label, two: b.snapshot().config.patterns.filter((p) => p.id === 'th' || p.id === 'tv').length };
    })()`);
    check('R1 Two Horizontal / Two Vertical Lines present; round played to the first Full Blackout', played.ok && played.two === 2, JSON.stringify(played));
    await click('#top [data-sec="BINGO"]'); await sleep(200); await click('.side [data-tab="results"]');
    await wait(`Results.state().result && !Results.state().busy`, 60000, 'results');
    const r = await js(`(() => { const r = Results.state().result; return { status: r.status, ind: r.checks.find((c) => c.name === 'Independent recomputation').status, call: r.summary.blackoutCall, total: r.summary.totalPrize }; })()`);
    check('R2 results computed on Android: PASSED, Python recomputation agrees', r.status === 'PASSED' && r.ind === 'PASS' && r.call === played.calls, JSON.stringify(r));
    await sleep(800); await shot('07_results');
    const dl = await js(`window.__harnessDownloads`);
    const ex = await js(`(async () => { const R = Results.state(); const out = {}; for (const f of ['pdf', 'xlsx', 'csv']) { const x = await __phases.handlers.results.export({ format: f, data: R.data, result: R.result, name: 'PHASES_Bingo_Round_Results' }); out[f] = x.ok ? x.result.path : x.error; } return out; })()`);
    check('R3 PDF, Excel and CSV exported to Download/PHASES', ['pdf', 'xlsx', 'csv'].every((f) => ex[f] === `Download/PHASES/PHASES_Bingo_Round_Results.${f}` && fs.existsSync(path.join(dl, `PHASES_Bingo_Round_Results.${f}`))), JSON.stringify(ex));
    const g = await js(`__phases.handlers.results.saveGame({ data: Results.state().data, name: 'PHASES_Bingo_Round_GameData.json' })`);
    const gameFile = path.join(dl, 'PHASES_Bingo_Round_GameData.json');
    // Same game data, computed by the Windows side (Node + shared/bingoResults.js) – must be identical.
    const BR = require(path.join(__dirname, '..', '..', 'shared', 'bingoResults.js'));
    const winRes = BR.analyze(JSON.parse(fs.readFileSync(gameFile, 'utf8')));
    const andr = JSON.parse(await js(`JSON.stringify(Results.state().result)`));
    const pick = (x) => JSON.stringify({ s: x.summary, p: x.patterns, a: x.awards, c: x.cards });
    check('R4 game file: Windows code gives identical results to Android', g.ok && pick(winRes) === pick(andr), `${fs.statSync(gameFile).size} bytes`);
    fs.copyFileSync(gameFile, path.join(OUT, 'android_round_game.json'));
    await js(`window.__harnessNextPick = ${JSON.stringify(gameFile.replace(/\\/g, '/'))}; document.querySelector('.side [data-tab="rexport"]').click(); 0`); await sleep(400);
    await click('[data-ract="openGame"]');
    await wait(`Results.state().source === 'imported' && Results.state().result && !Results.state().busy`, 30000, 'imported');
    const again = JSON.parse(await js(`JSON.stringify(Results.state().result)`));
    check('R5 game file reopened on Android (picker → readText): identical results', pick(again) === pick(andr));
    await sleep(800); await shot('08_export_results');
  });

  const jsErrors = errors.filter((e) => !/Autofill|DevTools|favicon/i.test(e));
  check('G no JavaScript errors', jsErrors.length === 0, jsErrors.slice(0, 5).join(' | '));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.  Output: ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  app.exit(failed.length ? 1 : 0);
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    const p = decodeURIComponent(u.pathname);
    const file = p.startsWith('/_file_') ? p.slice('/_file_'.length).replace(/^\/([A-Za-z]:)/, '$1') : path.join(WWW, p === '/' ? 'index.html' : p);
    return net.fetch(pathToFileURL(file).href, { headers: req.headers });
  });
  const win = new BrowserWindow({ width: 1366, height: 860, show: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, sandbox: false, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' } });
  win.loadURL('app://localhost/index.html');
  win.webContents.once('did-finish-load', () => run(win).catch((e) => { console.error(e); app.exit(2); }));
  setTimeout(() => { console.error('harness time limit'); app.exit(3); }, 8 * 60000);
});
