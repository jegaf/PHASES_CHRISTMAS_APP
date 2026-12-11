/* Bingo Blackout game rules – pure functions, shared by the main process and the windows.
 * Port of the Android app's BingoRules (same behaviour). UMD: require() in Node, global `BingoRules` in pages. */
(function (root) {
  'use strict';
  const LETTERS = 'BINGO';
  const FREE = 12;
  const letter = (n) => { if (!(n >= 1 && n <= 75)) throw new Error('Bingo numbers are 1–75'); return LETTERS[Math.floor((n - 1) / 15)]; };
  const label = (n) => `${letter(n)} - ${n}`;
  const column = (c) => Array.from({ length: 15 }, (_, i) => c * 15 + 1 + i);

  /** Fixed shapes drawn from the organiser's reference grids. Cells 0..24 row by row (0 = top-left, 12 = FREE). */
  const grid = (...rows) => rows.join('').split('').map((ch, i) => (ch === '#' ? i : -1)).filter((i) => i >= 0);
  const SHAPES = {
    LETTER_P: grid('#####', '#...#', '#####', '#....', '#....'),
    LETTER_H: grid('#...#', '#...#', '#####', '#...#', '#...#'),
    LETTER_A: grid('#####', '#...#', '#####', '#...#', '#...#'),
    LETTER_S: grid('#####', '#....', '#####', '....#', '#####'),
    LETTER_E: grid('#####', '#....', '#####', '#....', '#####'),
    FLIPPED_S: grid('#####', '....#', '#####', '#....', '#####'),
    LETTER_Z: grid('#####', '...#.', '..#..', '.#...', '#####'),
    NUMBER_8: grid('#####', '#...#', '#####', '#...#', '#####'),
    BORDER: grid('#####', '#...#', '#...#', '#...#', '#####'),
    X_PATTERN: grid('#...#', '.#.#.', '..#..', '.#.#.', '#...#'),
  };
  const row = (r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c);
  const col = (c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c);
  const pairs = (f) => { const out = []; for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) out.push([...f(i), ...f(j)]); return out; };

  /** Every way a pattern can be completed. The FREE centre always counts as marked. */
  function variants(kind) {
    switch (kind) {
      case 'LINE_HORIZONTAL': return [0, 1, 2, 3, 4].map(row);
      case 'LINE_VERTICAL': return [0, 1, 2, 3, 4].map(col);
      case 'LINE_DIAGONAL': return [[0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
      // Two Horizontal Lines: any two rows. Two Vertical Lines: any two columns.
      // A row + a column, or any line + a diagonal, completes neither.
      case 'TWO_LINES_H': return pairs(row);
      case 'TWO_LINES_V': return pairs(col);
      // Before v2.2 these were one pattern ("Two Lines"). Kept only to read old saved games.
      case 'TWO_LINES': return [...pairs(row), ...pairs(col)];
      case 'BLACKOUT': return [Array.from({ length: 25 }, (_, i) => i)];
      default: return SHAPES[kind] ? [SHAPES[kind]] : [[]];
    }
  }
  /** The cells drawn in the illustration (the first way to win; the two-line patterns show rows / columns 2 and 4). */
  const display = (kind) => (kind === 'TWO_LINES' || kind === 'TWO_LINES_H' ? [...row(1), ...row(3)] : kind === 'TWO_LINES_V' ? [...col(1), ...col(3)] : variants(kind)[0]);
  const numbersNeeded = (kind) => Math.min(...variants(kind).map((v) => v.filter((i) => i !== FREE).length));
  const KINDS = ['LINE_HORIZONTAL', 'LINE_VERTICAL', 'LINE_DIAGONAL', 'TWO_LINES_H', 'TWO_LINES_V', 'LETTER_P', 'LETTER_H', 'LETTER_A', 'LETTER_S', 'LETTER_E',
    'FLIPPED_S', 'LETTER_Z', 'NUMBER_8', 'X_PATTERN', 'BORDER', 'BLACKOUT'];
  const GROUPS = [['BASIC', 'Basic patterns'], ['LETTERS', 'Letters and numbers'], ['SPECIAL', 'Special patterns'], ['GRAND', 'Grand prize']];
  const BLANK = '₱_____';
  const OLD_PLACEHOLDERS = ['Prize 1', 'Prize 2', 'Prize 3', 'Prize 4', 'Prize 5', 'Prize 6', 'Grand Prize', ''];

  function defaultPatterns() {
    const P = (id, kind, group, name, description, descriptionFil, prizeName = BLANK) => ({ id, kind, group, name, description, descriptionFil, prizeName, prizeDescription: '', enabled: true });
    return [
      P('h', 'LINE_HORIZONTAL', 'BASIC', 'Single Line – Horizontal', 'Any complete horizontal row.', 'Kahit anong buong pahalang na hanay.'),
      P('v', 'LINE_VERTICAL', 'BASIC', 'Single Line – Vertical', 'Any complete vertical column.', 'Kahit anong buong patayong hanay.'),
      P('d', 'LINE_DIAGONAL', 'BASIC', 'Single Line – Diagonal', 'Either complete diagonal.', 'Alinman sa dalawang buong pahilis.'),
      P('th', 'TWO_LINES_H', 'BASIC', 'Two Horizontal Lines', 'Any 2 complete horizontal rows. Columns and diagonals do not count.', 'Kahit anong 2 buong pahalang na hanay. Hindi kasama ang patayo at pahilis.', '₱500'),
      P('tv', 'TWO_LINES_V', 'BASIC', 'Two Vertical Lines', 'Any 2 complete vertical columns. Rows and diagonals do not count.', 'Kahit anong 2 buong patayong hanay. Hindi kasama ang pahalang at pahilis.', '₱500'),
      P('lp', 'LETTER_P', 'LETTERS', 'Letter P', 'Complete the letter P pattern.', 'Kumpletuhin ang hugis letrang P.'),
      P('lh', 'LETTER_H', 'LETTERS', 'Letter H', 'Complete the letter H pattern.', 'Kumpletuhin ang hugis letrang H.'),
      P('la', 'LETTER_A', 'LETTERS', 'Letter A', 'Complete the letter A pattern.', 'Kumpletuhin ang hugis letrang A.'),
      P('ls', 'LETTER_S', 'LETTERS', 'Letter S', 'Complete the letter S pattern.', 'Kumpletuhin ang hugis letrang S.'),
      P('le', 'LETTER_E', 'LETTERS', 'Letter E', 'Complete the letter E pattern.', 'Kumpletuhin ang hugis letrang E.'),
      P('lf', 'FLIPPED_S', 'LETTERS', 'Flipped S', 'Complete the flipped S pattern.', 'Kumpletuhin ang baligtad na letrang S.'),
      P('lz', 'LETTER_Z', 'LETTERS', 'Letter Z', 'Complete the letter Z pattern.', 'Kumpletuhin ang hugis letrang Z.'),
      P('n8', 'NUMBER_8', 'LETTERS', 'Number 8', 'Complete the number 8 pattern.', 'Kumpletuhin ang hugis numerong 8.'),
      P('x', 'X_PATTERN', 'SPECIAL', 'X Pattern', 'Both diagonals completed.', 'Kumpletuhin ang dalawang pahilis.'),
      P('e', 'BORDER', 'SPECIAL', 'Edge / Border', 'All 16 outer squares covered.', 'Markahan ang lahat ng 16 na gilid.'),
      P('b', 'BLACKOUT', 'GRAND', 'Full House / Blackout', 'All 24 numbers. FREE is automatic.', 'Lahat ng 24 na numero. Libre ang FREE.', '₱20,000'),
    ];
  }

  /** Bring saved patterns up to date: keeps the organiser's prizes, names and on/off switches; drops removed patterns.
   *  v2.2: the old "Two Lines" (id t) became Two Horizontal Lines (th) and Two Vertical Lines (tv). Both take over its
   *  prize and on/off switch; their names and descriptions are the new defaults. */
  function migratePatterns(saved) {
    const old = new Map((saved || []).map((p) => [p.id, p]));
    const two = old.get('t');
    return defaultPatterns().map((d) => {
      if ((d.id === 'th' || d.id === 'tv') && !old.has(d.id) && two && two.kind === 'TWO_LINES') {
        const placeholder = OLD_PLACEHOLDERS.includes((two.prizeName || '').trim()) || prizeValue(two.prizeName) == null;
        return { ...d, enabled: two.enabled !== false, prizeName: placeholder ? d.prizeName : two.prizeName, prizeDescription: two.prizeDescription || '' };
      }
      const o = old.get(d.id); if (!o || o.kind !== d.kind) return d;
      return { ...d, name: o.name || d.name, enabled: o.enabled !== false, prizeDescription: o.prizeDescription || '',
        prizeName: OLD_PLACEHOLDERS.includes((o.prizeName || '').trim()) ? d.prizeName : o.prizeName,
        description: o.descriptionEdited ? o.description : d.description, descriptionFil: o.descriptionEdited ? o.descriptionFil : d.descriptionFil, descriptionEdited: !!o.descriptionEdited };
    });
  }

  /** "₱20,000" → 20000; "₱_____" → null. Used to find each player's highest-value prize. */
  function prizeValue(text) {
    const m = String(text || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : null;
  }

  /** Validate a physical card typed in by staff: 25 cells row by row, centre = FREE (0/null). */
  function validateCard(cells) {
    if (!Array.isArray(cells) || cells.length !== 25) return 'Enter all 24 numbers of the card';
    const seen = new Set();
    for (let i = 0; i < 25; i++) {
      if (i === FREE) continue;
      const n = Number(cells[i]); const c = i % 5;
      if (!Number.isInteger(n) || n < 1) return `Fill in every square (row ${Math.floor(i / 5) + 1}, column ${LETTERS[c]})`;
      if (n < c * 15 + 1 || n > c * 15 + 15) return `${n} can't be in column ${LETTERS[c]} (${LETTERS[c]} is ${c * 15 + 1}–${c * 15 + 15})`;
      if (seen.has(n)) return `${n} appears twice on the card`;
      seen.add(n);
    }
    return null;
  }

  /** Pattern order for display: highest prize first. Equal prizes stay together in the standard pattern order;
   *  patterns without an amount go last. Does not change the saved list. */
  function byPrize(patterns) {
    const std = new Map(KINDS.map((k, i) => [k, i]));
    const pos = (p, i) => (std.has(p.kind) ? std.get(p.kind) : 100 + i);
    return (patterns || []).map((p, i) => ({ p, v: prizeValue(p.prizeName), o: pos(p, i) }))
      .sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || a.o - b.o).map((x) => x.p);
  }
  /** One prize per player: the highest prize amount; on equal amounts the harder pattern (more numbers), then the
   *  standard pattern order. Same rule for the live prize check and the post-game results. */
  function rankQualifying(qualifying) {
    const std = new Map(KINDS.map((k, i) => [k, i]));
    const o = (q) => (std.has(q.kind) ? std.get(q.kind) : 100);
    return [...qualifying].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || b.needed - a.needed || o(a) - o(b));
  }

  /**
   * Check one card against the official called-number record.
   * Returns every enabled pattern the card has completed (with the call # that completed it) and the
   * highest-value one = the prize this player receives (one prize per player).
   */
  function evaluateCard(s, cells) {
    const err = validateCard(cells); if (err) return { error: err };
    const g = s.current; const calledAt = new Map((g ? g.called : []).map((n, i) => [n, i + 1]));
    const at = (i) => (i === FREE ? 0 : calledAt.get(Number(cells[i])) || null);
    const qualifying = [];
    for (const p of s.config.patterns.filter((x) => x.enabled)) {
      let best = null;
      for (const v of variants(p.kind)) {
        const calls = v.map(at); if (calls.some((x) => x == null)) continue;
        const done = Math.max(0, ...calls); if (best == null || done < best) best = done;
      }
      if (best != null) qualifying.push({ patternId: p.id, kind: p.kind, name: p.name, prizeName: p.prizeName, value: prizeValue(p.prizeName), atCall: best, needed: numbersNeeded(p.kind) });
    }
    const ranked = rankQualifying(qualifying);
    const unranked = qualifying.filter((q) => q.value == null);
    const missing = [];
    for (let i = 0; i < 25; i++) if (i !== FREE && !calledAt.has(Number(cells[i]))) missing.push(Number(cells[i]));
    return { qualifying, best: ranked[0] || null, unranked, marked: 25 - missing.length, missing };
  }

  function initialState() {
    return {
      config: {
        patterns: defaultPatterns(), showFilipino: true, autoCallIntervalSec: 15, patternsVersion: 3,
        // CONTINUOUS: one round, every pattern counts, ends on the first verified Full Blackout, one prize per player.
        // SEPARATE: the older format — one game per pattern.
        format: 'CONTINUOUS',
        tieRule: 'If two or more players get BINGO on the same number, they share the prize (or follow the tie-breaker announced by the host).',
      },
      current: null, history: [], nextGameNumber: 1, stageView: 'GAME', announcement: null, autoCalling: false,
    };
  }

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ok = (state, message) => ({ state, message: message || null, ok: true });
  const fail = (state, message) => ({ state, message, ok: false });
  const pattern = (s, id) => s.config.patterns.find((p) => p.id === id) || null;
  const BLACKOUT_ID = 'b';
  const isContinuous = (s) => (s.config.format || 'CONTINUOUS') === 'CONTINUOUS';
  const roundOver = (g) => !!(g && g.continuous && g.winners.length);
  const norm = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const cardKey = (cells) => (cells ? cells.filter((_, i) => i !== FREE).map(Number).sort((a, b) => a - b).join(',') : null);

  /** Loaded state from an older version: new pattern list (keeps prizes), drop a not-yet-started game on a removed pattern. */
  function migrate(s) {
    const savedVersion = (s && s.config && s.config.patternsVersion) || 1;
    const st = { ...initialState(), ...s, config: { ...initialState().config, ...(s && s.config) } };
    if (savedVersion < 3) {
      st.config = { ...st.config, patterns: migratePatterns(st.config.patterns), patternsVersion: 3, ...(savedVersion < 2 ? { format: 'CONTINUOUS' } : {}) };
      const g = st.current;
      if (g && g.status !== 'ENDED' && !pattern(st, g.patternId) && !g.called.length) st.current = null;
    }
    if (st.current && !st.current.awards) st.current = { ...st.current, awards: [] };
    return st;
  }

  function newGame(s, patternId, now) {
    const cur = s.current;
    if (cur && cur.status !== 'ENDED' && cur.called.length > 0) return fail(s, `Game ${cur.gameNumber} is still in progress. End or reset it first.`);
    const p = pattern(s, isContinuous(s) ? BLACKOUT_ID : patternId); if (!p) return fail(s, 'Unknown pattern');
    const cont = isContinuous(s);
    const number = cur && cur.status !== 'ENDED' ? cur.gameNumber : s.nextGameNumber;
    const game = { gameNumber: number, patternId: p.id, patternName: cont ? 'All patterns · ends on Full Blackout' : p.name, patternKind: p.kind, prizeName: p.prizeName,
      prizeDescription: p.prizeDescription, status: 'READY', called: [], winners: [], awards: [], continuous: cont,
      createdAt: now, startedAt: null, endedAt: null, checkingCard: false };
    return ok({ ...s, current: game, nextGameNumber: Math.max(s.nextGameNumber, number), announcement: null, stageView: 'GAME' });
  }

  function selectPattern(s, patternId, now) {
    const cur = s.current;
    if (cur && cur.called.length > 0 && cur.status !== 'ENDED') return fail(s, "You can't change the pattern after numbers have been called. Reset or end the game first.");
    return newGame({ ...s, current: cur && cur.status !== 'ENDED' ? cur : null }, patternId, now);
  }

  function start(s, now) {
    const g = s.current; if (!g) return fail(s, 'Choose a pattern first');
    if (g.status !== 'READY') return fail(s, `Game is already ${g.status.toLowerCase()}`);
    return ok({ ...s, current: { ...g, status: 'RUNNING', startedAt: now }, stageView: 'GAME' }, `Game ${g.gameNumber} started: ${g.patternName}`);
  }

  function pause(s, checkingCard) {
    const g = s.current; if (!g) return fail(s, 'No game');
    if (g.status !== 'RUNNING') return fail(s, 'Game is not running');
    return ok({ ...s, current: { ...g, status: 'PAUSED', checkingCard: !!checkingCard }, autoCalling: false },
      checkingCard ? 'Paused — checking a BINGO card' : 'Game paused');
  }

  function resume(s) {
    const g = s.current; if (!g) return fail(s, 'No game');
    if (g.status !== 'PAUSED') return fail(s, 'Game is not paused');
    if (roundOver(g)) return fail(s, 'The round ended with a verified Full Blackout. Assign prizes, then press END ROUND & SAVE.');
    return ok({ ...s, current: { ...g, status: 'RUNNING', checkingCard: false }, announcement: null }, 'Game resumed');
  }

  function call(s, n) {
    const g = s.current; if (!g) return fail(s, 'Choose a pattern and start a game first');
    if (!(Number.isInteger(n) && n >= 1 && n <= 75)) return fail(s, `${n} is not a Bingo number (1–75)`);
    if (g.status === 'READY') return fail(s, 'Press START GAME first');
    if (g.status === 'PAUSED') return fail(s, 'Game is paused — press RESUME to continue calling');
    if (g.status === 'ENDED') return fail(s, 'This game has ended. Start the next game.');
    if (roundOver(g)) return fail(s, 'The round ended with a verified Full Blackout. No more numbers are called.');
    const idx = g.called.indexOf(n);
    if (idx >= 0) return fail(s, `${label(n)} was already called (call #${idx + 1}). Not called again.`);
    return ok({ ...s, current: { ...g, called: [...g.called, n] } });
  }

  function randomUncalled(s, rnd) {
    const called = new Set((s.current && s.current.called) || []);
    const left = []; for (let i = 1; i <= 75; i++) if (!called.has(i)) left.push(i);
    return left.length ? left[Math.floor((rnd || Math.random)() * left.length)] : null;
  }

  function undoLast(s) {
    const g = s.current; if (!g) return fail(s, 'No game');
    const last = g.called[g.called.length - 1]; if (last == null) return fail(s, 'No number to undo');
    if (g.status === 'ENDED') return fail(s, 'This game has ended');
    if (g.winners.some((w) => w.atCall >= g.called.length)) return fail(s, "A winner was declared on this call. It can't be undone.");
    return ok({ ...s, current: { ...g, called: g.called.slice(0, -1) } }, `Removed ${label(last)}`);
  }

  function declareWinners(s, names, now, opts) {
    const g = s.current; if (!g) return fail(s, 'No game');
    const clean = (names || []).map((x) => String(x).trim()).filter(Boolean);
    if (!clean.length) return fail(s, "Enter the winner's name");
    if (!g.called.length) return fail(s, 'No numbers have been called yet');
    if (g.status === 'ENDED' || g.status === 'READY') return fail(s, 'Game is not in progress');
    const ws = clean.map((name) => ({ name, atCall: g.called.length, time: now }));
    let awards = g.awards || [];
    if (g.continuous) {
      if (g.winners.length) return fail(s, 'The Full Blackout winner was already declared. Use ASSIGN PRIZES for the other players.');
      const taken = clean.find((n) => awards.some((a) => norm(a.player) === norm(n))); if (taken) return fail(s, `${taken} already received a prize`);
      const p = pattern(s, BLACKOUT_ID) || { name: 'Full House / Blackout', prizeName: g.prizeName };
      const cards = opts && opts.cells ? [opts.cells] : [];
      awards = [...awards, ...clean.map((n, i) => ({ id: `${now}-${i}`, player: n, patternId: BLACKOUT_ID, patternName: p.name, prizeName: p.prizeName,
        atCall: g.called.length, cardKey: i === 0 && cards[0] ? cardKey(cards[0]) : null, cells: i === 0 ? (cards[0] || null) : null, time: now }))];
    }
    return ok({ ...s, current: { ...g, winners: [...g.winners, ...ws], awards, status: 'PAUSED', checkingCard: false },
      announcement: { names: clean, prizeName: g.prizeName, prizeDescription: g.prizeDescription, patternName: g.continuous ? 'Full House / Blackout' : g.patternName, gameNumber: g.gameNumber, blackout: !!g.continuous },
      stageView: 'GAME', autoCalling: false }, `Winner declared: ${clean.join(', ')}`);
  }

  const hideAnnouncement = (s) => ok({ ...s, announcement: null });

  /**
   * After the Full Blackout is verified: check one player's card against the called-number record and give them
   * their single, highest-value prize. A player (by name) or a card can only receive one prize.
   */
  function assignPrize(s, player, cells, now) {
    const g = s.current;
    if (!g || !g.continuous) return fail(s, 'Prizes are assigned in the continuous-round format');
    if (!roundOver(g)) return fail(s, 'Assign prizes after the Full Blackout has been verified and declared');
    if (g.status === 'ENDED') return fail(s, 'This round has been saved already');
    const name = String(player || '').trim(); if (!name) return fail(s, "Enter the player's name");
    const awards = g.awards || [];
    const dupName = awards.find((a) => norm(a.player) === norm(name));
    if (dupName) return fail(s, `${name} already received a prize (${dupName.patternName} — ${dupName.prizeName}). One prize per player.`);
    const r = evaluateCard(s, cells); if (r.error) return fail(s, r.error);
    const key = cardKey(cells); const dupCard = awards.find((a) => a.cardKey === key);
    if (dupCard) return fail(s, `This card already won a prize for ${dupCard.player}. One prize per card.`);
    if (!r.best) return fail(s, 'This card did not complete any pattern. No prize.');
    if (r.qualifying.length > 1 && r.unranked.length) return fail(s, `Set the prize amounts for ${r.unranked.map((q) => q.name).join(', ')} first, so the highest prize can be chosen.`);
    const a = { id: `${now}-${awards.length}`, player: name, patternId: r.best.patternId, patternName: r.best.name, prizeName: r.best.prizeName, atCall: r.best.atCall, cardKey: key, cells: cells.map((x, i) => (i === FREE ? 0 : Number(x))), time: now };
    return ok({ ...s, current: { ...g, awards: [...awards, a] } }, `${name}: ${a.patternName} — ${a.prizeName}`);
  }
  function removePrize(s, id) {
    const g = s.current; if (!g || g.status === 'ENDED') return fail(s, 'No round in progress');
    const a = (g.awards || []).find((x) => x.id === id); if (!a) return fail(s, 'Not found');
    if (a.patternId === BLACKOUT_ID && g.winners.some((w) => norm(w.name) === norm(a.player))) return fail(s, "The Blackout winner's prize can't be removed here");
    return ok({ ...s, current: { ...g, awards: g.awards.filter((x) => x.id !== id) } }, `Removed ${a.player}'s prize`);
  }

  function end(s, now) {
    const g = s.current; if (!g) return fail(s, 'No game');
    if (g.status === 'ENDED') return fail(s, 'Game already ended');
    if (g.status === 'READY' && !g.called.length) return fail(s, "This game hasn't started");
    const callsBeforeWin = g.winners.length ? Math.min(...g.winners.map((w) => w.atCall)) : null;
    const record = { gameNumber: g.gameNumber, patternName: g.patternName, prizeName: g.prizeName, prizeDescription: g.prizeDescription,
      called: g.called, winners: g.winners, callsBeforeWin, startedAt: g.startedAt, endedAt: now, continuous: !!g.continuous, awards: g.awards || [] };
    return ok({ ...s, current: { ...g, status: 'ENDED', endedAt: now, checkingCard: false }, history: [...s.history, record],
      nextGameNumber: g.gameNumber + 1, autoCalling: false }, `Game ${g.gameNumber} saved to history`);
  }

  function resetGame(s, now) {
    const g = s.current; if (!g) return fail(s, 'No game');
    if (g.status === 'ENDED') return fail(s, 'This game has ended — start the next game instead');
    return ok({ ...s, current: { ...g, status: 'READY', called: [], winners: [], awards: [], startedAt: null, checkingCard: false, createdAt: now },
      announcement: null, autoCalling: false }, `Game ${g.gameNumber} reset`);
  }

  const resetEvent = (s) => ok({ ...initialState(), config: s.config }, 'Event reset: history cleared, next game is Game 1');

  function updatePattern(s, p) {
    const patterns = s.config.patterns.map((x) => (x.id === p.id ? { ...x, ...p } : x));
    const np = patterns.find((x) => x.id === p.id);
    const cur = s.current;
    const updatedCur = cur && cur.patternId === p.id && cur.status !== 'ENDED'
      ? { ...cur, patternName: cur.continuous ? cur.patternName : np.name, prizeName: np.prizeName, prizeDescription: np.prizeDescription } : cur;
    return ok({ ...s, config: { ...s.config, patterns }, current: updatedCur }, `Saved ${np.name}`);
  }

  const restoreDefaultPatterns = (s) => ok({ ...s, config: { ...s.config, patterns: defaultPatterns() } }, 'Patterns & prizes reset to defaults');
  function setFormat(s, format) {
    const g = s.current;
    if (g && g.status !== 'ENDED' && (g.called.length || g.status !== 'READY')) return fail(s, 'Finish or reset the current game before changing the format');
    return ok({ ...s, config: { ...s.config, format }, current: g && g.status !== 'ENDED' ? null : g }, format === 'CONTINUOUS' ? 'Format: one continuous round' : 'Format: separate games per pattern');
  }

  function checkNumbers(s, numbers) {
    const called = new Set((s.current && s.current.called) || []);
    const valid = [...new Set(numbers.filter((n) => n >= 1 && n <= 75))];
    return { called: valid.filter((n) => called.has(n)), missing: valid.filter((n) => !called.has(n)) };
  }

  const latest = (g) => (g && g.called.length ? g.called[g.called.length - 1] : null);
  const previous5 = (g) => (g ? g.called.slice(0, -1).slice(-5).reverse() : []);

  const RULES_EN = ['Each player receives one Bingo card.', 'Listen carefully as the host announces the numbers.',
    'Find the announced number on your Bingo card.', 'Mark the number if it appears on your card.',
    'Complete the required pattern to win the corresponding prize.', 'Once you complete the pattern, shout BINGO!',
    'Keep your card. The event staff will verify your winning numbers.', 'The first verified player who completes the required pattern wins.',
    'If multiple players complete the pattern on the same number call, the coordinator follows the announced tie-breaking rules.',
    "The coordinator's decision after verification is final, subject to the event's announced rules."];
  const RULES_FIL = ['Bawat manlalaro ay may isang Bingo card.', 'Makinig nang mabuti sa mga numerong tatawagin ng host.',
    'Hanapin ang tinawag na numero sa inyong card.', 'Markahan ang numero kung nasa card ninyo.', 'Buuin ang pattern para manalo ng premyo.',
    'Kapag nabuo ang pattern, sumigaw ng BINGO!', 'Itago ang card. Susuriin ng staff ang inyong mga numero.',
    'Ang unang na-verify na nakabuo ng pattern ang panalo.', 'Kung sabay-sabay ang nanalo sa iisang numero, susundin ang inanunsyong tie-breaker.',
    'Pinal ang desisyon ng coordinator matapos ang pagsusuri.'];
  const ROUND_EN = ['ONE continuous round: all patterns count at the same time.', 'The round ends at the first verified FULL BLACKOUT.',
    'After the Blackout, staff check cards against the official list of called numbers.',
    'Each player receives only ONE prize: the highest-value pattern on their card.'];
  const ROUND_FIL = ['ISANG tuloy-tuloy na laro: sabay-sabay ang lahat ng pattern.', 'Tatapusin ang laro sa unang na-verify na FULL BLACKOUT.',
    'Pagkatapos ng Blackout, susuriin ang mga card batay sa opisyal na listahan ng tinawag na numero.',
    'ISANG premyo lang bawat manlalaro: ang pinakamataas na pattern sa kanyang card.'];
  const REMINDERS_EN = ['Do not mark numbers that have not been called.', 'Do not change or alter your Bingo card.',
    'Wait for the host to verify your card before claiming your prize.', 'Be honest and have fun!'];
  const REMINDERS_FIL = ['Huwag markahan ang hindi pa tinatawag na numero.', 'Huwag baguhin ang inyong Bingo card.',
    'Hintayin ang pagsusuri bago kunin ang premyo.', 'Maging tapat at magsaya!'];

  /**
   * Editable rule texts (Rules tab). Stored in config.rules; anything missing falls back to these defaults.
   * Mechanics marked separateOnly are about "the required pattern" of one game, so the continuous-round stage list skips them.
   */
  function defaultRules() {
    const pair = (en, fil) => en.map((e, i) => ({ en: e, fil: fil[i] || '' }));
    return {
      roundTitle: 'One continuous round',
      roundDesc: 'All patterns count. The round ends on the first verified Full Blackout. Each player gets one prize: their highest.',
      roundDescFil: 'Lahat ng pattern ay may premyo. Tapos ang laro sa unang na-verify na Full Blackout. Isang premyo bawat manlalaro.',
      round: pair(ROUND_EN, ROUND_FIL),
      mechanics: pair(RULES_EN, RULES_FIL).map((m, i) => ({ ...m, separateOnly: [4, 7, 8].includes(i) })),
      reminders: pair(REMINDERS_EN, REMINDERS_FIL),
    };
  }
  const cleanItems = (list, fallback, extra) => (Array.isArray(list) ? list : fallback)
    .map((x) => ({ en: String((x && x.en) || '').trim(), fil: String((x && x.fil) || '').trim(), ...(extra ? { separateOnly: !!(x && x.separateOnly) } : {}) }))
    .filter((x) => x.en || x.fil);
  /** The rules in effect: saved edits, with defaults for anything never edited. */
  function rulesOf(config) {
    const d = defaultRules(); const r = (config && config.rules) || {};
    const str = (k) => (typeof r[k] === 'string' ? r[k] : d[k]);
    return { roundTitle: str('roundTitle'), roundDesc: str('roundDesc'), roundDescFil: str('roundDescFil'),
      round: cleanItems(r.round, d.round), mechanics: cleanItems(r.mechanics, d.mechanics, true), reminders: cleanItems(r.reminders, d.reminders) };
  }
  /** Numbered list shown on the stage: the round rules + mechanics (continuous), or all mechanics (separate games). */
  function stageRules(config, continuous) {
    const r = rulesOf(config);
    return continuous ? [...r.round, ...r.mechanics.filter((m) => !m.separateOnly)] : r.mechanics;
  }

  const api = { LETTERS, FREE, letter, label, column, variants, numbersNeeded, defaultPatterns, initialState, clone, pattern,
    newGame, selectPattern, start, pause, resume, call, randomUncalled, undoLast, declareWinners, hideAnnouncement, end, resetGame,
    resetEvent, updatePattern, restoreDefaultPatterns, checkNumbers, latest, previous5, RULES_EN, RULES_FIL, REMINDERS_EN, REMINDERS_FIL,
    SHAPES, KINDS, GROUPS, display, byPrize, rankQualifying, migrate, migratePatterns, prizeValue, validateCard, evaluateCard, assignPrize, removePrize, setFormat,
    isContinuous, roundOver, ROUND_EN, ROUND_FIL, BLACKOUT_ID, defaultRules, rulesOf, stageRules };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BingoRules = api;
})(typeof self !== 'undefined' ? self : this);
