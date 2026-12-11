"""PDF and CSV export."""
from __future__ import annotations

import csv
import io
import os
import tempfile
from dataclasses import dataclass, asdict, fields
from math import ceil
from typing import Callable

from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from . import APP_VERSION, PRODUCT_NAME, MODULE_NAME
from .cards import Card, validate_batch, format_serial, FREE, BLANK
from .design import Design, CARD_W_MM, CARD_H_MM
from .renderer import draw_card, card_id_for
from .fonts import rl_font
from .design import DEFAULT_FONT
from .rules import GameRules

PAGE_W_MM, PAGE_H_MM = 210.0, 297.0          # A4 (default paper)
DEFAULT_PDF_NAME = "PHASES_BINGO_CARDS.pdf"
SIZE_EXACT = "exact"     # older projects only - cards now always fill the paper
SIZE_FIT = "fit"

# Paper sizes: key -> (label, width mm, height mm). Portrait.
PAPER_A4 = "a4"
PAPER_LONG = "long"
PAPER_SHORT = "short"
PAPERS = {
    PAPER_A4: ("A4", 210.0, 297.0),
    PAPER_LONG: ("Long bond paper (8.5 × 13 in)", 215.9, 330.2),
    PAPER_SHORT: ("Short bond paper (8.5 × 11 in)", 215.9, 279.4),
}


def paper_size_mm(key: str) -> tuple[float, float]:
    _, w, h = PAPERS.get(key, PAPERS[PAPER_A4])
    return w, h


class ExportError(Exception):
    pass


@dataclass
class PrintSettings:
    cards_per_page: int = 4          # 1 or 4
    size_mode: str = SIZE_FIT        # kept for older project files; not used any more
    margin_mm: float = 0.0
    spacing_mm: float = 0.0
    cutting_guides: bool = True
    filename: str = DEFAULT_PDF_NAME
    paper: str = PAPER_A4            # a4 | long | short

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, d):
        d = d or {}
        known = {f.name for f in fields(cls)}
        p = cls(**{k: v for k, v in d.items() if k in known})
        p.cards_per_page = 1 if int(p.cards_per_page) == 1 else 4
        p.size_mode = SIZE_FIT
        p.margin_mm = float(p.margin_mm)
        p.spacing_mm = float(p.spacing_mm)
        p.cutting_guides = bool(p.cutting_guides)
        p.paper = p.paper if p.paper in PAPERS else PAPER_A4
        return p


@dataclass
class Slot:
    x_mm: float   # left edge, from page left
    y_mm: float   # top edge, from page top
    w_mm: float
    h_mm: float


@dataclass
class Layout:
    slots: list
    page_w_mm: float
    page_h_mm: float
    margin_mm: float
    spacing_mm: float

    @property
    def card_w_mm(self):
        return self.slots[0].w_mm

    @property
    def card_h_mm(self):
        return self.slots[0].h_mm

    @property
    def scale(self):
        """Card size compared with A6 (smaller of the two directions)."""
        return min(self.card_w_mm / CARD_W_MM, self.card_h_mm / CARD_H_MM)


def compute_layout(ps: PrintSettings) -> Layout:
    """Card positions on the selected paper (portrait). The cards share the space
    left after the margins and spacing equally (2 x 2, or one card), so they are
    as large as possible; the block is centred. Raises ExportError if impossible."""
    if ps.margin_mm < 0 or ps.spacing_mm < 0:
        raise ExportError("Margins and spacing cannot be negative.")
    page_w, page_h = paper_size_mm(ps.paper)
    n = 2 if ps.cards_per_page == 4 else 1
    cw = (page_w - 2 * ps.margin_mm - (n - 1) * ps.spacing_mm) / n
    ch = (page_h - 2 * ps.margin_mm - (n - 1) * ps.spacing_mm) / n
    if cw < 40 or ch < 50:
        raise ExportError(
            f"The margins ({ps.margin_mm:g} mm) and spacing ({ps.spacing_mm:g} mm) leave only "
            f"{max(cw, 0):.1f} × {max(ch, 0):.1f} mm per card. Each card needs at least 40 × 50 mm - "
            "reduce the margins or the spacing.")
    block_w = n * cw + (n - 1) * ps.spacing_mm
    block_h = n * ch + (n - 1) * ps.spacing_mm
    x0 = (page_w - block_w) / 2
    y0 = (page_h - block_h) / 2
    slots = []
    for r in range(n):
        for col in range(n):
            slots.append(Slot(x0 + col * (cw + ps.spacing_mm), y0 + r * (ch + ps.spacing_mm), cw, ch))
    return Layout(slots=slots, page_w_mm=page_w, page_h_mm=page_h,
                  margin_mm=ps.margin_mm, spacing_mm=ps.spacing_mm)


def expected_pages(card_count: int, cards_per_page: int) -> int:
    return ceil(card_count / cards_per_page) if card_count else 0


