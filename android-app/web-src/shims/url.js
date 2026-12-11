'use strict';
/* pathToFileURL → a URL the Android WebView can load (Capacitor serves app files at /_capacitor_file_/). */
const { Capacitor } = require('@capacitor/core');
const convert = (p) => (globalThis.__PHASES_TEST_CONVERT ? globalThis.__PHASES_TEST_CONVERT(p) : Capacitor.convertFileSrc('file://' + p));
module.exports = { pathToFileURL: (p) => ({ href: convert(p) }) };
