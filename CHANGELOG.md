# Changelog – PHASES CHRISTMAS APP

## 2.2.0 – 2026-12-11
### Packaging: Windows installer (same app, same version)
- New **`PHASES_CHRISTMAS_APP-2.2.0-Setup.exe`**, made from the folder version by `build-installer.bat`. The app files are byte-identical to the folder version.
- Installs for the current user only, with no administrator rights, in `%LOCALAPPDATA%\Programs\PHASES_CHRISTMAS_APP`.
- Adds a Start menu shortcut, an optional desktop shortcut (tick box on the last page, or `/DESKTOP` for silent installs) and an uninstaller in Windows *Installed apps*.
- Includes the sample card PDFs and sample results in a `samples` folder.
- Uninstalling keeps all user data in `%APPDATA%`.
- Setup and Uninstall only close a copy of the app that runs from the install folder. Portable copies are never closed.
- The portable exe and the zip are unchanged.

### New: Bingo Blackout results & prize analytics (Windows and Android)
- **Results & analytics** screen.
  - After a round, every pattern is checked on every participating card against the actual called numbers. The cards come from the open card project.
  - It shows each pattern's count, completion % and prize, and the prizes actually awarded under the one-prize-per-card (highest) rule. Prize summary tiles, two bar charts, a card lookup and a comparison with the prizes recorded during the game are included.
  - The participating-card ranges are the denominator for every %. The prize budget and event name are optional.
  - Sort the pattern table by most or fewest cards, completion % or prize.
- **Validation status** PASSED / WARNING / FAILED, with the details of every check (first Full Blackout, calls after it, double counting, eligibility, highest-prize-only, reconciliation, budget, recorded prizes). The Python engine **recomputes every result independently**, and any difference makes the status FAILED. Patterns without a prize amount are marked REVIEW, never guessed.
- **Export results:**
  - PDF report;
  - Excel workbook with the sheets Game Summary, Pattern Statistics, Individual Card Results, Prize Awards and Called Numbers;
  - CSV of the raw pattern-completion data;
  - a game file (.json) that moves a round between PC and Android, with identical results on both.
- Bingo Blackout sidebar reorganised:
  - **BINGO BLACKOUT:** Generate cards, Patterns & prizes, Game control / called numbers, Results & analytics, Export results.
  - **MORE:** Rules, Game history.
  - **PRINTED CARDS:** Design editor, Preview cards, Print cards (PDF), Card settings.

### Changed
- **Two Lines** is now two separate patterns: **Two Horizontal Lines** (₱500, any two rows) and **Two Vertical Lines** (₱500, any two columns). A row plus a column, or any line plus a diagonal, completes neither. They are checked separately everywhere: live card check, prize assignment, results, reports, stage. Saved events are updated automatically: both new patterns take over the old Two Lines prize and on/off switch. Nothing else changes.
- **Patterns & prizes** (and the stage patterns board) list the patterns from the highest prize to the lowest, re-sorted whenever a prize changes. Equal prizes stay together in the standard order.
- Android: the APK now also includes the results module (openpyxl for Excel) and can open game files.
- **Paper sizes:** long bond paper is now **8.5 × 13 in** (215.9 × 330.2 mm) and short bond paper **8.5 × 11 in** (215.9 × 279.4 mm), up from 8 in wide. With 4 cards per page each card is 107.95 × 165.1 mm (long) or 107.95 × 139.7 mm (short). A4 is unchanged. Projects already set to long or short bond print on the new sizes automatically.
- `build.bat` no longer deletes the whole `dist` folder, only the Windows files it rebuilds.

### Unchanged
Card generation, the card engine, the game-ending condition (first verified Full Blackout), the live calling rules, every other pattern and every prize amount.

## 2.1.0 – 2026-12-10
### Bingo Cards – Export PDF
- New **Paper size** setting: A4 (default), Long bond paper (8 × 13 in) and Short bond paper (8 × 11 in). The PDF pages use the selected paper size.
- Cards are no longer fixed at A6. They share the sheet equally (2 × 2, centred) and are as large as the paper, margins and spacing allow: A4 = 105 × 148.5 mm, long bond = 101.6 × 165.1 mm, short bond = 101.6 × 139.7 mm.
- The card design is adapted to each card size automatically. Positions and boxes follow the card's width and height, and text, logos and lines scale evenly, so nothing is distorted, overlapping or cut off.
- The Export screen shows the paper size, layout, card size, margins and spacing, and the first-page preview updates straight away.
- The "Exact A6 / Fit to the available space" card-size choice was removed. With "1 card per page" the card now fills the page.
- On A4 with 4 cards per page the PDF is pixel-for-pixel the same as in 2.0.0. Card generation, duplicate checks and card numbers are unchanged. Older projects open as A4.
- New automated tests export all 400 cards on all three paper sizes and check page size, card size, scaling, overflow and serial order.

## 2.0.0 – 2026-12-10
PHASES Christmas Party 1.4.1 and PHASES Bingo Generator 1.1 are now one app: **PHASES CHRISTMAS APP**.

### New
- **Bingo Cards** module, opened from a new main-menu tile or from the Bingo Blackout sidebar under PRINTED CARDS. It has five screens:
  - Generate cards: up to 400 unique cards with duplicate validation.
  - Design editor: live preview, drag/resize text boxes, logo and FREE-space image, templates.
  - Preview cards: card search, plus claim checking that can use the numbers from the live game.
  - Export PDF: A4 with 4 × A6 per page or 1 per page, exact A6, cutting guides, CSV backup.
  - Card settings.
- Card generation and PDF export use the unchanged Bingo Generator 1.1 engine, which runs as a hidden helper.

### Changed
- The name is now **PHASES CHRISTMAS APP** in the window titles, header, main menu, PDF metadata, exe file name and version info, and taskbar ID. The exe is `PHASES_CHRISTMAS_APP.exe`.
- **Readability:** button and status colours now meet WCAG AA contrast (4.5:1):
  - green buttons are darker (#1F7A45);
  - red buttons are darker (#B83232);
  - orange buttons have dark text;
  - the "IN PROGRESS" / "PAUSED" / "READY" badges and the last-called number on the board are fixed.
- The main-menu footer shows "PHASES CHRISTMAS APP v2.0.0".

### Unchanged (on purpose)
- **Event mechanics:** the Media Player, Bingo Blackout rules, patterns, prizes, auto-calling and the stage screen. These source files are byte-identical to 1.4.1.
- The audience text on the stage screen still reads "PHASES CHRISTMAS PARTY", because it is the name of the event.
- **Data folders:** `%APPDATA%\PHASES Christmas Party` and `%APPDATA%\PHASES Bingo Generator`. Nothing is moved or overwritten, and old card projects and templates open as before.
