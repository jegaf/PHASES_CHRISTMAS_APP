'use strict';
/**
 * PHASES CHRISTMAS APP – Android host.
 *
 * On Windows, Electron's main process (main/main.js) holds the library, player, Bingo game and card engine,
 * and the windows talk to it through window.api. On Android everything runs in one WebView, so this file
 * creates the same window.api for the control screen and the stage screen and runs the ORIGINAL main-process
 * modules (main/player.js, main/bingo.js, main/library.js, shared/*) here. Only file access, file dialogs and
 * the second screen are replaced with Android versions (Java plugin "PhasesNative").
 */
const { registerPlugin, Capacitor } = require('@capacitor/core');
const App = window.__PHASES_TEST_APP || require('@capacitor/app').App;
const path = require('path');
const fs = require('fs');
const { JsonStore } = require('./store-android');
const { AndroidLibrary } = require('./library-android');
const { BingoCards } = require('./cards-android');
const { Player } = require('../../main/player');
const { Bingo } = require('../../main/bingo');

// window.__PHASES_TEST_NATIVE / __PHASES_TEST_APP: stand-ins used only by the desktop test harness (test-harness/).
const Native = window.__PHASES_TEST_NATIVE || registerPlugin('PhasesNative');

// The control screen is laid out for at least 1280 px (a laptop); smaller screens show it scaled down.
function fitZoom() { document.documentElement.style.zoom = String(Math.min(1, Math.max(1, window.innerWidth) / 1280)); }
fitZoom(); window.addEventListener('resize', fitZoom);

// ------------------------------------------------------------------ listeners (control, stage frame, external stage)
const controlListeners = new Map();
const stageFrames = [];          // { win, listeners }
let lib, player, bingo, cards, appStore, appState, info;
let resolveReady; const ready = new Promise((r) => { resolveReady = r; });

const STAGE_KIND_PREFIX = 'stage:';
function deliver(map, kind, data) { (map.get(kind) || []).forEach((cb) => { try { cb(data); } catch (e) { console.error(e); } }); }

// The stage that currently plays media and shows the audience view: the built-in frame, or an external display.
const stage = { external: null, externalReady: false, visible: false };
function frameListeners() { return stageFrames.length ? stageFrames[stageFrames.length - 1].listeners : null; }
function externalActive() { return !!(stage.external && stage.externalReady); }

function broadcast(kind, data) {
  deliver(controlListeners, kind, data);
  const fl = frameListeners(); if (fl) deliver(fl, kind, data);
  if (externalActive()) Native.stageSend({ json: JSON.stringify({ t: 'event', kind, data }) }).catch(() => {});
}
function toStage(kind, data) {
  if (externalActive()) Native.stageSend({ json: JSON.stringify({ t: 'event', kind: STAGE_KIND_PREFIX + kind, data }) }).catch(() => {});
  else { const fl = frameListeners(); if (fl) deliver(fl, STAGE_KIND_PREFIX + kind, data); }
}

// ------------------------------------------------------------------ the built-in stage (full-screen layer)
let frame, closeBtn;
function makeStageFrame() {
  frame = document.createElement('iframe');
  frame.id = 'ph-stage'; frame.src = 'stage.html'; frame.setAttribute('allow', 'autoplay; fullscreen');
  closeBtn = document.createElement('button');
  closeBtn.id = 'ph-stage-close'; closeBtn.textContent = '✕ Close stage'; closeBtn.onclick = () => handlers.app.stageHide();
  document.body.appendChild(frame); document.body.appendChild(closeBtn);
  applyStageVisibility();
}
function applyStageVisibility() {
  document.body.classList.toggle('ph-stage-visible', stage.visible && !externalActive());
}
function stageInfo() {
  return { external: stage.external ? stage.external : null, visible: externalActive() || stage.visible, fullscreen: externalActive() || stage.visible };
}
function sendStageInfo() { applyStageVisibility(); broadcast('stageInfo', stageInfo()); }

