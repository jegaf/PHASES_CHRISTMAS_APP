'use strict';
/* Bingo Blackout results – calculation tests (node tests/results_test.js).
 * 1. Hand-worked sample cards (expected answers written out by hand, not computed by the app).
 * 2. A complete simulated round with 400 generated-style cards, checked against a naive third implementation
 *    (counts complete rows / columns directly) and against the Python engine's independent recomputation.
 * Exit code 0 = all passed. */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const R = require('../shared/bingoRules');
const BR = require('../shared/bingoResults');

let passed = 0; const fails = [];
function test(name, fn) { try { fn(); passed++; console.log('  ok  ', name); } catch (e) { fails.push(name); console.log('  FAIL', name, '\n       ', e.message); } }

// The organiser's actual prize list (from the saved event), with Two Lines split into two ₱500 patterns.
const PRIZES = { h: '₱300', v: '₱300', d: '₱400', th: '₱500', tv: '₱500', lp: '₱1200', lh: '₱1000', la: '₱1500', ls: '₱2000', le: '2000',
  lf: '₱2000', lz: '₱1000', n8: '₱2500', x: '₱800', e: '₱1800', b: '₱20,000' };
const patterns = () => R.defaultPatterns().map((p) => ({ ...p, prizeName: PRIZES[p.id] }));
const RULES = { rows: 5, cols: 5, free_center: true, column_ranges: true, min_number: 1, max_number: 75, numbers_per_row: 0 };

// Hand-made card: row r, column c holds c*15 + r + 1 (B 1-5, I 16-20, N 31-35, G 46-50, O 61-65); centre FREE.
const num = (r, c) => c * 15 + r + 1;
const handGrid = () => [0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => (r === 2 && c === 2 ? 0 : num(r, c))));
const rowNums = (r) => [0, 1, 2, 3, 4].filter((c) => !(r === 2 && c === 2)).map((c) => num(r, c));
const colNums = (c) => [0, 1, 2, 3, 4].filter((r) => !(r === 2 && c === 2)).map((r) => num(r, c));
const diagNums = () => [[0, 0], [1, 1], [3, 3], [4, 4]].map(([r, c]) => num(r, c));
const uniq = (a) => [...new Set(a)];
function one(calledNums) {
  const res = BR.analyze({ cards: [{ serial: 1, label: '001', grid: handGrid() }], rules: RULES, called: uniq(calledNums), patterns: patterns() });
  assert.ok(res.summary, res.error);
  return { done: res.cards[0].completed.slice().sort(), prize: res.cards[0].prize, res };
}

console.log('Two-line patterns (hand-worked)');
test('1. exactly two horizontal rows -> Two Horizontal Lines only', () => {
  const r = one([...rowNums(0), ...rowNums(4)]);
  assert.deepStrictEqual(r.done, ['h', 'th']);
  assert.strictEqual(r.prize.patternId, 'th'); assert.strictEqual(r.prize.value, 500);
});
test('2. exactly two vertical columns -> Two Vertical Lines only', () => {
  const r = one([...colNums(0), ...colNums(4)]);
  assert.deepStrictEqual(r.done, ['tv', 'v']);
  assert.strictEqual(r.prize.patternId, 'tv'); assert.strictEqual(r.prize.value, 500);
});
test('3. one row + one column -> neither two-line pattern', () => {
  const r = one([...rowNums(0), ...colNums(0)]);
  assert.deepStrictEqual(r.done, ['h', 'v']);
  assert.strictEqual(r.prize.value, 300);
});
test('4. one row + one diagonal -> neither two-line pattern', () => {
  const r = one([...rowNums(0), ...diagNums()]);
  assert.deepStrictEqual(r.done, ['d', 'h']);
  assert.strictEqual(r.prize.patternId, 'd'); assert.strictEqual(r.prize.value, 400);
});
test('5. three horizontal rows -> Two Horizontal Lines', () => {
  const r = one([...rowNums(0), ...rowNums(1), ...rowNums(4)]);
  assert.deepStrictEqual(r.done, ['h', 'th']);
});
test('6. three vertical columns -> Two Vertical Lines', () => {
  const r = one([...colNums(0), ...colNums(1), ...colNums(4)]);
  assert.deepStrictEqual(r.done, ['tv', 'v']);
});
test('7. two rows + two columns -> both in statistics, ONE prize', () => {
  const r = one([...rowNums(0), ...rowNums(1), ...colNums(3), ...colNums(4)]);
  assert.deepStrictEqual(r.done, ['d', 'h', 'th', 'tv', 'v']);   // main diagonal is complete too: (1,1) row 1, FREE, (4,4) col O
  const st = Object.fromEntries(r.res.patterns.map((p) => [p.id, p]));
  assert.strictEqual(st.th.completed, 1); assert.strictEqual(st.tv.completed, 1);
  assert.strictEqual(r.res.awards.length, 1); assert.strictEqual(r.res.summary.totalPrize, 500);
  assert.strictEqual(st.th.awards + st.tv.awards, 1);
  assert.strictEqual(r.prize.patternId, 'th');   // equal ₱500: same numbers needed (9) -> standard order, horizontal first
});
test('two rows through the FREE centre (rows 2 and 3) count as two lines', () => {
  const r = one([...rowNums(2), ...rowNums(3)]);
  assert.ok(r.done.includes('th') && !r.done.includes('tv'));
});
test('rows 0 & 4 + columns 0 & 4 = Edge/Border: highest prize is Border ₱1800', () => {
  const r = one([...rowNums(0), ...rowNums(4), ...colNums(0), ...colNums(4)]);
  assert.ok(['th', 'tv', 'e', 'h', 'v'].every((k) => r.done.includes(k)));
  assert.strictEqual(r.prize.patternId, 'e'); assert.strictEqual(r.prize.value, 1800);
});
test('live card check (evaluateCard) gives the same prize as the results module', () => {
  const s = { ...R.initialState(), config: { ...R.initialState().config, patterns: patterns() } };
  s.current = { called: uniq([...rowNums(0), ...rowNums(1), ...colNums(3), ...colNums(4)]) };
  const cells = [].concat(...handGrid());
  const ev = R.evaluateCard(s, cells);
  assert.strictEqual(ev.best.patternId, 'th');
  assert.deepStrictEqual(ev.qualifying.map((q) => q.patternId).sort(), ['d', 'h', 'th', 'tv', 'v']);
});

