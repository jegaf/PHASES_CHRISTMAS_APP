"""Draws a single Bingo card onto a ReportLab canvas.

The same code renders the PDF and the live preview (the preview is a one-card
PDF rasterised by Qt), so what you see in the editor is exactly what prints.
Text never overflows its box: it is wrapped and, if necessary, shrunk.
"""
from __future__ import annotations

import base64
import hashlib
import io
import random
from dataclasses import dataclass, field

from reportlab.lib.colors import HexColor, white
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas as rl_canvas

from .cards import Card, FREE, BLANK, format_serial, generate_grid
from .design import Design, TextStyle, CARD_W_MM, CARD_H_MM, DEFAULT_FONT
from .fonts import rl_font
from .rules import GameRules

LEADING = 1.18
MIN_FONT = 3.0


def color(value: str, fallback="#000000"):
    try:
        return HexColor(value)
    except Exception:
        return HexColor(fallback)


# --------------------------------------------------------------------------
# text fitting
# --------------------------------------------------------------------------
def wrap_text(text: str, font: str, size: float, width_pt: float) -> tuple[list[str], float]:
    """Greedy word wrap. Returns (lines, widest line width)."""
    lines: list[str] = []
    for para in str(text).replace("\r", "").split("\n"):
        words = para.split(" ")
        cur = ""
        for w in words:
            trial = w if not cur else cur + " " + w
            if pdfmetrics.stringWidth(trial, font, size) <= width_pt or not cur:
                cur = trial
            else:
                lines.append(cur)
                cur = w
        lines.append(cur)
    widest = max((pdfmetrics.stringWidth(l, font, size) for l in lines), default=0.0)
    return lines, widest


