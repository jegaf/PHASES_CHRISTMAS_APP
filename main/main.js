'use strict';
const { app, BrowserWindow, ipcMain, dialog, screen, powerSaveBlocker, globalShortcut, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { JsonStore } = require('./store');
const { Library } = require('./library');
const { Player } = require('./player');
const { Bingo } = require('./bingo');
const { BingoCards } = require('./bingoCards');

// Keep using the data folder of PHASES Christmas Party (music library, Bingo game state, settings),
// even though the application is now called PHASES CHRISTMAS APP. Nothing is moved or copied.
if (process.env.PHASES_DATA_DIR) app.setPath('userData', process.env.PHASES_DATA_DIR);
else app.setPath('userData', path.join(app.getPath('appData'), 'PHASES Christmas Party'));
app.setAppUserModelId('com.phases.christmasapp');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let control = null, stage = null, quitting = false;
let lib, player, bingo, cards, appStore, appState, cardsClosed = false;
const isTest = !!process.env.PHASES_TEST;

function broadcast(kind, data) {
  for (const w of [control, stage]) if (w && !w.isDestroyed()) w.webContents.send('state', { kind, data });
}
function toStage(kind, data) { if (stage && !stage.isDestroyed()) stage.webContents.send('stage', { kind, data }); }

function externalDisplay() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().find((d) => d.id !== primary.id) || null;
}
function stageInfo() {
  const ext = externalDisplay();
  return { external: ext ? `${ext.label || 'Display'} ${ext.size.width}×${ext.size.height}` : null,
    visible: !!(stage && stage.isVisible()), fullscreen: !!(stage && stage.isFullScreen()) };
}
function placeStage() {
  if (!stage) return;
  const ext = externalDisplay();
  if (ext) {
    stage.setFullScreen(false);
    stage.setBounds(ext.bounds);
    stage.showInactive(); stage.setFullScreen(true);
    if (control) control.focus();
  } else if (stage.isFullScreen() && !appState.stageOnPrimary) {
    stage.setFullScreen(false); stage.hide();
  }
  broadcast('stageInfo', stageInfo());
}

function createWindows() {
  const icon = path.join(__dirname, '..', 'build', 'icon.png');
  const common = { backgroundColor: '#0b1f17', icon: fs.existsSync(icon) ? icon : undefined, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false } };
  stage = new BrowserWindow({ ...common, title: 'PHASES CHRISTMAS APP – Stage', width: 1280, height: 720, show: false });
  stage.loadFile(path.join(__dirname, '..', 'renderer', 'stage.html'));
  stage.on('close', (e) => { if (!quitting) { e.preventDefault(); stage.setFullScreen(false); stage.hide(); broadcast('stageInfo', stageInfo()); } });
  stage.on('enter-full-screen', () => broadcast('stageInfo', stageInfo()));
  stage.on('leave-full-screen', () => broadcast('stageInfo', stageInfo()));

  control = new BrowserWindow({ ...common, title: 'PHASES CHRISTMAS APP', width: 1366, height: 860, minWidth: 980, minHeight: 640, show: false });
  control.loadFile(path.join(__dirname, '..', 'renderer', 'control.html'));
  control.once('ready-to-show', () => { control.maximize(); control.show(); placeStage(); });
  control.on('close', (e) => {
    if (quitting || isTest) return;
    const r = dialog.showMessageBoxSync(control, { type: 'question', buttons: ['Keep running', 'Exit'], defaultId: 0, cancelId: 0,
      title: 'Exit?', message: 'Exit PHASES CHRISTMAS APP?', detail: 'Music and the stage screen will stop. Everything is saved, including your Bingo card project.' });
    if (r !== 1) e.preventDefault(); else quitting = true;
  });
  control.on('closed', () => { quitting = true; app.quit(); });
  for (const w of [control, stage]) {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
  }
  screen.on('display-added', () => setTimeout(placeStage, 800));
  screen.on('display-removed', () => setTimeout(placeStage, 800));
}