console.log('Pattern list, migration and sorting');
test('Two Lines is replaced by two patterns with their own illustrations', () => {
  const ids = R.defaultPatterns().map((p) => p.id);
  assert.ok(!ids.includes('t') && ids.includes('th') && ids.includes('tv'));
  assert.deepStrictEqual(R.display('TWO_LINES_H'), [5, 6, 7, 8, 9, 15, 16, 17, 18, 19]);
  assert.deepStrictEqual(R.display('TWO_LINES_V').sort((a, b) => a - b), [1, 3, 6, 8, 11, 13, 16, 18, 21, 23]);
  assert.strictEqual(R.variants('TWO_LINES_H').length, 10); assert.strictEqual(R.variants('TWO_LINES_V').length, 10);
});
test('saved v2.1 event: Two Lines prize moves to both new patterns, every other prize unchanged', () => {
  const old = R.defaultPatterns().filter((p) => p.id !== 'th' && p.id !== 'tv').map((p) => ({ ...p, prizeName: PRIZES[p.id] }));
  old.splice(3, 0, { id: 't', kind: 'TWO_LINES', group: 'BASIC', name: 'Two Lines', prizeName: '₱500', enabled: true, prizeDescription: 'cash' });
  const st = R.migrate({ config: { patterns: old, patternsVersion: 2, format: 'CONTINUOUS', tieRule: 'x' }, history: [{ gameNumber: 1 }], current: null, nextGameNumber: 2 });
  const by = Object.fromEntries(st.config.patterns.map((p) => [p.id, p]));
  assert.strictEqual(st.config.patternsVersion, 3);
  assert.strictEqual(by.th.prizeName, '₱500'); assert.strictEqual(by.tv.prizeName, '₱500'); assert.strictEqual(by.th.prizeDescription, 'cash');
  for (const id of Object.keys(PRIZES).filter((k) => k !== 'th' && k !== 'tv')) assert.strictEqual(by[id].prizeName, PRIZES[id], id);
  assert.strictEqual(st.history.length, 1); assert.strictEqual(st.config.tieRule, 'x'); assert.strictEqual(st.config.patterns.length, 16);
});
test('migration keeps a SEPARATE-format choice', () => {
  const st = R.migrate({ config: { patterns: R.defaultPatterns(), patternsVersion: 2, format: 'SEPARATE' } });
  assert.strictEqual(st.config.format, 'SEPARATE');
});
test('Patterns & prizes order: highest prize first, equal prizes grouped in standard order', () => {
  const names = R.byPrize(patterns()).map((p) => p.id);
  assert.deepStrictEqual(names, ['b', 'n8', 'ls', 'le', 'lf', 'e', 'la', 'lp', 'lh', 'lz', 'x', 'th', 'tv', 'd', 'h', 'v']);
  const unpriced = R.byPrize(R.defaultPatterns()).map((p) => p.id);
  // fresh defaults: only Blackout (₱20,000) and the two-line patterns (₱500) have amounts; the rest keep the standard order
  assert.deepStrictEqual(unpriced.slice(0, 5), ['b', 'th', 'tv', 'h', 'v']);
});