function onStageReport(type, data, fromExternal) {
  if (!player) return;
  if (!!fromExternal !== externalActive()) {        // a stage that is not in charge: only "ready" matters
    if (type === 'ready' && fromExternal) { stage.externalReady = true; toFrameUnload(); player.stageReady(); sendStageInfo(); }
    return;
  }
  if (type === 'ready') player.stageReady();
  else if (type === 'status') player.onStatus(data);
  else if (type === 'ended') player.onEnded();
  else if (type === 'error') player.onError(data);
  else if (type === 'preview') deliver(controlListeners, 'preview', data);
  else if (type === 'key' && data === 'Escape') handlers.app.stageHide();
}
function toFrameUnload() { const fl = frameListeners(); if (fl) deliver(fl, STAGE_KIND_PREFIX + 'media', { cmd: 'unload' }); }

/** window.api for stage.html in the built-in frame (called by android/stage-api.js inside the frame). */
window.__phStageApi = (win) => {
  const entry = { win, listeners: new Map() };
  stageFrames.push(entry);
  win.addEventListener('unload', () => { const i = stageFrames.indexOf(entry); if (i >= 0) stageFrames.splice(i, 1); });
  return {
    invoke: (area, action, args) => invoke(area, action, args),
    on: (kind, cb) => { if (!entry.listeners.has(kind)) entry.listeners.set(kind, []); entry.listeners.get(kind).push(cb); },
    pathForFile: () => null,
    report: (type, data) => onStageReport(type, data, false),
  };
};

// ------------------------------------------------------------------ helpers for Android file handling
const SUPPORTED_MEDIA = ['audio/*', 'video/*', 'application/ogg', 'video/x-matroska'];
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const safeName = (n, ext) => { let s = String(n || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim(); if (!s) return null; if (ext && !s.toLowerCase().endsWith(ext)) s += ext; return s; };
const published = new Map();     // shown path -> content:// uri (files saved to Downloads/PHASES)
function ask(title, label, value) { return typeof window.promptBox === 'function' ? window.promptBox(title, label, value) : Promise.resolve(window.prompt(label, value)); }
async function pickOne(types) { const r = await Native.pickFiles({ types, multiple: false }); return r.items && r.items[0] ? r.items[0] : null; }
async function pickToCache(types) { const it = await pickOne(types); if (!it) return null; const r = await Native.copyUri({ uri: it.uri, to: path.join(info.cacheDir, 'picked', Date.now() + '_' + safeName(it.name)) }); return { path: r.path, name: it.name }; }
async function publish(p, mime) {
  const r = await Native.saveToDownloads({ path: p, name: baseName(p), mime });
  published.set(r.display, { uri: r.uri, mime }); return r.display;
}

async function cardsWrap(fn) { try { return { ok: true, result: await fn() }; } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; } }

