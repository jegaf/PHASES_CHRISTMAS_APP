# PHASES CHRISTMAS APP 2.2

One app for the PHASES Electrical Contractor Corporation Christmas party, for **Windows PCs and Android phones/tablets**. It works fully offline and has three parts:

| Main-menu tile | What it does |
|---|---|
| **Media Player** | The DJ console, music/video library, history, dashboard and settings. Unchanged from PHASES Christmas Party 1.4.1. |
| **Bingo Blackout** | The live game (game control / called numbers, patterns and prizes, rules, game history, stage screen) and, new in 2.2, **Results & analytics** and **Export results** after each round. |
| **Bingo Cards** | The former *PHASES Bingo Generator*, now built in. It generates up to 400 unique cards and checks them for duplicates. It also has a design editor, card preview, PDF export on A4, long bond or short bond paper (four cards per page) and card projects. |

The Bingo Blackout sidebar:

| Heading | Screens |
|---|---|
| **BINGO BLACKOUT** | Generate cards · Patterns & prizes · Game control / called numbers · Results & analytics · Export results |
| **MORE** | Rules · Game history |
| **PRINTED CARDS** | Design editor · Preview cards · Print cards (PDF) · Card settings |

---

## 1. Installing and starting the app

The app needs no internet connection. Choose **one** of these three Windows versions. They are the same app and use the same data folders.

### Windows installer (recommended for most PCs)
File: **`PHASES_CHRISTMAS_APP-2.2.0-Setup.exe`** (about 135 MB).

1. Double-click the Setup file.
   - If Windows SmartScreen says *"Windows protected your PC"*, click **More info → Run anyway**. The app is not code-signed.
2. No administrator password is needed. The app is installed for the current Windows user only, in `%LOCALAPPDATA%\Programs\PHASES_CHRISTMAS_APP`.
3. On the last page:
   - leave **Run PHASES CHRISTMAS APP** ticked to start it straight away;
   - tick or untick **Create a desktop shortcut**, as you prefer.
4. Click **Finish**.

After that:
* **Start the app:** Start menu → **PHASES CHRISTMAS APP**, or the desktop shortcut. It starts in about half a second.
* **Sample files:** the sample card PDFs and the sample results reports are in the `samples` folder inside the install folder.
* **Update:** run a newer Setup file. It installs over the old version and keeps your data.
* **Uninstall:** **Settings → Apps → Installed apps → PHASES CHRISTMAS APP 2.2.0 → Uninstall**. This removes the program, the Start menu shortcut and the desktop shortcut.
  - Your music library, games, card projects and templates in `%APPDATA%` are **kept**. To remove them as well, delete the two folders listed under *Your existing data is kept* below.
* **If the app is open during an install or uninstall:** Setup closes it first. It only closes the copy that runs from the install folder. A portable or zip copy that is running elsewhere is left alone.
* **Silent install (for IT use):** `PHASES_CHRISTMAS_APP-2.2.0-Setup.exe /S` installs with no questions. Add `/DESKTOP` to create the desktop shortcut as well. To uninstall silently, run `"Uninstall PHASES_CHRISTMAS_APP.exe" /S` in the install folder.

### Portable versions (no installation)
* **`PHASES_CHRISTMAS_APP.exe`** is a single file. Copy it anywhere and double-click it.
  - Each start takes about 8–10 seconds, because the file first unpacks itself to a temporary folder.
