'use strict';
/**
 * Prepares the Android app from the Windows app's sources (nothing is duplicated by hand):
 *  - www/            the control screen (index.html), stage screen, styles and shared code from ../renderer and ../shared
 *  - www/android/    host.js = the original main-process modules bundled for the WebView, plus the stage bridge
 *  - android/app/src/main/python/   the original Python card engine (../engine) + android_bridge.py
 * Run:  node build-web.js
 */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(__dirname, 'www');
const SRC = path.join(__dirname, 'web-src');
const PY_OUT = path.join(__dirname, 'android', 'app', 'src', 'main', 'python');

const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
const copyDir = (from, to, skip = () => false) => {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, skip); else fs.copyFileSync(a, b);
  }
};

// Capacitor adds its bridge as an inline script, so inline scripts must be allowed on Android.
// Media and pictures come from the app's own server (https://localhost), i.e. 'self'.
const CSP = `default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'`;
function adaptHtml(html, { head = '', beforeScripts = '' }) {
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
  html = html.replace(/\.\.\/shared\//g, 'shared/');
  html = html.replace(/<\/head>/, `${head}</head>`);
  const firstScript = html.indexOf('<script');
  return html.slice(0, firstScript) + beforeScripts + html.slice(firstScript);
}

async function main() {
  rm(WWW);
  fs.mkdirSync(path.join(WWW, 'android'), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'renderer'))) {
    if (f.endsWith('.html')) continue;
    fs.copyFileSync(path.join(ROOT, 'renderer', f), path.join(WWW, f));
  }
  copyDir(path.join(ROOT, 'shared'), path.join(WWW, 'shared'));
  fs.copyFileSync(path.join(ROOT, 'build', 'icon.png'), path.join(WWW, 'icon.png'));
  fs.copyFileSync(path.join(SRC, 'android.css'), path.join(WWW, 'android', 'android.css'));
  fs.copyFileSync(path.join(SRC, 'stage-api.js'), path.join(WWW, 'android', 'stage-api.js'));

  const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no, viewport-fit=cover">';
  const control = fs.readFileSync(path.join(ROOT, 'renderer', 'control.html'), 'utf8');
  fs.writeFileSync(path.join(WWW, 'index.html'), adaptHtml(control, {
    head: `${viewport}<link rel="stylesheet" href="android/android.css">`,
    beforeScripts: '<script src="android/host.js"></script>\n',
  }));
  const stage = fs.readFileSync(path.join(ROOT, 'renderer', 'stage.html'), 'utf8');
  fs.writeFileSync(path.join(WWW, 'stage.html'), adaptHtml(stage, {
    head: viewport, beforeScripts: '<script src="android/stage-api.js"></script>\n',
  }));

  // The original main-process modules, bundled for the WebView. Node modules are replaced by small Android shims.
  const shim = (n) => path.join(SRC, 'shims', n);
  const androidPlugin = {
    name: 'phases-android',
    setup(b) {
      const map = { fs: shim('fs.js'), path: shim('path.js'), url: shim('url.js'), crypto: shim('empty.js'), 'music-metadata': shim('empty.js') };
      b.onResolve({ filter: /^(fs|path|url|crypto|music-metadata)$/ }, (a) => ({ path: map[a.path] }));
      b.onResolve({ filter: /^\.\/store$/ }, (a) => (a.importer.startsWith(path.join(ROOT, 'main')) ? { path: path.join(SRC, 'store-android.js') } : undefined));
    },
  };
  await esbuild.build({
    entryPoints: [path.join(SRC, 'host.js')], outfile: path.join(WWW, 'android', 'host.js'),
    bundle: true, format: 'iife', platform: 'browser', target: ['chrome100'], charset: 'utf8',
    inject: [shim('timers.js')], plugins: [androidPlugin], logLevel: 'warning',
    nodePaths: [path.join(__dirname, 'node_modules')],
  });

  // Python card engine (unchanged) for Chaquopy
  rm(PY_OUT);
  fs.mkdirSync(PY_OUT, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'engine', 'engine_server.py'), path.join(PY_OUT, 'engine_server.py'));
  copyDir(path.join(ROOT, 'engine', 'phases_bingo'), path.join(PY_OUT, 'phases_bingo'), (n) => n === '__pycache__' || n.endsWith('.pyc'));
  fs.copyFileSync(path.join(SRC, 'android_bridge.py'), path.join(PY_OUT, 'android_bridge.py'));
  console.log('Android web files ready in www/ and Python engine in android/app/src/main/python/');
}

main().catch((e) => { console.error(e); process.exit(1); });
