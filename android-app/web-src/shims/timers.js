// Node timers have .unref(); browser timers are plain numbers. Injected into the bundle in place of setInterval.
export function setInterval(fn, ms) {
  const id = globalThis.setInterval(fn, ms);
  return { unref() { return this; }, ref() { return this; }, valueOf() { return id; } };
}
export function clearInterval(t) { globalThis.clearInterval(t && typeof t === 'object' ? t.valueOf() : t); }
