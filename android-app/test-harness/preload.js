'use strict';
/* Desktop stand-in for the Java plugin "PhasesNative" (PhasesNativePlugin.java), so the Android web code
   (www/) can be tested on Windows: same method names and results, backed by real files in a temp folder
   and the real Python engine through android_bridge.py. Used only by test-harness/main.js. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const readline = require('readline');
const { pathToFileURL, fileURLToPath } = require('url');

const T = JSON.parse(process.env.PHASES_HARNESS);     // { root, py, pick: { files:[], image, project, template } }
const fwd = (p) => p.replace(/\\/g, '/');
const files = fwd(path.join(T.root, 'files'));
const dataDir = files + '/christmas', bingoDir = files + '/bingo', exportDir = files + '/exports';
const downloads = path.join(T.root, 'Download', 'PHASES');
for (const d of [dataDir, path.join(dataDir, 'media'), path.join(dataDir, 'thumbs'), path.join(dataDir, 'bingo'), path.join(bingoDir, 'projects'), path.join(bingoDir, 'templates'), exportDir, downloads, path.join(T.root, 'cache')]) fs.mkdirSync(d, { recursive: true });

const listeners = new Map();
const emit = (ev, data) => (listeners.get(ev) || []).forEach((cb) => cb(data));
const log = (window.__harnessLog = []);
const fromUri = (u) => (u.startsWith('file:') ? fileURLToPath(u) : u);
const item = (p) => ({ uri: pathToFileURL(p).href, name: path.basename(p) });

let engine = null, pending = [], readyResolve;
function startEngine() {
  if (engine) return engine.ready;
  const proc = spawn(T.py, ['-u', path.join(__dirname, 'engine_host.py'), bingoDir, exportDir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  engine = { proc, ready: new Promise((r, j) => { readyResolve = r; proc.on('error', j); }) };
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.ready) readyResolve({ json: m.ready });
    else if (m.event) emit('engineEvent', { json: JSON.stringify(m.event) });
    else if (m.reply) pending.shift()({ json: m.reply });
  });
  proc.stderr.on('data', (d) => log.push('engine stderr: ' + d));
  return engine.ready;
}

window.__PHASES_TEST_CONVERT = (p) => 'app://localhost/_file_' + p.replace(/\\/g, '/');
window.__PHASES_TEST_APP = { addListener: (ev, cb) => { (listeners.get('app:' + ev) || listeners.set('app:' + ev, []).get('app:' + ev)).push(cb); }, minimizeApp: () => log.push('minimize') };
window.__harnessEmit = emit;
window.__harnessDownloads = downloads;
window.__PHASES_TEST_NATIVE = {
  addListener: (ev, cb) => { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(cb); return Promise.resolve({ remove() {} }); },
  async info() {
    const json = {}; const list = [];
    for (const d of [dataDir, path.join(dataDir, 'bingo')]) for (const f of fs.readdirSync(d)) if (/\.json(\.bak)?$/.test(f)) json[fwd(path.join(d, f))] = fs.readFileSync(path.join(d, f), 'utf8');
    for (const d of [path.join(dataDir, 'media'), path.join(dataDir, 'thumbs'), path.join(bingoDir, 'projects')]) for (const f of fs.readdirSync(d)) list.push(fwd(path.join(d, f)));
    return { dataDir, bingoDir, exportDir, cacheDir: fwd(path.join(T.root, 'cache')), version: '2.2.0', json, files: list };
  },
  async writeJson({ path: p, text }) { fs.mkdirSync(path.dirname(p), { recursive: true }); if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak'); fs.writeFileSync(p + '.tmp', text); fs.renameSync(p + '.tmp', p); },
  async writeText({ path: p, text }) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); },
  async readText({ path: p }) { return { text: fs.readFileSync(p, "utf8") }; },
  async writeBase64({ path: p, data }) { fs.writeFileSync(p, Buffer.from(data, 'base64')); },
  async deleteFile({ path: p }) { try { fs.unlinkSync(p); } catch {} },
  async moveFile({ from, to }) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); },
  async copyUri({ uri, to }) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(fromUri(uri), to); return { path: to }; },
  async importMedia({ uri, dir }) {
    const src = fromUri(uri); const tmp = path.join(dir, `.import_${Date.now()}.tmp`);
    fs.copyFileSync(src, tmp);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
    const mm = await import(pathToFileURL(T.musicMetadata).href);
    let meta = null; try { meta = await mm.parseFile(tmp, { duration: true }); } catch {}
    return { tmp, hash, size: fs.statSync(tmp).size, readable: !!meta, title: meta && meta.common.title, artist: meta && meta.common.artist,
      album: meta && meta.common.album, durationMs: meta ? Math.round((meta.format.duration || 0) * 1000) : 0, hasVideo: false, hasAudio: true };
  },
  async pickFiles({ types }) {
    const t = (types || []).join(',');
    if (/audio|video/.test(t)) return { items: T.pick.files.map(item) };
    if (/image/.test(t)) return { items: [item(T.pick.image)] };
    const next = window.__harnessNextPick; window.__harnessNextPick = null;
    return { items: next ? [item(next)] : [] };
  },
  async pickFolder() { return { items: T.pick.files.map(item) }; },
  async saveToDownloads({ path: p, name }) { const to = path.join(downloads, name); fs.copyFileSync(p, to); return { uri: pathToFileURL(to).href, display: 'Download/PHASES/' + name }; },
  async openUri({ uri }) { log.push('open ' + uri); },
  engineStart: () => startEngine(),
  async engineCall({ json }) { await startEngine(); return new Promise((r) => { pending.push(r); engine.proc.stdin.write(json + '\n'); }); },
  async displayStatus() { return { name: null }; },
  async presentationShow() { throw new Error('No external display'); },
  async stageSend() {},
};
window.addEventListener('beforeunload', () => { try { engine && engine.proc.kill(); } catch {} });
