'use strict';
/* End-to-end test of PHASES CHRISTMAS APP.
     node tests/run_e2e.js                 → test the source version (electron .)
     node tests/run_e2e.js --exe <path>    → test a built PHASES_CHRISTMAS_APP.exe
   Everything runs in a fresh temporary folder. The real data folders
   (%APPDATA%\PHASES Christmas Party and %APPDATA%\PHASES Bingo Generator) are only READ (copied for the
   "old project reopens" test) and are checked to be unchanged afterwards. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const exeIdx = args.indexOf('--exe');
const exe = exeIdx >= 0 ? path.resolve(args[exeIdx + 1]) : null;
const keep = args.includes('--keep');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'phases_e2e_'));
const OUT = path.join(tmp, 'out'); fs.mkdirSync(OUT, { recursive: true });
const DATA = path.join(tmp, 'xmas_data'); const BDATA = path.join(tmp, 'bingo_data');

// ---- test media: 2-second 440 Hz tone (WAV)
(function writeWav(file) {
  const rate = 22050, n = rate * 2, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), 44 + i * 2);
  fs.writeFileSync(file, buf);
})(path.join(OUT, 'e2e_tone.wav'));

// ---- old projects / templates (copies only)
fs.copyFileSync(path.join(ROOT, 'engine', 'tests', 'fixtures', 'v1_0_sample_project.phbingo'), path.join(OUT, 'old_v1_0.phbingo'));
const appData = process.env.APPDATA || '';
const realBingo = path.join(appData, 'PHASES Bingo Generator');
const realXmas = path.join(appData, 'PHASES Christmas Party');
try {
  const projs = fs.readdirSync(path.join(realBingo, 'projects')).filter((f) => f.endsWith('.phbingo'))
    .map((f) => path.join(realBingo, 'projects', f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (projs.length) fs.copyFileSync(projs[0], path.join(OUT, 'user_project_copy.phbingo'));
} catch {}
try {
  fs.readdirSync(path.join(realBingo, 'templates')).filter((f) => f.endsWith('.phdesign')).slice(0, 5)
    .forEach((f, i) => fs.copyFileSync(path.join(realBingo, 'templates', f), path.join(OUT, `user_template_${i + 1}.phdesign`)));
} catch {}

// ---- fingerprint of the real data folders (must be identical afterwards)
function snapshot(dir) {
  const out = {};
  const walk = (d) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/^(Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|blob_storage|Session Storage|Local Storage|Network|Shared Dictionary|SharedStorage|Crashpad|IndexedDB|WebStorage|Service Worker)$/i.test(e.name)) walk(p); }
      else { const s = fs.statSync(p); out[path.relative(dir, p)] = s.size + '@' + s.mtimeMs; } } };
  walk(dir); return out;
}
const before = { bingo: snapshot(realBingo), xmas: snapshot(realXmas) };

// ---- launch
const env = { ...process.env, PHASES_TEST: '1', PHASES_E2E: path.join(__dirname, 'e2e_driver.js'), PHASES_E2E_DIR: OUT,
  PHASES_DATA_DIR: DATA, PHASES_BINGO_DATA_DIR: BDATA };
delete env.ELECTRON_RUN_AS_NODE;
const cmd = exe || require(path.join(ROOT, 'node_modules', 'electron'));
const cargs = exe ? [] : ['.'];
console.log(`Testing ${exe || 'source (electron .)'}\nTemp folder: ${tmp}\n`);
const t0 = Date.now();
const child = spawn(cmd, cargs, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', (d) => process.stdout.write(d));
child.stderr.on('data', (d) => { const s = d.toString(); if (!/DevTools|GPU|gpu_|Autofill|ffmpeg/i.test(s)) process.stderr.write(s); });
const killer = setTimeout(() => { console.error('Timeout – killing app'); child.kill(); }, 10 * 60000);

child.on('exit', (code) => {
  clearTimeout(killer);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  let res;
  try { res = JSON.parse(fs.readFileSync(path.join(OUT, 'results.json'), 'utf8')); } catch { console.error('No results.json – the app did not finish the test.'); process.exit(2); }
  const extra = [];
  const add = (name, ok, detail) => { extra.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

  add('10 app exited cleanly after the test', code === 0, `exit code ${code}, ${secs} s`);
  // PDF check with pypdf (engine dev environment)
  const py = path.join(ROOT, 'engine', '.venv', 'Scripts', 'python.exe');
  const pdf = path.join(OUT, 'e2e_cards.pdf');
  if (fs.existsSync(py) && fs.existsSync(pdf)) {
    const r = spawnSync(py, ['-I', '-c', `import sys,pypdf
r=pypdf.PdfReader(sys.argv[1]); p=r.pages[0]
w=float(p.mediabox.width)*25.4/72; h=float(p.mediabox.height)*25.4/72
txt=r.pages[0].extract_text() or ''
print(len(r.pages), round(w,1), round(h,1), r.metadata.get('/Author'), '|', r.metadata.get('/Creator'), '|', ('Pattern:' in txt), ('Name:' in txt), ('001' in txt))`, pdf], { encoding: 'utf8' });
    const o = (r.stdout || '').trim(); const parts = o.split(' ');
    add('6e PDF has 100 A4 pages (210 × 297 mm)', parts[0] === '100' && parts[1] === '210.0' && parts[2] === '297.0', o || r.stderr);
    add('8g PDF metadata uses the new product name', /PHASES CHRISTMAS APP/.test(o), o.split(' ').slice(3).join(' '));
    add('6f PDF cards contain Name, Pattern and serial 001', /True True True$/.test(o), o.split('|').pop());
  } else add('6e PDF checked with pypdf', false, 'pypdf or PDF missing');
  // long and short bond PDFs: page size, 100 pages, 4 cards on every page, serials 001-400 in order
  for (const [key, w, h] of [['long', '215.9', '330.2'], ['short', '215.9', '279.4']]) {
    const f = path.join(OUT, `e2e_cards_${key}.pdf`);
    if (!fs.existsSync(py) || !fs.existsSync(f)) { add(`6i ${key} bond PDF checked`, false, 'pypdf or PDF missing'); continue; }
    const r = spawnSync(py, ['-I', '-c', `import sys,re,pypdf
r=pypdf.PdfReader(sys.argv[1]); sizes=set(); four=True; serials=[]
for p in r.pages:
    sizes.add((round(float(p.mediabox.width)*25.4/72,1), round(float(p.mediabox.height)*25.4/72,1)))
    t=' '.join((p.extract_text() or '').split())
    four = four and t.count('Pattern:')==4 and t.count('Name:')==4
    serials += re.findall(r'Card No\\. (\\d{3})', t)
(w,h),=sizes if len(sizes)==1 else ((0,0),)
print(len(r.pages), w, h, four, serials==['%03d'%i for i in range(1,401)])`, f], { encoding: 'utf8' });
    const o = (r.stdout || '').trim();
    add(`6i ${key} bond PDF: 100 pages of ${w} × ${h} mm, 4 complete cards each, serials 001–400`, o === `100 ${w} ${h} True True`, o || r.stderr);
  }
  // the Christmas data was written to the test folder
  add('1f Christmas data saved in its own (test) folder', fs.existsSync(path.join(DATA, 'app.json')) || fs.readdirSync(DATA).length > 0, fs.existsSync(DATA) ? fs.readdirSync(DATA).filter((f) => f.endsWith('.json')).join(', ') : 'missing');
  add('S3 card project autosaved in the separate Bingo folder', fs.existsSync(path.join(BDATA, 'projects')) && fs.readdirSync(path.join(BDATA, 'projects')).length > 0, path.join(BDATA, 'projects'));
  // real user data untouched
  const after = { bingo: snapshot(realBingo), xmas: snapshot(realXmas) };
  for (const k of ['bingo', 'xmas']) {
    const changed = [...new Set([...Object.keys(before[k]), ...Object.keys(after[k])])].filter((f) => before[k][f] !== after[k][f]);
    add(`D${k === 'bingo' ? 1 : 2} real ${k === 'bingo' ? 'PHASES Bingo Generator' : 'PHASES Christmas Party'} data untouched`, changed.length === 0, changed.length ? changed.join(', ') : `${Object.keys(after[k]).length} files unchanged`);
  }
  const all = [...res.results, ...extra];
  const failed = all.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ exe: exe || 'source', all, audits: res.audits, consoleErrors: res.consoleErrors }, null, 2));
  console.log(`\n${all.length - failed.length} of ${all.length} checks passed.  Screenshots: ${path.join(OUT, 'shots')}`);
  if (failed.length) { console.log('\nFAILED:'); failed.forEach((f) => console.log(' - ' + f.name + (f.detail ? '\n     ' + String(f.detail).replace(/\n/g, '\n     ') : ''))); }
  if (!keep && !failed.length) console.log('(temp folder kept for inspection: ' + tmp + ')');
  process.exit(failed.length ? 1 : 0);
});