def _draw_cut_guides(c, layout: Layout):
    page_w_mm, page_h_mm = layout.page_w_mm, layout.page_h_mm
    page_h = page_h_mm * mm
    c.saveState()
    c.setStrokeColor(HexColor("#9A9A9A"))
    c.setLineWidth(0.3)
    # dashed outline of every card position
    c.setDash(2, 2)
    for s in layout.slots:
        c.rect(s.x_mm * mm, page_h - (s.y_mm + s.h_mm) * mm, s.w_mm * mm, s.h_mm * mm, stroke=1, fill=0)
    c.setDash()
    # solid crop marks in the margins (where there is room)
    xs = sorted({round(s.x_mm, 3) for s in layout.slots} | {round(s.x_mm + s.w_mm, 3) for s in layout.slots})
    ys = sorted({round(s.y_mm, 3) for s in layout.slots} | {round(s.y_mm + s.h_mm, 3) for s in layout.slots})
    left, right = min(xs), max(xs)
    top, bottom = min(ys), max(ys)
    mark = 5.0
    gap = 1.0
    for x in xs:
        if top >= mark + gap:
            c.line(x * mm, page_h - (top - gap) * mm, x * mm, page_h - (top - gap - mark) * mm)
        if page_h_mm - bottom >= mark + gap:
            c.line(x * mm, page_h - (bottom + gap) * mm, x * mm, page_h - (bottom + gap + mark) * mm)
    for y in ys:
        if left >= mark + gap:
            c.line((left - gap) * mm, page_h - y * mm, (left - gap - mark) * mm, page_h - y * mm)
        if page_w_mm - right >= mark + gap:
            c.line((right + gap) * mm, page_h - y * mm, (right + gap + mark) * mm, page_h - y * mm)
    c.restoreState()


def build_pdf(target, cards: list[Card], rules: GameRules, design: Design, ps: PrintSettings,
              progress: Callable[[int, int], None] | None = None, total: int | None = None) -> int:
    """Write the PDF to ``target`` (path or file object). Returns page count."""
    layout = compute_layout(ps)
    total = total if total is not None else len(cards)
    paper_label = PAPERS[ps.paper][0]
    c = rl_canvas.Canvas(target, pagesize=(layout.page_w_mm * mm, layout.page_h_mm * mm), pageCompression=1,
                         initialFontName=rl_font(DEFAULT_FONT), initialFontSize=10)
    c.setTitle("PHASES Bingo Cards")
    c.setAuthor(PRODUCT_NAME)
    c.setSubject(f"{len(cards)} Bingo cards, {ps.cards_per_page} per page, {paper_label} "
                 f"({layout.page_w_mm:g} x {layout.page_h_mm:g} mm), cards "
                 f"{layout.card_w_mm:.1f} x {layout.card_h_mm:.1f} mm")
    c.setCreator(f"{PRODUCT_NAME} {APP_VERSION} - {MODULE_NAME}")
    try:
        c.setViewerPreference("PrintScaling", "None")   # ask viewers to print at 100 %
    except Exception:
        pass
    per = len(layout.slots)
    pages = 0
    page_h = layout.page_h_mm * mm
    size = (layout.card_w_mm, layout.card_h_mm)
    for start in range(0, len(cards), per):
        for slot, card in zip(layout.slots, cards[start:start + per]):
            draw_card(c, design, rules, card, total, x=slot.x_mm * mm,
                      y=page_h - (slot.y_mm + slot.h_mm) * mm, size_mm=size)
        if ps.cutting_guides:
            _draw_cut_guides(c, layout)
        c.showPage()
        pages += 1
        if progress:
            progress(min(start + per, len(cards)), len(cards))
    c.save()
    return pages


def export_pdf(path: str, cards: list[Card], rules: GameRules, design: Design, ps: PrintSettings,
               progress: Callable[[int, int], None] | None = None) -> int:
    """Validate, then export. Refuses to export duplicates or invalid cards."""
    report = validate_batch(cards, rules)
    if not report.ok:
        detail = "\n".join(report.summary_lines() + report.problems[:10])
        raise ExportError("Export refused: the cards did not pass validation.\n\n" + detail)
    if not path.lower().endswith(".pdf"):
        path += ".pdf"
    folder = os.path.dirname(os.path.abspath(path))
    if not os.path.isdir(folder):
        raise ExportError(f"The folder does not exist:\n{folder}")
    fd, tmp = tempfile.mkstemp(suffix=".pdf", dir=folder)
    os.close(fd)
    try:
        pages = build_pdf(tmp, cards, rules, design, ps, progress)
        if pages != expected_pages(len(cards), ps.cards_per_page):
            raise ExportError("Internal check failed: unexpected number of pages.")
        os.replace(tmp, path)
        if os.name != "nt":
            os.chmod(path, 0o644)
    except PermissionError:
        _silent_remove(tmp)
        raise ExportError(f"Cannot write to:\n{path}\n\nIf the PDF is open in another program, "
                          "close it and try again.")
    except Exception:
        _silent_remove(tmp)
        raise
    return pages


def page_preview_pdf(cards: list[Card], rules: GameRules, design: Design, ps: PrintSettings) -> bytes:
    """First page only, for the on-screen page layout preview."""
    per = 4 if ps.cards_per_page == 4 else 1
    buf = io.BytesIO()
    build_pdf(buf, cards[:per], rules, design, ps, total=len(cards) or 1)
    return buf.getvalue()


def _silent_remove(p):
    try:
        os.remove(p)
    except OSError:
        pass


# --------------------------------------------------------------------------
# CSV backup
# --------------------------------------------------------------------------
def export_csv(path: str, cards: list[Card], rules: GameRules, design: Design | None = None) -> None:
    total = len(cards)
    header = ["serial", "card_id", "fingerprint", "numbers_sorted"]
    header += [f"R{r + 1}C{c + 1}" for r in range(rules.rows) for c in range(rules.cols)]
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", newline="", encoding="utf-8-sig") as fh:
            w = csv.writer(fh)
            w.writerow(header)
            for card in cards:
                cells = []
                for row in card.grid:
                    for v in row:
                        cells.append("FREE" if v == FREE and v is not BLANK else ("" if v is BLANK else v))
                w.writerow([format_serial(card.serial, total),
                            card_id_for(design, card, total) if design else "",
                            card.fingerprint(),
                            " ".join(str(n) for n in sorted(card.numbers()))] + cells)
        os.replace(tmp, path)
    except PermissionError:
        _silent_remove(tmp)
        raise ExportError(f"Cannot write to:\n{path}\n\nIf the file is open in Excel, close it and try again.")