const handlers = {
  app: {
    state: () => ({ app: appState, library: lib.snapshot(), player: player.snapshot(), bingo: bingo.snapshot(), stageInfo: stageInfo(), version: app.getVersion(), dataDir: app.getPath('userData') }),
    section: ({ section }) => { appState.section = section; appStore.save(appState); broadcast('app', appState); },
    stageShow: ({ fullscreen }) => {
      const ext = externalDisplay();
      if (ext) stage.setBounds(ext.bounds);
      else { const b = screen.getPrimaryDisplay().workArea; stage.setBounds({ x: b.x + 60, y: b.y + 60, width: Math.round(b.width * 0.6), height: Math.round(b.width * 0.6 * 9 / 16) }); }
      stage.show(); if (fullscreen || ext) stage.setFullScreen(true);
      appState.stageOnPrimary = !ext && !!fullscreen;
      if (ext) control.focus();
      broadcast('stageInfo', stageInfo());
    },
    stageHide: () => { stage.setFullScreen(false); stage.hide(); appState.stageOnPrimary = false; broadcast('stageInfo', stageInfo()); },
    stageView: ({ view }) => { appState.stageShows = view; appStore.save(appState); broadcast('app', appState); },
    openFiles: async () => {
      const r = await dialog.showOpenDialog(control, { title: 'Choose music and video files', properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Music & video', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mkv'] }, { name: 'All files', extensions: ['*'] }] });
      return r.canceled ? [] : r.filePaths;
    },
    openFolder: async () => { const r = await dialog.showOpenDialog(control, { title: 'Choose a folder to import', properties: ['openDirectory'] }); return r.canceled ? [] : r.filePaths; },
    chooseImage: async () => { const r = await dialog.showOpenDialog(control, { title: 'Choose a thumbnail image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] }); return r.canceled ? null : r.filePaths[0]; },
    openDataFolder: () => shell.openPath(app.getPath('userData')),
    exportHistory: async () => {
      const r = await dialog.showSaveDialog(control, { title: 'Export playback history', defaultPath: 'phases-playback-history.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (r.canceled) return null;
      const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const rows = [['Started', 'Finished', 'Title', 'Artist', 'Category', 'Status', 'Listening time (s)']]
        .concat([...lib.d.history].map((h) => [new Date(h.startedAt).toLocaleString(), new Date(h.completedAt).toLocaleString(), h.title, h.artist, h.categoryName, h.status, Math.round(h.playedMs / 1000)]));
      fs.writeFileSync(r.filePath, '﻿' + rows.map((x) => x.map(q).join(',')).join('\r\n'));
      return r.filePath;
    },
  },
  lib: {
    import: ({ paths, categoryId }) => lib.importPaths(paths, categoryId),
    cancelImport: () => lib.cancelImport(),
    update: ({ id, fields }) => lib.update(id, fields),
    setCategory: ({ ids, categoryId }) => lib.setCategory(ids, categoryId),
    reorder: ({ ids }) => lib.reorder(ids),
    remove: ({ ids }) => { player.songsRemoved(ids); lib.remove(ids); player.changed(); },
    addCategory: ({ name }) => lib.addCategory(name),
    renameCategory: ({ id, name }) => lib.renameCategory(id, name),
    deleteCategory: ({ id }) => lib.deleteCategory(id),
    setPlayed: ({ ids, played }) => { const b = lib.setPlayed(ids, played, 'MANUAL'); if (b) player.say(`${ids.length === 1 ? `“${lib.get(ids[0]).title}”` : ids.length + ' items'} marked ${played ? 'PLAYED' : 'UNPLAYED'}`, b); player.changed(); },
    undo: ({ batch }) => { const n = batch != null ? lib.undoBatch(batch) : lib.undoLast(); player.say(n ? 'Undone' : 'Nothing to undo'); player.changed(); },
    resetAll: () => { const b = lib.resetAll(); player.say('All items reset to UNPLAYED', b); player.changed(); },
    resetCategory: ({ id }) => { const b = lib.resetCategory(id); player.say('Category reset to UNPLAYED', b); player.changed(); },
    clearHistory: () => lib.clearHistory(),
    saveThumb: ({ id, dataUrl }) => lib.saveThumbData(id, dataUrl),
    audioOnly: ({ id }) => lib.markAudioOnly(id),
    setThumbFile: ({ id, file }) => lib.setThumbFromFile(id, file),
  },
  player: {
    play: ({ songId, qid }) => player.playSong(songId, { fromQueue: qid }),
    toggle: () => player.togglePlay(), resume: () => player.play(), pause: () => player.pause(), stop: () => player.stop(),
    next: () => player.next(), previous: () => player.previous(), restart: () => player.restart(),
    seek: ({ ms }) => player.seek(ms), volume: ({ v }) => player.setVolume(v), emergency: ({ kind }) => player.emergency(kind),
    markPlayed: () => player.markCurrentPlayed(),
    enqueue: ({ ids, front }) => player.enqueue(ids, { front }), dequeue: ({ qid }) => player.dequeue(qid),
    moveQueue: ({ qids }) => player.moveQueue(qids), clearQueue: () => player.clearQueue(),
    settings: ({ patch }) => player.setSettings(patch),
  },
  bingo: new Proxy({}, { get: (_, action) => (args) => bingo.dispatch(action, args) }),
  cards: {
    // Every Bingo Cards command answers { ok, result } or { ok:false, error } (never throws to the window).
    run: ({ cmd, args }) => cardsWrap(() => cards.request(cmd, args)),
    openProject: ({ dir }) => cardsWrap(async () => {
      const r = await dialog.showOpenDialog(control, { title: 'Open Bingo card project', defaultPath: dir, properties: ['openFile'],
        filters: [{ name: 'Bingo card projects', extensions: ['phbingo'] }] });
      return r.canceled ? null : cards.request('project.open', { path: r.filePaths[0] });
    }),
    openProjectPath: ({ path: p }) => cardsWrap(() => cards.request('project.open', { path: p })),
    saveProjectAs: ({ defaultPath }) => cardsWrap(async () => {
      const r = await dialog.showSaveDialog(control, { title: 'Save Bingo card project as', defaultPath,
        filters: [{ name: 'Bingo card projects', extensions: ['phbingo'] }] });
      return r.canceled ? null : cards.request('project.save', { path: r.filePath });
    }),
    saveTemplate: ({ design, dir }) => cardsWrap(async () => {
      const r = await dialog.showSaveDialog(control, { title: 'Save design template', defaultPath: path.join(dir || '', 'My design.phdesign'),
        filters: [{ name: 'Design templates', extensions: ['phdesign'] }] });
      return r.canceled ? null : cards.request('template.save', { path: r.filePath, design });
    }),
    loadTemplate: ({ dir }) => cardsWrap(async () => {
      const r = await dialog.showOpenDialog(control, { title: 'Load design template', defaultPath: dir, properties: ['openFile'],
        filters: [{ name: 'Design templates', extensions: ['phdesign'] }] });
      return r.canceled ? null : cards.request('template.load', { path: r.filePaths[0] });
    }),
    chooseImage: ({ title }) => cardsWrap(async () => {
      const r = await dialog.showOpenDialog(control, { title: title || 'Choose image', properties: ['openFile'],
        filters: [{ name: 'Images (PNG, JPG)', extensions: ['png', 'jpg', 'jpeg'] }] });
      return r.canceled ? null : cards.request('image.load', { path: r.filePaths[0] });
    }),
    chooseFolder: ({ start }) => cardsWrap(async () => {
      const r = await dialog.showOpenDialog(control, { title: 'Choose export folder', defaultPath: start, properties: ['openDirectory', 'createDirectory'] });
      return r.canceled ? null : r.filePaths[0];
    }),
    exportCsv: ({ defaultPath }) => cardsWrap(async () => {
      const r = await dialog.showSaveDialog(control, { title: 'Export CSV backup', defaultPath, filters: [{ name: 'CSV files', extensions: ['csv'] }] });
      return r.canceled ? null : cards.request('export.csv', { path: r.filePath });
    }),
    exportPdf: ({ folder, filename }) => cardsWrap(async () => {
      if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error('Please choose an existing folder for the PDF.');
      return cards.request('export.pdf', { path: path.join(folder, filename) });
    }),
    fileExists: ({ path: p }) => ({ ok: true, result: !!p && fs.existsSync(p) }),
    openPath: ({ path: p }) => shell.openPath(p),
  },
  // Bingo Blackout round results (renderer/results.js). The engine re-verifies and writes PDF / Excel / CSV.
  results: {
    export: ({ format, data, result, name }) => cardsWrap(async () => {
      const f = { pdf: ['PDF report', 'pdf'], xlsx: ['Excel workbook', 'xlsx'], csv: ['CSV data', 'csv'] }[format];
      if (!f) throw new Error('Unknown format');
      const r = await dialog.showSaveDialog(control, { title: 'Export round results', defaultPath: path.join(app.getPath('documents'), `${name}.${f[1]}`), filters: [{ name: f[0], extensions: [f[1]] }] });
      return r.canceled ? null : cards.request('results.export', { format, data, result, path: r.filePath });
    }),
    saveGame: ({ data, name }) => cardsWrap(async () => {
      const r = await dialog.showSaveDialog(control, { title: 'Save game file', defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'PHASES game file', extensions: ['json'] }] });
      if (r.canceled) return null;
      fs.writeFileSync(r.filePath, JSON.stringify(data));
      return r.filePath;
    }),
    openGame: () => cardsWrap(async () => {
      const r = await dialog.showOpenDialog(control, { title: 'Open a game file', properties: ['openFile'], filters: [{ name: 'PHASES game file', extensions: ['json'] }] });
      return r.canceled ? null : fs.readFileSync(r.filePaths[0], 'utf8');
    }),
  },
};

async function cardsWrap(fn) {
  try { return { ok: true, result: await fn() }; } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
}

function registerIpc() {
  ipcMain.handle('invoke', async (e, area, action, args) => {
    const h = handlers[area] && handlers[area][action];
    if (!h) throw new Error(`Unknown command ${area}.${action}`);
    return h(args || {});
  });
  ipcMain.on('stage:ready', () => { player.stageReady(); });
  ipcMain.on('stage:status', (e, s) => player.onStatus(s));
  ipcMain.on('stage:ended', () => player.onEnded());
  ipcMain.on('stage:error', (e, m) => player.onError(m));
  ipcMain.on('stage:preview', (e, url) => { if (control && !control.isDestroyed()) control.webContents.send('state', { kind: 'preview', data: url }); });
  ipcMain.on('stage:key', (e, key) => {
    if (key === 'Escape' && stage.isFullScreen() && !externalDisplay()) { stage.setFullScreen(false); }
    if (key === 'F11') stage.setFullScreen(!stage.isFullScreen());
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const dataDir = app.getPath('userData');
  appStore = new JsonStore(path.join(dataDir, 'app.json'), () => ({ section: 'MENU', stageShows: 'AUTO', stageOnPrimary: false }));
  appState = appStore.load(); appState.stageOnPrimary = false;
  lib = new Library(dataDir, broadcast);
  player = new Player(dataDir, lib, broadcast, toStage);
  bingo = new Bingo(dataDir, broadcast);
  cards = new BingoCards(app, broadcast);
  cards.start().catch((e) => console.error('Bingo Cards engine:', e.message));
  registerIpc();
  createWindows();
  powerSaveBlocker.start('prevent-display-sleep');
  const keys = { MediaPlayPause: () => player.togglePlay(), MediaNextTrack: () => player.next(), MediaPreviousTrack: () => player.previous(), MediaStop: () => player.stop() };
  for (const [k, fn] of Object.entries(keys)) { try { globalShortcut.register(k, fn); } catch {} }
  if (isTest) global.__phases = { lib, player, bingo, cards, handlers, stage: () => stage, control: () => control };
  // Automated end-to-end test (tests/run_e2e.js): only when PHASES_TEST and PHASES_E2E are set.
  if (isTest && process.env.PHASES_E2E) require(path.resolve(process.env.PHASES_E2E))(global.__phases);
});

app.on('second-instance', () => { if (control) { if (control.isMinimized()) control.restore(); control.focus(); } });
app.on('before-quit', (e) => {
  // Save the Bingo card project and stop the card engine first (asynchronous), then quit for real.
  if (cards && !cardsClosed) { e.preventDefault(); cardsClosed = true; quitting = true; cards.shutdown().finally(() => app.quit()); return; }
  quitting = true; try { player.flush(); lib.flush(); bingo.flush(); appStore.flush(); } catch (e) { console.error(e); } });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
process.on('uncaughtException', (e) => { console.error('Uncaught', e); try { player.flush(); lib.flush(); bingo.flush(); } catch {} });