def fit_text(text: str, font: str, size: float, width_pt: float, height_pt: float,
             min_size: float = MIN_FONT) -> tuple[float, list[str]]:
    """Largest font size <= ``size`` at which ``text`` fits the box."""
    s = float(size)
    while True:
        lines, widest = wrap_text(text, font, s, width_pt)
        if widest <= width_pt + 0.01 and len(lines) * s * LEADING <= height_pt + 0.01:
            return s, lines
        if s <= min_size:
            break
        s = max(min_size, s - 0.25)
    # Even the minimum size does not fit: cut lines so nothing spills out.
    lines, _ = wrap_text(text, font, s, width_pt)
    max_lines = max(1, int(height_pt // (s * LEADING)))
    lines = lines[:max_lines]
    fixed = []
    for line in lines:
        while line and pdfmetrics.stringWidth(line + "…", font, s) > width_pt:
            line = line[:-1]
        fixed.append(line)
    if fixed and len(wrap_text(text, font, s, width_pt)[0]) > max_lines:
        fixed[-1] = fixed[-1].rstrip() + "…"
    return s, fixed


def _baseline_offset(font: str, size: float) -> float:
    """Distance from the top of a line box to the baseline."""
    asc, desc = pdfmetrics.getAscentDescent(font, size)
    line_h = size * LEADING
    return (line_h - (asc - desc)) / 2 + asc


def draw_lines(c, lines, font, size, col, align, x, top, w, h, valign="middle"):
    """Draw pre-wrapped lines in box (x, top is the box top in PDF points)."""
    line_h = size * LEADING
    block = line_h * len(lines)
    if valign == "middle":
        y0 = top - (h - block) / 2
    elif valign == "bottom":
        y0 = top - (h - block)
    else:
        y0 = top
    c.setFillColor(color(col))
    c.setFont(font, size)
    base = _baseline_offset(font, size)
    for i, line in enumerate(lines):
        y = y0 - i * line_h - base
        if align == "left":
            c.drawString(x, y, line)
        elif align == "right":
            c.drawRightString(x + w, y, line)
        else:
            c.drawCentredString(x + w / 2, y, line)


def draw_text_box(c, text, style: TextStyle, x, top, w, h, valign="middle"):
    font = rl_font(style.font, style.bold)
    size, lines = fit_text(text, font, style.size, w, h)
    draw_lines(c, lines, font, size, style.color, style.align, x, top, w, h, valign)
    return size


# --------------------------------------------------------------------------
# images
# --------------------------------------------------------------------------
_image_cache: dict[str, tuple[ImageReader, float]] = {}


def logo_reader(b64: str):
    """Return (ImageReader, aspect w/h) for a base64 logo, or None."""
    if not b64:
        return None
    key = hashlib.sha1(b64.encode()).hexdigest()
    if key not in _image_cache:
        try:
            reader = ImageReader(io.BytesIO(base64.b64decode(b64)))
            iw, ih = reader.getSize()
            _image_cache[key] = (reader, iw / ih if ih else 1.0)
        except Exception:
            return None
    return _image_cache[key]


# --------------------------------------------------------------------------
# placeholders
# --------------------------------------------------------------------------
def fill_placeholders(text: str, design: Design, card: Card | None, total: int) -> str:
    serial = format_serial(card.serial if card else 1, total)
    card_id = design.footer.card_id_template.replace("{serial}", serial) \
        .replace("{total}", str(total))
    return (text.replace("{serial}", serial).replace("{card_id}", card_id)
            .replace("{total}", str(total)))


def card_id_for(design: Design, card: Card | None, total: int) -> str:
    serial = format_serial(card.serial if card else 1, total)
    return design.footer.card_id_template.replace("{serial}", serial).replace("{total}", str(total))


# --------------------------------------------------------------------------
# card drawing
# --------------------------------------------------------------------------
@dataclass
class RenderInfo:
    grid_scale: float = 1.0
    warnings: list[str] = field(default_factory=list)


def sample_card(rules: GameRules) -> Card:
    return Card(serial=1, grid=generate_grid(rules, random.Random(20240101)))


def draw_card(c, design: Design, rules: GameRules, card: Card | None, total: int,
              x: float = 0.0, y: float = 0.0, scale: float = 1.0,
              size_mm: tuple[float, float] | None = None) -> RenderInfo:
    """Draw one card with its bottom-left corner at (x, y) points.

    ``size_mm`` = (width, height) of the printed card. The design is made for a
    105 x 148.5 mm card and is adapted to other sizes (see Design.adapted_to)."""
    info = RenderInfo()
    if card is None:
        card = sample_card(rules)
    w_mm, h_mm = size_mm if size_mm else (CARD_W_MM, CARD_H_MM)
    design = design.adapted_to(w_mm, h_mm)
    W, H = w_mm * mm, h_mm * mm
    pad = design.padding_mm * mm

    def T(top_mm: float) -> float:   # top-based mm -> PDF y
        return H - top_mm * mm

    c.saveState()
    c.translate(x, y)
    c.scale(scale, scale)

    # background
    c.setFillColor(color(design.background_color, "#FFFFFF"))
    c.rect(0, 0, W, H, stroke=0, fill=1)

    _draw_header(c, design, W, pad, T)
    _draw_grid(c, design, rules, card, W, H, pad, T, info)

    # free text elements
    for el in design.text_elements:
        bx, btop = el.x_mm * mm, T(el.y_mm)
        bw, bh = el.w_mm * mm, el.h_mm * mm
        if el.border:
            c.setStrokeColor(color(el.style.color))
            c.setLineWidth(0.5)
            c.rect(bx, btop - bh, bw, bh, stroke=1, fill=0)
            inset = 1.0 * mm
            bx, btop, bw, bh = bx + inset, btop - inset * 0.5, bw - 2 * inset, bh - inset
        text = fill_placeholders(el.text, design, card, total)
        if text.strip():
            draw_text_box(c, text, el.style, bx, btop, bw, bh)

    _draw_footer(c, design, card, total, W, H, pad, T)

    # card border (drawn inside the card so it is never cut off)
    if design.card_border_width_pt > 0:
        lw = design.card_border_width_pt
        c.setStrokeColor(color(design.card_border_color))
        c.setLineWidth(lw)
        c.rect(lw / 2, lw / 2, W - lw, H - lw, stroke=1, fill=0)
    c.restoreState()
    return info


def _draw_header(c, design: Design, W, pad, T):
    hd = design.header
    top_mm = design.padding_mm
    area_h = hd.height_mm * mm
    x0, x1 = pad, W - pad
    text_top = T(top_mm)
    text_h = area_h

    logo = logo_reader(hd.logo_png_b64)
    if logo:
        reader, aspect = logo
        lh = min(hd.logo_height_mm, hd.height_mm) * mm
        lw = lh * aspect
        max_w = (x1 - x0) * (0.9 if hd.logo_position == "top" else 0.3)
        if lw > max_w:
            lw, lh = max_w, max_w / aspect
        if hd.logo_position == "top":
            c.drawImage(reader, (W - lw) / 2, T(top_mm) - lh, lw, lh, mask="auto")
            text_top = T(top_mm) - lh - 1 * mm
            text_h = area_h - lh - 1 * mm
        else:
            ly = T(top_mm) - (area_h + lh) / 2
            lx = x0 if hd.logo_position == "left" else x1 - lw
            c.drawImage(reader, lx, ly, lw, lh, mask="auto")
            x0, x1 = x0 + lw + 2 * mm, x1 - lw - 2 * mm

    items = [(t, s) for t, s in ((hd.title, hd.title_style), (hd.subtitle, hd.subtitle_style),
                                  (hd.company, hd.company_style)) if t.strip()]
    if not items or text_h <= 2 * mm:
        return
    width = x1 - x0
    gap = 0.8 * mm
    # shrink all header lines together until the whole block fits
    f = 1.0
    while True:
        laid = []
        total = gap * (len(items) - 1)
        fits = True
        for text, st in items:
            font = rl_font(st.font, st.bold)
            size = max(MIN_FONT, st.size * f)
            lines, widest = wrap_text(text, font, size, width)
            if widest > width + 0.01:
                fits = False
            total += len(lines) * size * LEADING
            laid.append((lines, font, size, st))
        if (fits and total <= text_h + 0.01) or f <= 0.15:
            break
        f -= 0.02
    if not (fits and total <= text_h + 0.01):
        # last resort: give each line an equal share and fit individually
        share = (text_h - gap * (len(items) - 1)) / len(items)
        laid = []
        for text, st in items:
            font = rl_font(st.font, st.bold)
            size, lines = fit_text(text, font, st.size, width, share)
            laid.append((lines, font, size, st))
        total = sum(len(l) * s * LEADING for l, _, s, _ in laid) + gap * (len(items) - 1)
    y = text_top - (text_h - total) / 2
    for lines, font, size, st in laid:
        h = len(lines) * size * LEADING
        draw_lines(c, lines, font, size, st.color, st.align, x0, y, width, h, "top")
        y -= h + gap


def free_image_rect(x: float, y: float, cw: float, ch: float, aspect: float, size_pct: float,
                    line_width_pt: float = 0.0) -> tuple[float, float, float, float]:
    """Position of the FREE-cell image: (x, y, w, h) in points.

    The image keeps its aspect ratio (width / height), is centred in the cell
    and always stays inside the cell, clear of the grid lines. ``size_pct`` is
    the share (10-100 %) of the usable cell area the image may occupy."""
    inset = max(0.0, line_width_pt) / 2 + 0.5          # stay clear of the grid line
    box_w = max(0.1, cw - 2 * inset)
    box_h = max(0.1, ch - 2 * inset)
    k = max(10.0, min(100.0, float(size_pct))) / 100.0
    box_w, box_h = box_w * k, box_h * k
    aspect = aspect if aspect and aspect > 0 else 1.0
    if box_w / box_h > aspect:      # box is wider than the image: height limits
        ih, iw = box_h, box_h * aspect
    else:
        iw, ih = box_w, box_w / aspect
    return x + (cw - iw) / 2, y + (ch - ih) / 2, iw, ih


def _draw_grid(c, design: Design, rules: GameRules, card: Card, W, H, pad, T, info):
    g = design.grid
    letters = rules.letters() if g.show_letters else []
    n_rows = rules.rows + (1 if letters else 0)
    sp = g.spacing_mm * mm
    cw, ch = g.cell_w_mm * mm, g.cell_h_mm * mm
    nat_w = rules.cols * cw + (rules.cols - 1) * sp
    nat_h = n_rows * ch + (n_rows - 1) * sp
    top = T(g.top_mm)
    avail_w = W - 2 * pad
    bottom_limit = pad + design.footer.height_mm * mm
    avail_h = top - bottom_limit
    s = 1.0
    if nat_w > avail_w or nat_h > avail_h:
        s = max(0.05, min(avail_w / nat_w, avail_h / nat_h if avail_h > 0 else 0.05))
        info.grid_scale = s
        info.warnings.append(f"Grid was reduced to {s:.0%} to fit the card. "
                             "Use 'Fit grid to card' or reduce the cell size.")
    cw, ch, sp = cw * s, ch * s, sp * s
    gw = rules.cols * cw + (rules.cols - 1) * sp
    gh = n_rows * ch + (n_rows - 1) * sp
    gx = (W - gw) / 2
    gy_top = top

    num_font = rl_font(g.number_style.font, g.number_style.bold)
    num_size = g.number_style.size * s
    # one size for all numbers: the widest possible number must fit
    widest = pdfmetrics.stringWidth(str(rules.max_number), num_font, num_size)
    if widest > cw * 0.86:
        num_size *= cw * 0.86 / widest
    asc, desc = pdfmetrics.getAscentDescent(num_font, num_size)
    if asc - desc > ch * 0.9:
        num_size *= ch * 0.9 / (asc - desc)
        asc, desc = pdfmetrics.getAscentDescent(num_font, num_size)

    c.setLineWidth(g.line_width_pt)
    c.setStrokeColor(color(g.line_color))

    def cell_rect(r, col):
        x = gx + col * (cw + sp)
        ytop = gy_top - r * (ch + sp)
        return x, ytop - ch

    row_offset = 0
    if letters:
        lfont = rl_font(g.letter_style.font, g.letter_style.bold)
        for col, letter in enumerate(letters):
            x, y = cell_rect(0, col)
            c.setFillColor(color(g.letter_bg))
            c.rect(x, y, cw, ch, stroke=1 if g.line_width_pt > 0 else 0, fill=1)
            size, lines = fit_text(letter, lfont, g.letter_style.size * s, cw * 0.9, ch * 0.9)
            draw_lines(c, lines, lfont, size, g.letter_style.color, "center", x, y + ch, cw, ch)
        row_offset = 1

    for r in range(rules.rows):
        for col in range(rules.cols):
            v = card.grid[r][col]
            x, y = cell_rect(r + row_offset, col)
            bg = g.cell_bg if v is not BLANK else g.blank_bg
            if v == FREE and v is not BLANK:
                bg = g.free_bg
            c.setFillColor(color(bg, "#FFFFFF"))
            c.rect(x, y, cw, ch, stroke=1 if g.line_width_pt > 0 else 0, fill=1)
            if v is BLANK:
                continue
            if v == FREE:
                logo = logo_reader(g.free_image_b64) if g.free_image_b64 else None
                if logo:
                    reader, aspect = logo
                    ix, iy, iw, ih = free_image_rect(x, y, cw, ch, aspect, g.free_image_size_pct,
                                                     g.line_width_pt)
                    c.drawImage(reader, ix, iy, iw, ih, mask="auto")
                    continue
                ffont = rl_font(g.free_style.font, g.free_style.bold)
                size, lines = fit_text(g.free_text, ffont, g.free_style.size * s, cw * 0.9, ch * 0.9)
                draw_lines(c, lines, ffont, size, g.free_style.color, "center", x, y + ch, cw, ch)
            else:
                c.setFillColor(color(g.number_style.color))
                c.setFont(num_font, num_size)
                base = y + ch / 2 - (asc + desc) / 2
                c.drawCentredString(x + cw / 2, base, str(v))

    if g.border_width_pt > 0:
        c.setStrokeColor(color(g.border_color))
        c.setLineWidth(g.border_width_pt)
        c.rect(gx, gy_top - gh, gw, gh, stroke=1, fill=0)


def _draw_footer(c, design: Design, card: Card, total: int, W, H, pad, T):
    ft = design.footer
    parts_line2 = []
    if ft.show_serial:
        parts_line2.append(ft.serial_format.replace("{serial}", format_serial(card.serial, total))
                           .replace("{total}", str(total)))
    if ft.show_card_id:
        parts_line2.append(card_id_for(design, card, total))
    lines = []
    if ft.text.strip():
        lines.append(fill_placeholders(ft.text, design, card, total))
    if parts_line2:
        lines.append("     ".join(parts_line2))
    if not lines or ft.height_mm <= 0:
        return
    top = pad + ft.height_mm * mm
    draw_text_box(c, "\n".join(lines), ft.style, pad, top, W - 2 * pad, ft.height_mm * mm)


# --------------------------------------------------------------------------
# single card PDF (used by the live preview)
# --------------------------------------------------------------------------
def render_card_pdf(design: Design, rules: GameRules, card: Card | None, total: int) -> tuple[bytes, RenderInfo]:
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(CARD_W_MM * mm, CARD_H_MM * mm), pageCompression=0,
                         initialFontName=rl_font(DEFAULT_FONT), initialFontSize=10)
    info = draw_card(c, design, rules, card, total)
    c.showPage()
    c.save()
    return buf.getvalue(), info
