'use strict';
/* Minimal POSIX "path" for the Android build (Android paths always use "/"). */
function normalize(p) {
  const abs = p.startsWith('/'); const out = [];
  for (const seg of p.split('/')) { if (!seg || seg === '.') continue; if (seg === '..') out.pop(); else out.push(seg); }
  return (abs ? '/' : '') + out.join('/');
}
const join = (...parts) => normalize(parts.filter((x) => x != null && x !== '').join('/'));
const basename = (p, ext) => { const b = String(p).replace(/\/+$/, '').split('/').pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; };
const dirname = (p) => { const s = String(p).replace(/\/+$/, ''); const i = s.lastIndexOf('/'); return i <= 0 ? (i === 0 ? '/' : '.') : s.slice(0, i); };
const extname = (p) => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
const resolve = (...parts) => join(...parts);
module.exports = { join, basename, dirname, extname, resolve, normalize, sep: '/' };