* **`PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip`** is the folder version. It starts in under a second, so it is recommended for the party PC.
  1. Unzip it, for example to `C:\PHASES_CHRISTMAS_APP\`.
  2. Double-click `PHASES_CHRISTMAS_APP.exe` inside the folder.
  3. Optional: right-click the exe and choose **Show more options → Send to → Desktop (create shortcut)**.
* Both are good for a USB stick, or for a PC where you cannot install programs.

If Windows SmartScreen says *"Windows protected your PC"*, click **More info → Run anyway**. The app is not code-signed.

### Android (phone or tablet)
* File: **`PHASES_CHRISTMAS_APP-2.2.0-android.apk`**. Needs Android 10 or newer on a 64-bit device. A 10-inch tablet in landscape is the best fit; on a phone the screens are shown scaled down.
* Copy the APK to the device (USB cable, Google Drive or a messaging app), open it, and allow **Install unknown apps** when Android asks. Installing 2.2.0 over 2.1.0 keeps the data on the device.
* It is the same app: the same screens, Bingo rules, card engine and results calculation as on Windows. Differences:
  - Music and videos are picked with Android's file picker (files or a whole folder) and copied into the app.
  - Exported files (card PDFs, results reports, game files) are saved in **Download/PHASES** on the device.
  - The stage appears full screen on the device, or on an external screen (HDMI / USB-C / wireless display) when one is connected.
* The APK has a test (debug) signature. It installs directly but cannot be published on the Play Store as it is.

### Your existing data is kept

| Data | Folder | Notes |
|---|---|---|
| Music library, Bingo Blackout games and settings | `%APPDATA%\PHASES Christmas Party` | Same folder as version 1.4.1, so everything is still there. |
| Bingo card projects, design templates and card settings | `%APPDATA%\PHASES Bingo Generator` | Same folder as the stand-alone Bingo Generator. It stays separate from the Christmas data. |

* Card projects from Bingo Generator 1.0 and 1.1 (`.phbingo`) open with all their cards.
* Design templates (`.phdesign`) from those versions load as well.
* The old stand-alone apps are not needed any more, but they still work if you keep them.

### Updating from 2.1 to 2.2 (data migration)
Nothing needs to be done by hand. The first time 2.2 starts it updates the saved Bingo Blackout settings once:
* The old **Two Lines** pattern becomes **Two Horizontal Lines** and **Two Vertical Lines**. Both get the prize Two Lines had (₱500), and its on/off setting.
* Every other pattern, every prize amount, the rules, the game history and the current round are kept unchanged. The previous file is kept as `bingo_state.json.bak` in the data folder.
* Card projects and the card engine data are not changed.
* Rounds saved with 2.1 can still be analysed in Results & analytics. A prize recorded then as "Two Lines" counts as matching either two-line pattern.

---

## 2. Bingo Cards – user guide

A bar at the top of every card screen shows the current **card project**:
- its name;
- whether it is saved;
- the number of cards;
- the validation result.

It also has **New project**, **Open…**, **Recent…**, **Save** and **Save as…**. Projects are saved automatically after generating cards and after design changes. You can turn this off in Card settings.

### Generate cards
1. Pick the **Game type**:
   - 75-ball (5 × 5, B-I-N-G-O, FREE centre);
   - 90-ball;
   - Custom, where you choose the grid, number range and column letters.
2. Enter the **Number of cards** (1–400) and click **Generate cards**.
3. The right-hand panel shows the **Unique card validation** result:
   - total cards;
   - unique cards;
   - duplicates;
   - invalid cards;
   - whether the serial numbers are sequential.

Two cards with the same numbers in a different order also count as duplicates. **PDF export is blocked unless every check passes.**

**Regenerate all cards…** replaces every card with a new batch. It asks for confirmation first, because cards that were already printed will no longer match.

### Design editor
The editor shows a live preview of the selected card on the left and the settings tabs on the right. Changing the design never changes the card numbers.

| Tab | Settings |
|---|---|
| **Header** | Title, subtitle and company name, each with font, size, bold, colour and alignment. Header height. **Logo** (Upload / Replace / Remove, PNG or JPG) with its position and height. |
| **Grid** | Cell size, spacing, line colours and thickness, and number style. Letter row. FREE text and colour. **FREE-space image** (upload, size 10–100 %; it is always centred and never extends past the cell). **Fit grid to card** button. |
| **Text elements** | Name, Pattern, instructions and any extra text boxes. Add, duplicate or delete them. You can use `{serial}`, `{card_id}` and `{total}` in the text. |
| **Footer** | Footer text, serial number and custom card ID format (e.g. `PHASES-2026-{serial}`). |
| **Card** | Background colour, border, inner margin. |

On the preview:
- **click** a text box to select it;
- **drag** it to move it;
- drag the **blue corner** to resize it;
- use the **arrow keys** to nudge it (**Shift** + arrow for bigger steps).

**Save template… / Load template…** reuse a design in other projects. **Reset to default design** restores the original look.

### Preview cards
* Find any card with the list, **Previous / Next**, or **Search by serial number**.
* Each card shows its serial number, card ID, fingerprint and rule check.
* **Verify a Blackout claim**:
  - Type the called numbers, or click **Use live game numbers** to copy the numbers already called in the running Bingo Blackout game.
  - **Check this card** shows which numbers are still missing.
  - **Find all winning cards** lists every card that has a complete Blackout.

### Export PDF
* **Paper size:** A4 (210 × 297 mm, the default), Long bond paper (8.5 × 13 in, 215.9 × 330.2 mm) or Short bond paper (8.5 × 11 in, 215.9 × 279.4 mm). Pages are portrait, with **4 cards per page (2 × 2)** or **1 card per page**.
* **The card size follows the paper.** The cards share the sheet equally and are centred, so they are as large as possible. With 0 mm margins and spacing (the default) each card is:

  | Paper | Each card (4 per page) |
  |---|---|
  | A4 | 105 × 148.5 mm (A6, the same as before) |
  | Long bond | 107.95 × 165.1 mm |
  | Short bond | 107.95 × 139.7 mm |

  Margins and spacing make the cards smaller by the same amount. You can also turn the cutting guides on or off.
* **The design adapts automatically.** You design the card once in the Design editor, at A6 size. When printing on other paper, the header, logo, grid, Name and Pattern fields, footer and borders are moved and resized to fill the new card in the same proportions. Text sizes, logos and lines scale by the smaller of the width and height change, so nothing is stretched, distorted or pushed outside the card. On long bond the cells become a little taller; on short bond everything is slightly smaller.
* The panel under the settings shows the paper size, the layout, each card's size in mm and the margins/spacing. The first-page preview updates as soon as you change any setting.
* The screen shows the expected page count (400 cards at 4 per page = 100 pages) and a preview of the first page.
* Choose a folder and file name, then click **Export PDF**. **Export CSV backup…** saves all card numbers as a spreadsheet.
* **When printing:** put the same paper size in the printer and print at 100 % / "Actual size". Do **not** use "Fit to page", or the cards will be shrunk.

### Card settings
* Defaults for new projects: number of cards, game type and PDF folder.
* Auto-save on or off, and whether to reopen the last project at start.
* The data folder location, with an **Open folder** button.
* Recent projects.

### Patterns & prizes
* The list is shown **highest prize first**. Patterns with the same prize stay together in the standard order (for example Letter S, Letter E, Flipped S at ₱2,000; Two Horizontal Lines before Two Vertical Lines at ₱500). Patterns without an amount go last.
* When you change a prize the list re-sorts by itself. The stage screen's patterns board uses the same order.
* **Two Horizontal Lines (₱500):** any two complete rows. **Two Vertical Lines (₱500):** any two complete columns. A row plus a column, or any line plus a diagonal, completes neither. Three rows still count as Two Horizontal Lines.

---

## 3. Bingo Blackout results & prize analytics (new in 2.2)

After a round (one continuous round that ends on the first verified Full Blackout), open **Bingo Blackout → Results & analytics**. The app checks **every pattern on every participating card** against the numbers that were actually called. Nothing is typed in by hand.

### Setting up the results
1. **Round / called numbers:** the round in progress or a saved round. You can also choose *Enter the called numbers by hand* (in calling order) or a game file from another device.
2. **Cards:** the card project open in Bingo Cards. Open the project whose cards were printed and played.
3. **Participating cards:** the card numbers that were given out, e.g. `1-350` or `1-300, 321-340`. Leave it empty if all cards were used. This number is the denominator of every percentage.
4. **Prize budget** (optional) and **Event name** appear in the reports.

### What you see
* **Status:**
  - **PASSED**: all results verified.
  - **WARNING**: the results are computed, but something needs checking.
  - **FAILED**: the results cannot be relied on. Nothing is shown as if it were a result.

  **PROVISIONAL** means no card has a Full Blackout yet.
* **Prize summary tiles:** total prize liability, prizes awarded, winning cards, highest prize, participating cards, numbers called, the first Full Blackout (call number and card number), and the remaining budget if a budget is set.
* **Pattern statistics:** for every pattern, the cards that completed it, *Completion % = cards that completed it ÷ participating cards × 100*, the prize, the prizes actually awarded and their total. Patterns nobody completed are listed with 0 and 0%. The table can be sorted by most or fewest cards, highest completion % or highest prize.
* **Charts:** cards completing each pattern (with %), and the prize money awarded per pattern.
* **Card lookup:** type a card number to see its numbers, every pattern it completed (with the call number), and its prize.
* **Prize awards:** every winning card with its single prize, plus a comparison with the prizes recorded during the game (*Check card & assign prize*).
* **Validation:** every check the app ran (see below).

### Two different calculations
1. **Pattern completion statistics** count every pattern each card completed. A card that has a Letter E also has lines, so it is counted under each of those patterns, but only once per pattern.
2. **Prize awards** follow the event rule of **one prize per card, the highest**.
   - Among equal prize amounts, the pattern that needs more numbers wins, then the standard pattern order. This is the same rule the live *Check card & assign prize* uses.
   - The total prize liability is the sum of these single prizes. The tie-breaking text in Rules (two players on the same call) is shown to players but does not change the amounts.

### Checks before a report is final
The app checks:
* that the called numbers are valid (1–75, no repeats);
* that the participating cards are valid 75-ball cards with no duplicates;
* every pattern against every card;
* the first Full Blackout, including whether any numbers were called after it;
* that the declared Blackout card matches;
* that nothing is counted twice;
* prize eligibility and the highest-prize-only rule;
* that the total equals the sum of the individual prizes and of the per-pattern totals;
* the budget;
* the prizes recorded during the game.

Then the Python card engine recomputes everything a second time with separate code, and any difference makes the status FAILED.

If a completed pattern has no prize amount (e.g. `₱_____`), that card is marked **REVIEW**. The app does not guess its prize.

### Export results
**Bingo Blackout → Export results:**
* **PDF report:** printable final report with the game summary, pattern statistics, charts, prize distribution, winning cards, validation and called numbers.
* **Excel (.xlsx):** worksheets *Game Summary, Pattern Statistics, Individual Card Results* (one row per card number, with its numbers and the call each pattern was completed on), *Prize Awards* and *Called Numbers*.
* **CSV:** raw pattern-completion data, one row per card.
* **Game file (.json):** everything needed to redo the analysis on another device: all card numbers, the called numbers, patterns & prizes and the recorded prizes. Open it on the other device (Export results → *Open a game file*); Windows and Android give identical results.

On Windows you choose where to save. On Android the files go to **Download/PHASES**.

---

## 4. Source code and how it fits together

```
PHASES_CHRISTMAS_APP/
├─ main/                 Electron main process
│  ├─ main.js            windows, IPC, data folder, quit handling (Christmas 1.4.1 + Bingo Cards wiring)
│  ├─ bingoCards.js      starts/talks to the Bingo Cards engine (JSON lines over stdin/stdout), auto-save
│  ├─ bingo.js player.js library.js store.js preload.js   ← unchanged from 1.4.1
├─ renderer/             screens
│  ├─ control.html/.js/.css   control window (Christmas 1.4.1 + menu tile, sidebar group, contrast fixes)
│  ├─ cards.js / cards.css    the Bingo Cards screens
│  ├─ results.js / results.css   Results & analytics and Export results (2.2)
│  └─ stage.*                  audience screen (only the window title changed)
├─ shared/               Bingo Blackout rules (bingoRules.js) and round results (bingoResults.js) – used by Windows and Android
├─ engine/               Bingo Cards engine = the tested Python code of PHASES Bingo Generator 1.1
│  ├─ phases_bingo/      card generation, validation, design, renderer, PDF/CSV export, projects,
│  │                     results.py = independent results check + PDF/Excel/CSV round reports (2.2)
│  ├─ engine_server.py   command server used by the app (no window; started hidden)
│  ├─ tests/             86 automatic tests (incl. reopening a v1.0 project and the results module)
│  └─ phases_bingo_engine.spec   PyInstaller recipe
├─ tests/run_e2e.js      end-to-end test that drives the real app (84 checks)
├─ tests/results_test.js calculation tests for the round results (hand-worked cases + 400-card round)
├─ android-app/          Android version (see android-app/README.md)
├─ build/icon.png/.ico   app icon
├─ build/installer.nsh   Windows installer options (per-user, desktop-shortcut tick box, safe app-closing)
├─ build.bat             builds everything
├─ build-installer.bat   makes the Windows Setup.exe from the folder version
└─ package.json          version, product name, electron-builder settings
```

**Why there is a Python engine.**
- The card generator, duplicate check and PDF layout are the original, tested Bingo Generator code.
- Reusing that code means the cards and PDFs are produced exactly as before: the same random-number method, and on A4 the same four A6 cards per page.
- In the packaged app the engine is a small hidden helper program (`resources\engine\phases_bingo_engine.exe`). Users never see it.

### Building from source (only needed for changes)
Requirements on the build PC: **Node.js 20+** and **Python 3.12+**.

```
build.bat
```
The script:
1. creates the Python environment;
2. runs the engine tests;
3. freezes the engine;
4. installs the Node packages;
5. builds the app;
6. creates the folder/zip version.

The results are saved in `dist\`.

To run from source without building, first create the Python environment (step 1 of `build.bat`), then run `npm start`.

`build.bat` only replaces the Windows files in `dist\` (other files there, such as the APK, are kept).

**Windows installer.** After `build.bat`, run:
```
build-installer.bat
```
* It packs the existing folder version (`dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64`) plus `dist\sample_pdfs` and `dist\sample_results` into `dist\PHASES_CHRISTMAS_APP-2.2.0-Setup.exe`.
* It reads the folder version but never changes it. The portable exe and the zip are not touched either.
* Work files go to `dist-installer\`, which can be deleted afterwards.
* The installer settings are in `package.json` (`build.nsis`) and `build\installer.nsh`.

The Android APK is built with `android-app\build-apk.bat`. See `android-app\README.md`.

### Tests
| Command | What it checks |
|---|---|
| `node tests\results_test.js` | **26 calculation checks** for the round results. They include the seven two-line scenarios worked out by hand, three hand-made cards with known counts and prizes, and the invalid-input cases. They also play a 400-card round, compared with a simple row/column count and with the Python engine's independent recomputation, plus a check that the engine catches a deliberately wrong total. |
| `npm run test:engine` | The 86 engine tests (77 card-engine tests + 9 results tests): generation, uniqueness, validation, PDF size and pages on A4, long and short bond paper, design scaling, fonts, design, Name/Pattern fields, FREE image, projects, templates, v1.0 compatibility. |
| `node tests\run_e2e.js` | Starts the real app with temporary data folders and makes **84 checks**. They cover the Christmas screens, live game, 400 cards, design editor, logo upload, PDF on all three paper sizes, old projects and the name. They also cover the 2.2 additions: Two Lines split, prize order, a full round with results, exports and the game-file round trip. Finally, a contrast audit and a clean exit. |
| `node tests\run_e2e.js --exe dist\PHASES_CHRISTMAS_APP.exe` | The same checks on a built exe. |

The end-to-end test never writes to your real data folders. It checks before and after that they are unchanged.