// ------------------------------------------------------------------ commands (same names as main/main.js)
const handlers = {
  app: {
    state: () => ({ app: appState, library: lib.snapshot(), player: player.snapshot(), bingo: bingo.snapshot(), stageInfo: stageInfo(), version: info.version, dataDir: info.dataDir }),
    section: ({ section }) => { appState.section = section; appStore.save(appState); broadcast('app', appState); },
    stageShow: () => {
      if (stage.external && !externalActive()) Native.presentationShow().catch(() => {});
      stage.visible = true; sendStageInfo();
    },
    stageHide: () => { stage.visible = false; sendStageInfo(); },
    stageView: ({ view }) => { appState.stageShows = view; appStore.save(appState); broadcast('app', appState); },
    openFiles: async () => { const r = await Native.pickFiles({ types: SUPPORTED_MEDIA, multiple: true }); return r.items || []; },
    openFolder: async () => { const r = await Native.pickFolder(); return r.items || []; },
    chooseImage: async () => pickOne(['image/jpeg', 'image/png', 'image/webp']),
    openDataFolder: () => broadcast('toast', { message: 'Android keeps the app data inside the app: ' + info.dataDir }),
    exportHistory: async () => {
      const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const rows = [['Started', 'Finished', 'Title', 'Artist', 'Category', 'Status', 'Listening time (s)']]
        .concat([...lib.d.history].map((h) => [new Date(h.startedAt).toLocaleString(), new Date(h.completedAt).toLocaleString(), h.title, h.artist, h.categoryName, h.status, Math.round(h.playedMs / 1000)]));
      const p = path.join(info.exportDir, 'phases-playback-history.csv');
      await Native.writeText({ path: p, text: '﻿' + rows.map((x) => x.map(q).join(',')).join('\r\n') });
      return publish(p, 'text/csv');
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
    run: ({ cmd, args }) => cardsWrap(() => cards.request(cmd, args)),
    openProject: () => cardsWrap(async () => {
      const it = await pickOne(['*/*']); if (!it) return null;
      if (!/\.phbingo$/i.test(it.name)) throw new Error('Please choose a Bingo card project (.phbingo file).');
      // Copied into the app's projects folder, so later saves go to a file the app can write.
      let target = path.join(info.bingoDir, 'projects', safeName(it.name));
      if (fs.existsSync(target)) target = target.replace(/\.phbingo$/i, `_${Date.now()}.phbingo`);
      await Native.copyUri({ uri: it.uri, to: target }); fs.__add(target);
      return cards.request('project.open', { path: target });
    }),
    openProjectPath: ({ path: p }) => cardsWrap(() => cards.request('project.open', { path: p })),
    saveProjectAs: ({ defaultPath }) => cardsWrap(async () => {
      const name = safeName(await ask('Save card project as', 'Project name', baseName(defaultPath).replace(/\.phbingo$/i, '')), '.phbingo');
      if (!name) return null;
      const r = await cards.request('project.save', { path: path.join(info.bingoDir, 'projects', name) });
      try { await publish(r.path, 'application/octet-stream'); } catch {}
      return r;
    }),
    saveTemplate: ({ design }) => cardsWrap(async () => {
      const name = safeName(await ask('Save design template', 'Template name', 'My design'), '.phdesign');
      if (!name) return null;
      const r = await cards.request('template.save', { path: path.join(info.bingoDir, 'templates', name), design });
      try { r.copy = await publish(r.path, 'application/octet-stream'); } catch {}
      return r;
    }),
    loadTemplate: () => cardsWrap(async () => { const f = await pickToCache(['*/*']); return f ? cards.request('template.load', { path: f.path }) : null; }),
    chooseImage: () => cardsWrap(async () => { const f = await pickToCache(['image/png', 'image/jpeg']); return f ? cards.request('image.load', { path: f.path }) : null; }),
    chooseFolder: () => cardsWrap(async () => { broadcast('toast', { message: 'On Android, exported files are saved in Download/PHASES.' }); return 'Download/PHASES'; }),
    exportCsv: ({ defaultPath }) => cardsWrap(async () => {
      const r = await cards.request('export.csv', { path: path.join(info.exportDir, baseName(defaultPath) || 'PHASES_BINGO_CARDS_backup.csv') });
      r.path = await publish(r.path, 'text/csv'); return r;
    }),
    exportPdf: ({ filename }) => cardsWrap(async () => {
      const r = await cards.request('export.pdf', { path: path.join(info.exportDir, safeName(filename, '.pdf') || 'PHASES_BINGO_CARDS.pdf') });
      r.path = await publish(r.path, 'application/pdf'); return r;
    }),
    fileExists: () => ({ ok: true, result: false }),      // Downloads never overwrites: Android adds (1), (2) ...
    openPath: ({ path: p }) => {
      const pub = published.get(p);
      if (pub) return Native.openUri({ uri: pub.uri, mime: pub.mime }).catch((e) => broadcast('toast', { message: e.message }));
      broadcast('toast', { message: 'Card data is kept inside the app on Android. Exported files are in Download/PHASES.' });
    },
  },
  // Bingo Blackout round results – same commands as main/main.js; files go to Download/PHASES.
  results: {
    export: ({ format, data, result, name }) => cardsWrap(async () => {
      const mime = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv' }[format];
      if (!mime) throw new Error('Unknown format');
      const r = await cards.request('results.export', { format, data, result, path: path.join(info.exportDir, safeName(name, '.' + format)) });
      r.path = await publish(r.path, mime); return r;
    }),
    saveGame: ({ data, name }) => cardsWrap(async () => {
      const p = path.join(info.exportDir, safeName(name, '.json'));
      await Native.writeText({ path: p, text: JSON.stringify(data) });
      return publish(p, 'application/json');
    }),
    openGame: () => cardsWrap(async () => {
      const f = await pickToCache(['application/json', 'text/plain', 'application/octet-stream', '*/*']); if (!f) return null;
      return (await Native.readText({ path: f.path })).text;
    }),
  },
};

async function invoke(area, action, args) {
  await ready;
  const h = handlers[area] && handlers[area][action];
  if (!h) throw new Error(`Unknown command ${area}.${action}`);
  return h(args || {});
}

// ------------------------------------------------------------------ window.api for the control screen
window.api = {
  invoke,
  on: (kind, cb) => { if (!controlListeners.has(kind)) controlListeners.set(kind, []); controlListeners.get(kind).push(cb); },
  pathForFile: () => null,          // no drag & drop of files on Android
  report: () => {},
};

// ------------------------------------------------------------------ start-up
async function start() {
  info = await Native.info();      // folders, version, every saved JSON file and the list of media/thumbnail files
  JsonStore.init(Native, info.json || {});
  fs.__init(Native, info.files || []);
  appStore = new JsonStore(path.join(info.dataDir, 'app.json'), () => ({ section: 'MENU', stageShows: 'AUTO', stageOnPrimary: false }));
  appState = appStore.load(); appState.stageOnPrimary = false;
  lib = new AndroidLibrary(info.dataDir, broadcast, Native);
  player = new Player(info.dataDir, lib, broadcast, toStage);
  bingo = new Bingo(info.dataDir, broadcast);
  cards = new BingoCards(Native, broadcast, info.bingoDir);
  cards.start().catch((e) => console.error('Bingo Cards engine:', e.message));
  resolveReady();
  makeStageFrame();

  // external display (HDMI, USB-C, wireless display): the stage moves there automatically, like on Windows
  Native.addListener('display', (d) => {
    stage.external = d && d.name ? d.name : null;
    if (!stage.external) { const was = stage.externalReady; stage.externalReady = false; if (was) player.stageReady(); }
    else Native.presentationShow().catch(() => {});
    sendStageInfo();
  });
  Native.addListener('stageMessage', (e) => {
    let m; try { m = JSON.parse(e.json); } catch { return; }
    if (m.t === 'report') onStageReport(m.type, m.data, true);
    else if (m.t === 'invoke') invoke(m.area, m.action, m.args)
      .then((result) => Native.stageSend({ json: JSON.stringify({ t: 'reply', id: m.id, ok: true, result }) }))
      .catch((err) => Native.stageSend({ json: JSON.stringify({ t: 'reply', id: m.id, ok: false, error: String(err && err.message || err) }) }));
  });
  Native.displayStatus().then((d) => { if (d && d.name) { stage.external = d.name; Native.presentationShow().catch(() => {}); sendStageInfo(); } }).catch(() => {});

  const flushAll = () => { try { player.flush(); lib.flush(); bingo.flush(); appStore.flush(); } catch (e) { console.error(e); } cards.shutdown(); };
  App.addListener('pause', flushAll);
  App.addListener('appStateChange', (s) => { if (!s.isActive) flushAll(); });
  App.addListener('backButton', () => {
    const m = document.getElementById('modal');
    if (m && !m.classList.contains('hidden')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    if (stage.visible) { handlers.app.stageHide(); return; }
    const home = document.querySelector('#top [data-sec="MENU"]');
    if (appState.section !== 'MENU' && home) { home.click(); return; }
    App.minimizeApp();
  });
}
start().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;background:#300;color:#fff;padding:30px;z-index:99999;font:16px sans-serif">PHASES CHRISTMAS APP could not start:<br><br>${String(e && e.message || e)}</div>`);
});
// For the desktop test harness only (as global.__phases is on Windows in test mode).
if (window.__PHASES_TEST_NATIVE) window.__phases = { handlers, get lib() { return lib; }, get player() { return player; }, get bingo() { return bingo; }, get cards() { return cards; }, stage };
