# PHASES CHRISTMAS APP 2.2.0 – Test report

Date: 2026-12-11.
Scope: Bingo Blackout results & prize analytics, the Two Lines split, Patterns & prizes ordering, and the Windows exe and Android APK builds.

## Summary

| Test suite | Result |
|---|---|
| Results calculation tests: `node tests\results_test.js` | **26 / 26 passed** |
| Engine tests: `npm run test:engine`, run by `build.bat` (77 card-engine + 9 results) | **86 / 86 passed** |
| End-to-end on the **built Windows exe**: `node tests\run_e2e.js --exe dist\PHASES_CHRISTMAS_APP.exe` | **84 / 84 passed** |
| Android desktop harness: `android-app\test-harness`, the Android files with the real Python engine | **25 / 25 passed** |
| Android APK build (`android-app\build-apk.bat`) | Built: `PHASES_CHRISTMAS_APP-2.2.0-android.apk`, debug-signed |

**Not tested:** the APK on a real Android phone or tablet. No device or emulator is available on the build PC.

## 1. Hand-worked two-line cases (expected answers written by hand)

Test card: row *r*, column *c* holds *c × 15 + r + 1*, so B = 1–5, I = 16–20, N = 31–35, G = 46–50, O = 61–65; the centre is FREE. Prizes are the event's own list.

| # | Numbers called | Expected patterns | Expected prize | Result |
|---|---|---|---|---|
| 1 | rows 1 and 5 | Single Horizontal, **Two Horizontal Lines** (not Two Vertical) | Two Horizontal ₱500 | pass |
| 2 | columns B and O | Single Vertical, **Two Vertical Lines** (not Two Horizontal) | Two Vertical ₱500 | pass |
| 3 | row 1 + column B | Single Horizontal, Single Vertical – **neither two-line pattern** | ₱300 | pass |
| 4 | row 1 + main diagonal | Single Horizontal, Diagonal – **neither two-line pattern** | Diagonal ₱400 | pass |
| 5 | rows 1, 2 and 5 | Two Horizontal Lines | – | pass |
| 6 | columns B, I and O | Two Vertical Lines | – | pass |
| 7 | rows 1, 2 + columns G, O | Horizontal, Vertical, Diagonal (see note), **both** two-line patterns. Each counted once in statistics. | **one** prize: Two Horizontal ₱500 (equal ₱500 → standard order) | pass |
| – | rows 3 and 4 (through FREE) | Two Horizontal Lines | – | pass |
| – | rows 1, 5 + columns B, O | includes Edge / Border | Border ₱1,800 (highest) | pass |

Note on case 7: my first hand answer missed that the main diagonal is also complete. The diagonal's squares are row 1/B, row 2/I, FREE, row 4/G and row 5/O, and all of them are in the called rows and columns. The app was right and the expected answer was corrected. The prize is unchanged, because the diagonal is ₱400 and the two-line patterns are ₱500.

## 2. Hand-worked round with three cards

Card 1 is the test card. Cards 2 and 3 are the same card with columns B and I moved up by 5 and by 10. The calls were columns N, G and O, then card 1's B and I columns: 24 numbers.

