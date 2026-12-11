'use strict';
/* window.api for stage.html on Android.
   - Inside the app (full-screen layer): talks directly to the host in the parent page.
   - On an external display (Android "Presentation" WebView): messages go through Java (PhasesStageBridge). */
(function () {
  if (window.PhasesStageBridge) {
    const listeners = new Map(); const pending = new Map(); let nextId = 1;
    const post = (m) => window.PhasesStageBridge.post(JSON.stringify(m));
    window.__phFromHost = (m) => {
      if (m.t === 'reply') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); } return; }
      if (m.t === 'event') (listeners.get(m.kind) || []).forEach((cb) => { try { cb(m.data); } catch (e) { console.error(e); } });
    };
    window.api = {
      invoke: (area, action, args) => new Promise((resolve, reject) => { const id = nextId++; pending.set(id, { resolve, reject }); post({ t: 'invoke', id, area, action, args }); }),
      on: (kind, cb) => { if (!listeners.has(kind)) listeners.set(kind, []); listeners.get(kind).push(cb); },
      pathForFile: () => null,
      report: (type, data) => post({ t: 'report', type, data }),
    };
    document.documentElement.classList.add('ph-external');
  } else {
    window.api = window.parent.__phStageApi(window);
  }
})();