console.log('Round results');
test('percentages, sorting and serial ranges', () => {
  assert.deepStrictEqual(BR.parseSerials('1-3, 7 9-10'), [1, 2, 3, 7, 9, 10]);
  assert.strictEqual(BR.parseSerials(' all '), null);
  assert.throws(() => BR.parseSerials('5-2'));
  assert.strictEqual(BR.pct(250, 400), 62.5); assert.strictEqual(BR.pct(1, 3), 33.33);
  const list = [{ completed: 5, percent: 50, value: 300, order: 0 }, { completed: 9, percent: 90, value: 100, order: 1 }, { completed: 5, percent: 50, value: 900, order: 2 }];
  assert.deepStrictEqual(BR.sortPatterns(list, 'count').map((x) => x.order), [1, 2, 0]);
  assert.deepStrictEqual(BR.sortPatterns(list, 'fewest').map((x) => x.order), [2, 0, 1]);
  assert.deepStrictEqual(BR.sortPatterns(list, 'prize').map((x) => x.order), [2, 0, 1]);
});
test('three hand-made cards: counts, %, one prize each, total, first blackout', () => {
  // card 1 = hand card; card 2 = hand card with B/I columns shifted by 5 (B 6-10, I 21-25); card 3 shifted by 10.
  const shift = (k) => handGrid().map((row) => row.map((v, c) => (v && c < 2 ? v + k : v)));
  const cards = [{ serial: 1, label: '001', grid: handGrid() }, { serial: 2, label: '002', grid: shift(5) }, { serial: 3, label: '003', grid: shift(10) }];
  // Calls: N, G, O columns fully (shared by all three cards), then card 1's B and I columns -> card 1 Blackout.
  const called = [...colNums(2), ...colNums(3), ...colNums(4), ...colNums(0), ...colNums(1)];
  const res = BR.analyze({ cards, rules: RULES, called, patterns: patterns(), budget: 25000 });
  const st = Object.fromEntries(res.patterns.map((p) => [p.id, p]));
  // every card has columns N, G, O -> Vertical (3 cards) and Two Vertical (3 cards); card 1 has everything.
  assert.strictEqual(st.v.completed, 3); assert.strictEqual(st.v.percent, 100);
  assert.strictEqual(st.tv.completed, 3); assert.strictEqual(st.b.completed, 1); assert.strictEqual(st.b.percent, 33.33);
  assert.strictEqual(st.th.completed, 1); assert.strictEqual(st.h.completed, 1);
  // prizes: card 1 Blackout ₱20,000; cards 2 and 3 Two Vertical ₱500 each => ₱21,000
  assert.deepStrictEqual(res.awards.map((a) => [a.serial, a.patternId]), [[1, 'b'], [2, 'tv'], [3, 'tv']]);
  assert.strictEqual(res.summary.totalPrize, 21000); assert.strictEqual(res.summary.remaining, 4000);
  assert.strictEqual(res.summary.blackoutCall, 24); assert.deepStrictEqual(res.summary.blackoutCards, ['001']);
  assert.strictEqual(res.status, 'PASSED', JSON.stringify(res.checks.filter((c) => c.status !== 'PASS')));
  // participating cards 2-3 only: no Blackout -> provisional, WARNING
  const part = BR.analyze({ cards, rules: RULES, called, patterns: patterns(), participating: '2-3' });
  assert.strictEqual(part.summary.participating, 2); assert.strictEqual(part.final, false); assert.strictEqual(part.status, 'WARNING');
  assert.strictEqual(part.patterns.find((p) => p.id === 'tv').percent, 100);
});
test('numbers called after the first Blackout are flagged', () => {
  const called = [...colNums(0), ...colNums(1), ...colNums(2), ...colNums(3), ...colNums(4), 75];
  const res = BR.analyze({ cards: [{ serial: 1, label: '001', grid: handGrid() }], rules: RULES, called, patterns: patterns() });
  assert.strictEqual(res.status, 'WARNING'); assert.ok(res.checks.find((c) => c.name === 'Full Blackout').detail.includes('1 more number'));
});
test('invalid inputs are FAILED, never guessed', () => {
  const base = { cards: [{ serial: 1, label: '001', grid: handGrid() }], rules: RULES, patterns: patterns() };
  assert.strictEqual(BR.analyze({ ...base, called: [] }).status, 'FAILED');
  assert.strictEqual(BR.analyze({ ...base, called: [5, 5] }).status, 'FAILED');
  assert.strictEqual(BR.analyze({ ...base, called: [80] }).status, 'FAILED');
  assert.strictEqual(BR.analyze({ ...base, called: [5], rules: { ...RULES, rows: 3, cols: 9 } }).status, 'FAILED');
  assert.strictEqual(BR.analyze({ ...base, called: [5], participating: '1-9' }).status, 'FAILED');
  const bad = handGrid(); bad[0][0] = 20;   // 20 is not a B number
  assert.strictEqual(BR.analyze({ ...base, cards: [{ serial: 1, label: '001', grid: bad }], called: [5] }).status, 'FAILED');
});
test('a completed pattern without a prize amount -> REVIEW, not guessed', () => {
  const pats = patterns().map((p) => (p.id === 'tv' ? { ...p, prizeName: '₱_____' } : p));
  const res = BR.analyze({ cards: [{ serial: 1, label: '001', grid: handGrid() }], rules: RULES, called: [...colNums(0), ...colNums(4)], patterns: pats });
  assert.strictEqual(res.cards[0].prize, null); assert.strictEqual(res.cards[0].undecided, true); assert.strictEqual(res.status, 'WARNING');
});
test('recorded prizes from the game are reconciled (old "Two Lines" counts as either)', () => {
  const cells = [].concat(...handGrid());
  const key = cells.filter((_, i) => i !== 12).sort((a, b) => a - b).join(',');
  const called = [...colNums(0), ...colNums(4)];
  const mk = (pid) => BR.analyze({ cards: [{ serial: 1, label: '001', grid: handGrid() }], rules: RULES, called, patterns: patterns(),
    awards: [{ player: 'Ana', patternId: pid, patternName: 'x', prizeName: '₱500', cardKey: key }] });
  assert.strictEqual(mk('t').recorded[0].status, 'MATCHES'); assert.strictEqual(mk('tv').recorded[0].status, 'MATCHES');
  assert.strictEqual(mk('d').recorded[0].status, 'DIFFERENT');
});

