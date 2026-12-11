'use strict';
/* The few synchronous "fs" calls the shared main-process code makes, served from an index of the
   app's files that is loaded at start-up. Writes and deletes go to the native side (Java) in the background. */
const files = new Set();
let native = null;
module.exports = {
  __init(nativePlugin, list) { native = nativePlugin; list.forEach((f) => files.add(f)); },
  __add(p) { files.add(p); },
  __remove(p) { files.delete(p); },
  existsSync: (p) => files.has(p),
  mkdirSync: () => {},
  unlinkSync: (p) => { files.delete(p); if (native) native.deleteFile({ path: p }).catch(() => {}); },
};
