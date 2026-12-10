# PHASES CHRISTMAS APP 2.0

One Windows app for the PHASES Electrical Contractor Corporation Christmas party. It works fully offline and has three parts:

| Main-menu tile | What it does |
|---|---|
| **Media Player** | The DJ console, music/video library, history, dashboard and settings. Unchanged from PHASES Christmas Party 1.4.1. |
| **Bingo Blackout** | The live game: coordinator, patterns and prizes, rules, game history and the stage screen. Unchanged from 1.4.1. |
| **Bingo Cards** | The former *PHASES Bingo Generator*, now built in. It generates up to 400 unique cards and checks them for duplicates. It also has a design editor, card preview, PDF export on A4, long bond or short bond paper (four cards per page) and card projects. |

The Bingo Cards screens are inside the **Bingo Blackout** section, under the sidebar heading **PRINTED CARDS**:
- Generate cards
- Design editor
- Preview cards
- Export PDF
- Card settings

---

## 1. Installing and starting the app

The app needs no installation and no internet connection. Choose **one** of these:

* **`PHASES_CHRISTMAS_APP.exe`** is a single file. Copy it anywhere and double-click it.
  - Each start takes about 8–10 seconds, because the file first unpacks itself to a temporary folder.
* **`PHASES_CHRISTMAS_APP-2.1.0-win-x64.zip`** is the folder version. It starts in under a second, so it is recommended for the party PC.
  1. Unzip it, for example to `C:\PHASES_CHRISTMAS_APP\`.
  2. Double-click `PHASES_CHRISTMAS_APP.exe` inside the folder.
  3. Optional: right-click the exe and choose **Show more options → Send to → Desktop (create shortcut)**.

If Windows SmartScreen says *"Windows protected your PC"*, click **More info → Run anyway**. The app is not code-signed.

### Your existing data is kept

| Data | Folder | Notes |
|---|---|---|
| Music library, Bingo Blackout games and settings | `%APPDATA%\PHASES Christmas Party` | Same folder as version 1.4.1, so everything is still there. |
| Bingo card projects, design templates and card settings | `%APPDATA%\PHASES Bingo Generator` | Same folder as the stand-alone Bingo Generator. It stays separate from the Christmas data. |

* Card projects from Bingo Generator 1.0 and 1.1 (`.phbingo`) open with all their cards.
* Design templates (`.phdesign`) from those versions load as well.
* The old stand-alone apps are not needed any more, but they still work if you keep them.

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
* **Paper size:** A4 (210 × 297 mm, the default), Long bond paper (8 × 13 in, 203.2 × 330.2 mm) or Short bond paper (8 × 11 in, 203.2 × 279.4 mm). Pages are portrait, with **4 cards per page (2 × 2)** or **1 card per page**.
* **The card size follows the paper.** The cards share the sheet equally and are centred, so they are as large as possible. With 0 mm margins and spacing (the default) each card is:

  | Paper | Each card (4 per page) |
  |---|---|
  | A4 | 105 × 148.5 mm (A6, the same as before) |
  | Long bond | 101.6 × 165.1 mm |
  | Short bond | 101.6 × 139.7 mm |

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

---

## 3. Source code and how it fits together

```
PHASES_CHRISTMAS_APP/
├─ main/                 Electron main process
│  ├─ main.js            windows, IPC, data folder, quit handling (Christmas 1.4.1 + Bingo Cards wiring)
│  ├─ bingoCards.js      starts/talks to the Bingo Cards engine (JSON lines over stdin/stdout), auto-save
│  ├─ bingo.js player.js library.js store.js preload.js   ← unchanged from 1.4.1
├─ renderer/             screens
│  ├─ control.html/.js/.css   control window (Christmas 1.4.1 + menu tile, sidebar group, contrast fixes)
│  ├─ cards.js / cards.css    the five Bingo Cards screens (new)
│  └─ stage.*                  audience screen (only the window title changed)
├─ shared/               Bingo Blackout rules etc. – unchanged from 1.4.1
├─ engine/               Bingo Cards engine = the tested Python code of PHASES Bingo Generator 1.1
│  ├─ phases_bingo/      card generation, validation, design, renderer, PDF/CSV export, projects
│  ├─ engine_server.py   command server used by the app (no window; started hidden)
│  ├─ tests/             77 automatic tests (incl. reopening a v1.0 project)
│  └─ phases_bingo_engine.spec   PyInstaller recipe
├─ tests/run_e2e.js      end-to-end test that drives the real app (69 checks)
├─ build/icon.png/.ico   app icon
├─ build.bat             builds everything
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

### Tests
| Command | What it checks |
|---|---|
| `npm run test:engine` | The 77 engine tests: generation, uniqueness, validation, PDF size and pages on A4, long and short bond paper, design scaling, fonts, design, Name/Pattern fields, FREE image, projects, templates, v1.0 compatibility. |
| `node tests\run_e2e.js` | Starts the real app with temporary data folders and makes **69 checks**: Christmas screens, live game, 400 cards, design editor, logo upload, PDF on all three paper sizes, old projects, name, contrast audit and clean exit. |
| `node tests\run_e2e.js --exe dist\PHASES_CHRISTMAS_APP.exe` | The same checks on a built exe. |

The end-to-end test never writes to your real data folders. It checks before and after that they are unchanged.