// ---------------------------------------------------------------- full simulated round, 400 cards
console.log('Full simulated round (400 cards)');
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function makeCards(n, rnd) {
  const out = []; const seen = new Set();
  while (out.length < n) {
    const cols = [0, 1, 2, 3, 4].map((c) => { const pool = Array.from({ length: 15 }, (_, i) => c * 15 + 1 + i); for (let i = 14; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; } return pool.slice(0, 5).sort((a, b) => a - b); });
    const grid = [0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => (r === 2 && c === 2 ? 0 : cols[c][r])));
    const k = [].concat(...grid).filter(Boolean).sort((a, b) => a - b).join(',');
    if (seen.has(k)) continue; seen.add(k);
    out.push({ serial: out.length + 1, label: String(out.length + 1).padStart(3, '0'), cardId: `PH-${out.length + 1}`, grid });
  }
  return out;
}
/** Naive third implementation: count complete rows / columns / diagonals directly from a marked 5×5 board. */
function naive(card, calledSet) {
  const m = card.grid.map((row, r) => row.map((v, c) => (r === 2 && c === 2) || calledSet.has(v)));
  const rows = m.filter((row) => row.every(Boolean)).length;
  const cols = [0, 1, 2, 3, 4].filter((c) => m.every((row) => row[c])).length;
  const d1 = [0, 1, 2, 3, 4].every((i) => m[i][i]), d2 = [0, 1, 2, 3, 4].every((i) => m[i][4 - i]);
  const all = m.every((row) => row.every(Boolean));
  return { h: rows >= 1, v: cols >= 1, d: d1 || d2, th: rows >= 2, tv: cols >= 2, x: d1 && d2, b: all,
    e: m[0].every(Boolean) && m[4].every(Boolean) && m.every((row) => row[0] && row[4]) };
}
const rnd = rng(20261211);
const cards = makeCards(400, rnd);
// Draw numbers until the first card is a Blackout (the round-ending condition).
const order = Array.from({ length: 75 }, (_, i) => i + 1); for (let i = 74; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
const called = []; const set = new Set();
for (const n of order) { called.push(n); set.add(n); if (cards.some((c) => naive(c, set).b)) break; }
const input = { cards, rules: RULES, called, patterns: patterns(), event: { name: 'Test event', roundLabel: 'Round 1', source: 'simulation' }, project: { name: 'simulated 400' }, budget: 500000 };
const res = BR.analyze(input);
test(`round ends on the first Blackout (call #${called.length})`, () => {
  assert.strictEqual(res.summary.blackoutCall, called.length); assert.ok(res.final);
  assert.ok(res.summary.blackoutCards.length >= 1);
});
test('every card × naive check agrees (lines, two lines, diagonals, X, border, blackout)', () => {
  for (const c of res.cards) {
    const nv = naive(cards[c.serial - 1], set);
    for (const k of ['h', 'v', 'd', 'th', 'tv', 'x', 'b', 'e']) assert.strictEqual(c.completed.includes(k), nv[k], `card ${c.label} pattern ${k}`);
  }
});
test('pattern counts and % match the naive count; totals reconcile', () => {
  for (const k of ['h', 'v', 'd', 'th', 'tv', 'x', 'b', 'e']) {
    const n = cards.filter((c) => naive(c, set)[k]).length; const p = res.patterns.find((x) => x.id === k);
    assert.strictEqual(p.completed, n, k); assert.strictEqual(p.percent, Math.round(n / 400 * 10000) / 100, k);
  }
  const sum = res.awards.reduce((t, a) => t + a.value, 0);
  assert.strictEqual(sum, res.summary.totalPrize);
  assert.strictEqual(res.awards.length, res.cards.filter((c) => c.completed.length).length);
  for (const a of res.awards) { const c = res.cards.find((x) => x.serial === a.serial); const top = Math.max(...c.completed.map((id) => res.patterns.find((p) => p.id === id).value)); assert.strictEqual(a.value, top); }
  assert.strictEqual(res.status, 'PASSED', JSON.stringify(res.checks.filter((c) => c.status !== 'PASS')));
});
test('same input analysed twice gives identical output (Windows and Android run this same code)', () => {
  assert.deepStrictEqual(BR.analyze(JSON.parse(JSON.stringify(input))), res);
});

// Python engine: independent recomputation + exports
const py = path.join(__dirname, '..', 'engine', '.venv', 'Scripts', 'python.exe');
if (fs.existsSync(py)) {
  test('Python engine recomputes the 400-card round independently: identical', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phres-'));
    const f = path.join(dir, 'round.json'); fs.writeFileSync(f, JSON.stringify({ data: input, result: res }));
    const code = `import json,sys; sys.path.insert(0, sys.argv[2]); from engine_server import Session
a=json.load(open(sys.argv[1],encoding='utf-8')); s=Session(lambda *x: None); r=s.results_verify(a)
print(json.dumps({'status': r['status'], 'check': [c for c in r['checks'] if c['name']=='Independent recomputation'][0]}))
for fmt in ('pdf','xlsx','csv'): s.results_export({**a, 'result': r, 'format': fmt, 'path': sys.argv[1].replace('round.json','results')})`;
    const out = spawnSync(py, ['-c', code, f, path.join(__dirname, '..', 'engine')], { encoding: 'utf8', env: { ...process.env, PHASES_BINGO_DATA_DIR: dir } });
    assert.strictEqual(out.status, 0, out.stderr);
    const j = JSON.parse(out.stdout.trim().split('\n').pop());
    assert.strictEqual(j.check.status, 'PASS', j.check.detail); assert.strictEqual(j.status, 'PASSED');
    for (const ext of ['pdf', 'xlsx', 'csv']) assert.ok(fs.statSync(path.join(dir, 'results.' + ext)).size > 1000, ext);
    process.env.PHASES_RESULTS_SAMPLE_DIR = dir;
    console.log('        sample files:', dir);
  });
  test('Python engine catches a wrong result (tampered prize)', () => {
    const bad = JSON.parse(JSON.stringify(res)); bad.summary.totalPrize += 300;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phres-'));
    const f = path.join(dir, 'round.json'); fs.writeFileSync(f, JSON.stringify({ data: input, result: bad }));
    const out = spawnSync(py, ['-c', `import json,sys; sys.path.insert(0, sys.argv[2]); from engine_server import Session
a=json.load(open(sys.argv[1],encoding='utf-8')); print(Session(lambda *x: None).results_verify(a)['status'])`, f, path.join(__dirname, '..', 'engine')], { encoding: 'utf8', env: { ...process.env, PHASES_BINGO_DATA_DIR: dir } });
    assert.strictEqual(out.stdout.trim().split('\n').pop(), 'FAILED', out.stderr);
  });
} else console.log('  (engine venv not found – Python cross-check skipped)');

console.log(`\n${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