| Item | Expected (by hand) | App |
|---|---|---|
| Single Vertical / Two Vertical | 3 cards, 100% | 3, 100% |
| Full Blackout | 1 card (#001), 33.33%, on call #24 (the last call) | same |
| Prizes | #001 Blackout ₱20,000; #002 and #003 Two Vertical ₱500 each | same |
| Total liability | ₱21,000; with budget ₱25,000, ₱4,000 remains | same |
| Participating cards 2–3 only | no Blackout → PROVISIONAL / WARNING; Two Vertical 100% | same |

Invalid inputs return **FAILED** without any figures. The cases tested:
* no calls;
* a repeated number;
* a number above 75;
* 90-ball cards;
* a participating card number that does not exist;
* a card with a number in the wrong column.

A completed pattern without a prize amount makes that card **REVIEW**; the app does not guess its prize. Numbers called after the first Blackout produce a WARNING.

## 3. Full 400-card rounds against independent calculations

Each round was checked three independent ways:
1. **A naive count**, written separately in the test. It counts complete rows, columns and diagonals directly on each marked card, for the single lines, two-line patterns, X, border and Blackout.
2. **The Python engine's recomputation.** This is separate code with its own pattern shapes and its own prize-amount reading. It recomputes every card, every pattern count, the first Blackout and every prize, and must match exactly.
3. **A tampered result** (total + ₱300) given to the engine. It was correctly rejected as FAILED.

| Round | Cards | Calls | First Blackout | Two Horizontal | Two Vertical | Prizes | Total | Status |
|---|---|---|---|---|---|---|---|---|
| Simulation, `results_test.js` | 400 | 61 | call #61, card #039 | 220 (55.00%) | 234 (58.50%) | 392 | ₱256,100 | PASSED |
| Real app, source run | 400 | 64 | call #64, cards #136 and #260 (tie) | 291 (72.75%) | 370 (92.50%) | 400 | ₱336,900 | PASSED |
| Real app, built exe (first build) | 400 | 61 | call #61, card #315 | 239 (59.75%) | 251 (62.75%) | 398 | ₱281,700 | PASSED |
| Real app, **final built exe** (sample report) | 400 | 61 | call #61, card #087 | 245 (61.25%) | 271 (67.75%) | 395 | ₱271,000 | PASSED |

In every round:
* the naive counts agree with the app;
* one prize per card, always that card's highest;
* the total equals the sum of the individual prizes and the sum of the per-pattern totals;
* the prizes recorded during the game ("Check card & assign prize") agree with the computed ones.

## 4. Windows ↔ Android

* The Android harness played a round and computed the results on the Android code path, including the Python engine through `android_bridge.py`. It then saved the game file to Download/PHASES.
* The **Windows code computed identical results from that file**, compared field by field: summary, every pattern, every prize and every card.
* Reopening the file through the Android file picker also gave identical results.
* On Windows, saving and reopening a game file gave identical results.

## 5. Existing features (regression)

The 84 Windows end-to-end checks also cover everything that existed before 2.2:
* Christmas media screens, import and playback;
* the live game;
* 400-card generation and validation;
* the design editor and logo;
* card PDFs on A4, long and short bond paper;
* CSV export, Save as;
* reopening v1.0 and v1.1 projects and templates;
* product name;
* a contrast audit (all text at least 4.5:1);
* no JavaScript errors;
* real data folders untouched.

The 25 Android checks cover the same areas on the Android code path.

## 6. Paper sizes (changed in 2.2.0)

Long bond paper is now 8.5 × 13 in (215.9 × 330.2 mm) and short bond 8.5 × 11 in (215.9 × 279.4 mm).
* **Engine tests** check page size, card size (107.95 × 165.1 mm and 107.95 × 139.7 mm), margins, spacing and centring.
* **End-to-end checks 6g/6h/6i** export all 400 cards on each paper. They read every PDF back and check 100 pages of the exact paper size, 4 complete cards per page, and card numbers 001–400 in order.
* **A4 is unchanged.**

## 7. Sample outputs

`dist\sample_results\` (from the built-exe test round, 400 test cards):
* `PHASES_Bingo_Round_1_Results_SAMPLE.pdf`
* `PHASES_Bingo_Round_1_Results_SAMPLE.xlsx`
* `PHASES_Bingo_Round_1_Results_SAMPLE.csv`
* `PHASES_Bingo_Round_1_GameData_SAMPLE.json`

They use test cards and simulated calls, not a real event.

`dist\sample_pdfs\PHASES_BINGO_CARDS_LongBond_8.5x13in_TEST.pdf` and `..._ShortBond_8.5x11in_TEST.pdf` contain 400 test cards on the new paper sizes.
