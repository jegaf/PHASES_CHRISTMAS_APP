# Changelog – PHASES CHRISTMAS APP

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
