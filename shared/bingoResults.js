/* Bingo Blackout results – post-game pattern statistics and prize computation.
 * Pure functions, shared by Windows and Android (same code = same results). UMD: require() in Node, global
 * `BingoResults` in pages. Needs BingoRules (shared/bingoRules.js).
 *
 * Two different calculations, never mixed:
 *  1. Pattern completion statistics – every enabled pattern each card completed (a card can complete many).
 *  2. Prize awards – one prize per card: the highest prize amount among its completed patterns
 *     (the existing highest-prize-only rule, BingoRules.rankQualifying).
 * The Python card engine recomputes everything independently (engine results.verify) before a report is final. */
(function (root) {
  'use strict';
  const R = typeof module !== 'undefined' && module.exports ? require('./bingoRules') : root.BingoRules;
  const FREE = R.FREE;
  const BLACKOUT = 'BLACKOUT';
  const LEGACY = { t: ['th', 'tv'] };   // v2.1 "Two Lines" awards count as either two-line pattern

  /** "1-200, 205, 210-215" -> sorted unique serials. Empty / "all" -> null (every card). Throws on bad text. */
  function parseSerials(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s || /^all$/i.test(s)) return null;
    const out = new Set();
    for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
      const m = part.match(/^(\d+)(?:-(\d+))?$/);
      if (!m) throw new Error(`"${part}" is not a card number or range (example: 1-350, 360)`);
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      if (b < a) throw new Error(`"${part}": the range must go from low to high`);
      if (b - a > 100000) throw new Error(`"${part}": range too large`);
      for (let i = a; i <= b; i++) out.add(i);
    }
    return [...out].sort((x, y) => x - y);
  }

  /** Card grid (5 rows of 5, 0 = FREE) -> 25 cells row by row. */
  const cellsOf = (grid) => [].concat(...grid).map((v) => (v == null ? null : Number(v)));
  const keyOf = (cells) => cells.filter((_, i) => i !== FREE).map(Number).sort((a, b) => a - b).join(',');
  const pct = (n, d) => (d ? Math.round((n / d) * 10000) / 100 : 0);   // 2 decimals, for display
  const peso = (v) => (v == null ? '—' : '₱' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));

  /** The card format the patterns are defined for: 75-ball, 5×5, FREE centre, B-I-N-G-O column ranges. */
  function formatProblem(rules) {
    if (!rules) return 'The card project has no game rules.';
    const ok = Number(rules.rows) === 5 && Number(rules.cols) === 5 && rules.free_center && rules.column_ranges &&
      Number(rules.min_number) === 1 && Number(rules.max_number) === 75 && !Number(rules.numbers_per_row);
    return ok ? null : 'The Bingo Blackout patterns are defined for 75-ball cards (5 × 5, FREE centre, B 1–15 … O 61–75). The open card project uses a different format.';
  }

  /**
   * input = { cards:[{serial,label,cardId,grid}], rules, called:[n…], patterns:[config patterns], participating:"text"|null,
   *           awards:[recorded awards], winners:[declared winners], budget:number|null, event:{…}, project:{name,…} }
   */
  function analyze(input) {
    const checks = [];
    const check = (name, status, detail) => checks.push({ name, status, detail: detail || '' });
    const called = (input.called || []).map(Number);
    const allPatterns = input.patterns || [];
    const patterns = allPatterns.filter((p) => p.enabled !== false);
    const base = { event: input.event || {}, project: input.project || {}, called, generatedAt: input.generatedAt || null };
    const failed = (reason) => {
      check('Results can be computed', 'FAIL', reason);
      return { ...base, ok: false, final: false, status: 'FAILED', checks, error: reason, patterns: [], cards: [], awards: [], summary: null };
    };

    // ---- 1. called numbers
    const badNums = called.filter((n) => !(Number.isInteger(n) && n >= 1 && n <= 75));
    const dupNums = called.filter((n, i) => called.indexOf(n) !== i);
    if (!called.length) return failed('No called numbers. Choose a round, or enter the called numbers.');
    if (badNums.length) return failed(`Called numbers must be 1–75. Not valid: ${badNums.join(', ')}`);
    if (dupNums.length) return failed(`A number can only be called once. Repeated: ${[...new Set(dupNums)].join(', ')}`);
    check('Called numbers', 'PASS', `${called.length} numbers, all 1–75, none repeated`);

    // ---- 2. cards
    const fp = formatProblem(input.rules);
    if (fp) return failed(fp);
    const all = input.cards || [];
    if (!all.length) return failed('The open card project has no cards. Generate or open the cards used in this round (Bingo Cards).');
    const serialSeen = new Set(); const keySeen = new Map(); const invalid = [];
    for (const c of all) {
      const cells = cellsOf(c.grid || []);
      const err = R.validateCard(cells.map((v, i) => (i === FREE ? 0 : v)));
      if (err || cells[FREE] !== 0) invalid.push(`#${c.label || c.serial}: ${err || 'centre is not FREE'}`);
      if (serialSeen.has(c.serial)) invalid.push(`card number ${c.serial} appears twice`);
      serialSeen.add(c.serial);
      const k = keyOf(cells); if (keySeen.has(k)) invalid.push(`#${c.label || c.serial} has the same numbers as #${keySeen.get(k)}`); else keySeen.set(k, c.label || c.serial);
    }
    if (invalid.length) return failed(`Card check failed: ${invalid.slice(0, 5).join('; ')}${invalid.length > 5 ? ` (+${invalid.length - 5} more)` : ''}`);
    let wanted;
    try { wanted = parseSerials(input.participating); } catch (e) { return failed(e.message); }
    const bySerial = new Map(all.map((c) => [Number(c.serial), c]));
    if (wanted) {
      const missing = wanted.filter((s) => !bySerial.has(s));
      if (missing.length) return failed(`Participating cards not in the project: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''} (the project has cards 1–${all.length})`);
    }
    const cards = wanted ? wanted.map((s) => bySerial.get(s)) : all;
    check('Participating cards', 'PASS', `${cards.length} of ${all.length} generated cards (${wanted ? 'selected card numbers' : 'all cards'}); all valid 75-ball cards, no duplicates`);

    // ---- 3. patterns and prizes (the existing Patterns & Prizes list)
    if (!patterns.length) return failed('No patterns are switched on (Patterns & prizes).');
    const blackout = patterns.find((p) => p.kind === BLACKOUT);
    if (!blackout) return failed('The Full House / Blackout pattern is switched off. The round cannot end.');
    const order = new Map(R.KINDS.map((k, i) => [k, i]));
    const pats = patterns.map((p) => ({ id: p.id, kind: p.kind, name: p.name, group: p.group, prizeName: p.prizeName, value: R.prizeValue(p.prizeName),
      needed: R.numbersNeeded(p.kind), variants: R.variants(p.kind), order: order.has(p.kind) ? order.get(p.kind) : 100 }));
    const unpriced = pats.filter((p) => p.value == null);
    if (unpriced.length) check('Prize amounts', 'WARN', `No prize amount set for: ${unpriced.map((p) => p.name).join(', ')}. Those prizes cannot be totalled.`);
    else check('Prize amounts', 'PASS', `${pats.length} patterns, every prize has an amount`);
    const off = allPatterns.filter((p) => p.enabled === false);

    // ---- 4. every pattern against every card
    const calledAt = new Map(called.map((n, i) => [n, i + 1]));
    const at = (cells, i) => (i === FREE ? 0 : calledAt.get(cells[i]) || null);
    const cardRows = cards.map((c) => {
      const cells = cellsOf(c.grid);
      const done = [];
      for (const p of pats) {
        let best = null;
        for (const v of p.variants) {
          let mx = 0, ok = true;
          for (const i of v) { const t = at(cells, i); if (t == null) { ok = false; break; } if (t > mx) mx = t; }
          if (ok && (best == null || mx < best)) best = mx;
        }
        if (best != null) done.push({ patternId: p.id, kind: p.kind, name: p.name, prizeName: p.prizeName, value: p.value, atCall: best, needed: p.needed });
      }
      const ranked = R.rankQualifying(done);
      const unranked = done.filter((q) => q.value == null);
      // Highest-prize-only: decided only when every completed pattern has an amount (or there is just one).
      const undecided = done.length > 1 && unranked.length > 0;
      const prize = !done.length || undecided ? null : ranked[0];
      const marked = 1 + cells.filter((n, i) => i !== FREE && calledAt.has(n)).length;
      return { serial: Number(c.serial), label: String(c.label || c.serial), cardId: c.cardId || '', key: keyOf(cells), cells,
        completed: done.map((q) => q.patternId), completedAt: Object.fromEntries(done.map((q) => [q.patternId, q.atCall])), marked,
        prize: prize ? { patternId: prize.patternId, name: prize.name, prizeName: prize.prizeName, value: prize.value, atCall: prize.atCall } : null,
        undecided, blackoutAt: done.find((q) => q.kind === BLACKOUT) ? done.find((q) => q.kind === BLACKOUT).atCall : null };
    });
    check('Pattern check', 'PASS', `${pats.length} patterns × ${cards.length} cards = ${pats.length * cards.length} checks against ${called.length} called numbers`);

    // ---- 5. first full blackout
    const boCalls = cardRows.filter((c) => c.blackoutAt != null).map((c) => c.blackoutAt);
    const firstCall = boCalls.length ? Math.min(...boCalls) : null;
    const firstCards = firstCall == null ? [] : cardRows.filter((c) => c.blackoutAt === firstCall);
    const declared = (input.awards || []).filter((a) => a.patternId === R.BLACKOUT_ID);
    const declaredCards = declared.map((a) => (a.cardKey ? cardRows.find((c) => c.key === a.cardKey) || null : undefined));
    let final = false;
    if (firstCall == null) {
      check('Full Blackout', 'WARN', (input.winners || []).length
        ? 'A Blackout winner was declared, but none of the participating cards has every number called. Check the card project and the participating card numbers.'
        : 'No participating card has a Full Blackout yet. These are PROVISIONAL results – the round has not ended.');
    } else {
      const ids = firstCards.map((c) => '#' + c.label).join(', ');
      const late = called.length - firstCall;
      if (late > 0) check('Full Blackout', 'WARN', `First Full Blackout: card ${ids} on call #${firstCall}, but ${late} more number(s) were called after it. The round should have ended on call #${firstCall}.`);
      else check('Full Blackout', 'PASS', `First Full Blackout: card ${ids} on call #${firstCall} (the last call). The round ended correctly.`);
      final = true;
      if (declared.length) {
        const unknown = declaredCards.filter((c) => c === undefined).length;
        const notInSet = declaredCards.filter((c) => c === null).length;
        const match = declaredCards.filter((c) => c && c.blackoutAt === firstCall).length;
        if (notInSet) check('Declared Blackout card', 'WARN', 'The card checked when the Blackout was declared is not one of the participating generated cards.');
        else if (unknown && !match) check('Declared Blackout card', 'WARN', `The Blackout winner (${declared.map((a) => a.player).join(', ')}) was declared by name only; the card was not checked in the app. Card ${ids} has the Blackout in the data.`);
        else check('Declared Blackout card', 'PASS', `Declared winner ${declared.map((a) => a.player).join(', ')} – card ${declaredCards.filter(Boolean).map((c) => '#' + c.label).join(', ')} verified`);
      }
    }

    // ---- 6. statistics per pattern (each card counted at most once per pattern)
    const N = cards.length;
    const stats = pats.map((p) => {
      const hit = cardRows.filter((c) => c.completed.includes(p.id));
      const won = cardRows.filter((c) => c.prize && c.prize.patternId === p.id);
      return { id: p.id, kind: p.kind, name: p.name, group: p.group, prizeName: p.prizeName, value: p.value, order: p.order,
        completed: hit.length, percent: pct(hit.length, N), firstCall: hit.length ? Math.min(...hit.map((c) => c.completedAt[p.id])) : null,
        awards: won.length, awardTotal: p.value == null ? (won.length ? null : 0) : won.length * p.value,
        completionValue: p.value == null ? null : hit.length * p.value };
    });
    const dupCount = stats.some((s) => s.completed > N) || cardRows.some((c) => new Set(c.completed).size !== c.completed.length);
    check('No double counting', dupCount ? 'FAIL' : 'PASS', dupCount ? 'A card was counted twice for one pattern' : 'Each card is counted at most once per pattern; a card may complete several patterns');

    // ---- 7. prizes: one per card, the highest
    const awards = cardRows.filter((c) => c.prize).map((c) => ({ serial: c.serial, label: c.label, cardId: c.cardId, ...c.prize }));
    const undecided = cardRows.filter((c) => c.undecided);
    const eligibleOk = awards.every((a) => { const c = cardRows.find((x) => x.serial === a.serial); return c.completed.includes(a.patternId); });
    check('Prize eligibility', eligibleOk ? 'PASS' : 'FAIL', eligibleOk ? `${awards.length} card(s) completed at least one pattern; each prize is for a pattern that card completed` : 'A prize was given for a pattern the card did not complete');
    const highestOk = awards.every((a) => { const c = cardRows.find((x) => x.serial === a.serial); return c.completed.every((id) => { const v = stats.find((s) => s.id === id).value; return v == null || a.value == null || v <= a.value; }); });
    const onePer = new Set(awards.map((a) => a.serial)).size === awards.length;
    check('Highest-prize-only rule', highestOk && onePer ? (undecided.length ? 'WARN' : 'PASS') : 'FAIL',
      !(highestOk && onePer) ? 'A card received more than one prize, or not its highest prize'
        : undecided.length ? `${undecided.length} card(s) completed a pattern with no prize amount, so their highest prize cannot be chosen: ${undecided.slice(0, 8).map((c) => '#' + c.label).join(', ')}`
          : `One prize per card, always the card's highest; ${cardRows.filter((c) => c.completed.length > 1).length} card(s) completed more than one pattern`);
    const known = awards.filter((a) => a.value != null);
    const total = known.reduce((t, a) => t + a.value, 0);
    const byPattern = stats.reduce((t, s) => t + (s.awardTotal || 0), 0);
    const recon = Math.abs(total - byPattern) < 1e-9 && stats.reduce((t, s) => t + s.awards, 0) === awards.length;
    check('Prize total reconciliation', recon ? (known.length === awards.length ? 'PASS' : 'WARN') : 'FAIL',
      recon ? `${peso(total)} = sum of ${known.length} individual prize(s) = sum of the per-pattern totals${known.length === awards.length ? '' : ` (${awards.length - known.length} prize(s) without an amount are not included)`}` : 'The prize total does not match the individual prizes');
    const budget = input.budget == null || input.budget === '' ? null : Number(input.budget);
    if (budget != null && Number.isFinite(budget) && total > budget) check('Prize budget', 'WARN', `Prize liability ${peso(total)} is over the budget ${peso(budget)} by ${peso(total - budget)}`);

    // ---- 8. prizes recorded during the game (Check card & assign prize) vs computed
    const recorded = (input.awards || []).map((a) => {
      const c = a.cardKey ? cardRows.find((x) => x.key === a.cardKey) : null;
      const expect = c && c.prize ? c.prize.patternId : null;
      const same = !!c && !!expect && (a.patternId === expect || (LEGACY[a.patternId] || []).includes(expect));
      return { player: a.player, patternId: a.patternId, patternName: a.patternName, prizeName: a.prizeName, cardKey: a.cardKey || null,
        serial: c ? c.serial : null, label: c ? c.label : null, status: !a.cardKey ? 'NAME ONLY' : !c ? 'CARD NOT IN SET' : same ? 'MATCHES' : 'DIFFERENT',
        expected: c && c.prize ? `${c.prize.name} – ${c.prize.prizeName}` : c ? 'no prize' : '' };
    });
    if (recorded.length) {
      const bad = recorded.filter((r) => r.status === 'DIFFERENT' || r.status === 'CARD NOT IN SET');
      check('Prizes recorded during the game', bad.length ? 'WARN' : 'PASS', bad.length
        ? `${bad.length} recorded prize(s) differ from the computed result: ${bad.slice(0, 5).map((r) => `${r.player} (${r.status.toLowerCase()})`).join(', ')}`
        : `${recorded.length} recorded prize(s) agree with the computed result${recorded.some((r) => r.status === 'NAME ONLY') ? ' (name-only records could not be matched to a card)' : ''}`);
    }

    const status = checks.some((c) => c.status === 'FAIL') ? 'FAILED' : checks.some((c) => c.status === 'WARN') ? 'WARNING' : 'PASSED';
    const values = known.map((a) => a.value);
    const summary = {
      generatedCards: all.length, participating: N, participatingText: wanted ? String(input.participating).trim() : 'All',
      calledCount: called.length, blackoutCall: firstCall, blackoutCards: firstCards.map((c) => c.label),
      completionsTotal: stats.reduce((t, s) => t + s.completed, 0), patternsCompleted: stats.filter((s) => s.completed).length,
      cardsWithPattern: cardRows.filter((c) => c.completed.length).length,
      winningCards: awards.length, prizesAwarded: awards.length, totalPrize: total, highestPrize: values.length ? Math.max(...values) : null,
      undecided: undecided.length, unpricedAwards: awards.length - known.length,
      budget: budget != null && Number.isFinite(budget) ? budget : null, remaining: budget != null && Number.isFinite(budget) ? budget - total : null,
    };
    return { ...base, ok: status !== 'FAILED', final, status, checks, summary, patterns: stats, offPatterns: off.map((p) => p.name),
      cards: cardRows.map(({ cells, key, ...c }) => ({ ...c, numbers: cells })), awards, recorded,
      variants: Object.fromEntries(pats.map((p) => [p.id, p.variants])) };
  }

  /** Sorting choices for the pattern table. Ties keep the highest-prize display order. */
  const SORTS = {
    count: ['Most cards completed', (a, b) => b.completed - a.completed],
    fewest: ['Fewest cards completed', (a, b) => a.completed - b.completed],
    percent: ['Highest completion %', (a, b) => b.percent - a.percent],
    prize: ['Highest prize', (a, b) => (b.value ?? -1) - (a.value ?? -1)],
  };
  function sortPatterns(list, key) {
    const tie = (a, b) => (b.value ?? -1) - (a.value ?? -1) || a.order - b.order;
    const f = (SORTS[key] || SORTS.count)[1];
    return [...list].sort((a, b) => f(a, b) || tie(a, b));
  }

  /** Everything needed to redo the analysis on another PC / phone (export "game data"). */
  function gameData(input) {
    return { format: 'PHASES-BINGO-RESULTS', version: 1, savedAt: new Date().toISOString(), ...input };
  }
  function readGameData(obj) {
    if (!obj || obj.format !== 'PHASES-BINGO-RESULTS') throw new Error('This is not a PHASES Bingo results game file.');
    if (!Array.isArray(obj.cards) || !Array.isArray(obj.called) || !Array.isArray(obj.patterns)) throw new Error('The game file is incomplete.');
    return obj;
  }

  const api = { analyze, parseSerials, sortPatterns, SORTS, gameData, readGameData, formatProblem, peso, pct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BingoResults = api;
})(typeof self !== 'undefined' ? self : this);
