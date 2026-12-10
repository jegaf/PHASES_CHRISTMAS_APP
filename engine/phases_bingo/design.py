"""Card design model. A design only controls appearance - never card numbers.

All positions and sizes are in millimetres measured from the top-left corner
of the card. Font sizes are in points, line widths in points.
"""
from __future__ import annotations

import copy
import re
import uuid
from dataclasses import dataclass, field, asdict, fields

CARD_W_MM = 105.0
CARD_H_MM = 148.5

ALIGNMENTS = ("left", "center", "right")
DEFAULT_FONT = "DejaVu Sans"

# Design format version. 1 = original release, 2 = adds the Pattern field
# next to Name and the FREE-space image options.
DESIGN_VERSION = 2

# Player line: "Name: ____" (left half) and "Pattern: ____" (right half)
PLAYER_LINE_Y_MM = 115.0
PLAYER_LINE_H_MM = 7.0
PLAYER_LINE_X_MM = 8.0
PLAYER_LINE_W_MM = 89.0
PLAYER_LINE_GAP_MM = 2.0
NAME_TEXT = "Name: " + "_" * 19
PATTERN_TEXT = "Pattern: " + "_" * 17


def _from(cls, data):
    """Build a dataclass from a dict, ignoring unknown keys (forward compatible)."""
    if isinstance(data, cls):
        return copy.deepcopy(data)
    data = data or {}
    kwargs = {}
    for f in fields(cls):
        if f.name not in data:
            continue
        val = data[f.name]
        sub = _NESTED.get((cls.__name__, f.name))
        if sub is TextStyle:
            val = TextStyle.from_dict(val)
        elif sub is list:
            val = [TextElement.from_dict(v) for v in (val or [])]
        kwargs[f.name] = val
    return cls(**kwargs)


@dataclass
class TextStyle:
    font: str = DEFAULT_FONT
    size: float = 10.0
    bold: bool = False
    color: str = "#000000"
    align: str = "center"

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, d):
        s = _from(cls, d)
        s.size = max(3.0, min(200.0, float(s.size)))
        s.bold = bool(s.bold)
        if s.align not in ALIGNMENTS:
            s.align = "center"
        return s


@dataclass
class HeaderDesign:
    title: str = "PHASES BINGO BLACKOUT"
    title_style: TextStyle = field(default_factory=lambda: TextStyle(size=18, bold=True, color="#1F3A68"))
    subtitle: str = "Cover every number to win!"
    subtitle_style: TextStyle = field(default_factory=lambda: TextStyle(size=9, color="#333333"))
    company: str = ""
    company_style: TextStyle = field(default_factory=lambda: TextStyle(size=8, bold=True, color="#555555"))
    logo_png_b64: str = ""        # logo image (PNG/JPEG bytes, base64)
    logo_position: str = "left"   # left | right | top
    logo_height_mm: float = 14.0
    height_mm: float = 26.0       # height of the header area


@dataclass
class GridDesign:
    top_mm: float = 34.0          # distance from card top to grid top
    cell_w_mm: float = 16.0
    cell_h_mm: float = 13.0
    spacing_mm: float = 0.0       # gap between cells
    line_color: str = "#1F3A68"
    line_width_pt: float = 0.8
    cell_bg: str = "#FFFFFF"
    number_style: TextStyle = field(default_factory=lambda: TextStyle(size=16, bold=True, color="#111111"))
    border_color: str = "#1F3A68"   # outer border of the grid
    border_width_pt: float = 2.0
    show_letters: bool = True       # B-I-N-G-O letter row (if the rules define letters)
    letter_style: TextStyle = field(default_factory=lambda: TextStyle(size=16, bold=True, color="#FFFFFF"))
    letter_bg: str = "#1F3A68"
    free_text: str = "FREE"
    free_style: TextStyle = field(default_factory=lambda: TextStyle(size=10, bold=True, color="#1F3A68"))
    free_bg: str = "#FFE08A"
    # Optional image (PNG/JPEG bytes, base64) shown in the FREE centre cell
    # instead of the FREE text. Empty = show the FREE text.
    free_image_b64: str = ""
    free_image_size_pct: float = 80.0   # image size as % of the cell (aspect kept)
    blank_bg: str = "#E8ECF2"       # empty cells on 90-ball cards


@dataclass
class FooterDesign:
    text: str = "Good luck! Keep this card until the end of the game."
    show_serial: bool = True
    serial_format: str = "Card No. {serial}"
    show_card_id: bool = False
    card_id_template: str = "PHASES-{serial}"
    style: TextStyle = field(default_factory=lambda: TextStyle(size=8, color="#333333"))
    height_mm: float = 12.0


@dataclass
class TextElement:
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:8])
    name: str = "Text"
    text: str = "Your text here"
    x_mm: float = 8.0
    y_mm: float = 112.0
    w_mm: float = 89.0
    h_mm: float = 8.0
    style: TextStyle = field(default_factory=lambda: TextStyle(size=9))
    border: bool = False

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, d):
        e = _from(cls, d)
        for k in ("x_mm", "y_mm", "w_mm", "h_mm"):
            setattr(e, k, float(getattr(e, k)))
        e.w_mm = max(2.0, e.w_mm)
        e.h_mm = max(2.0, e.h_mm)
        return e


def _player_line_halves(x: float, w: float, gap: float = PLAYER_LINE_GAP_MM):
    """Split a box into equal left/right halves: ((x, w), (x, w))."""
    half = (w - gap) / 2
    return (x, half), (x + half + gap, half)


def name_and_pattern_elements(x: float = PLAYER_LINE_X_MM, y: float = PLAYER_LINE_Y_MM,
                              w: float = PLAYER_LINE_W_MM, h: float = PLAYER_LINE_H_MM,
                              style: "TextStyle | None" = None) -> list:
    """The Name field (left) and Pattern field (right) on one line."""
    style = style or TextStyle(size=9, align="left", color="#222222")
    (nx, nw), (px, pw) = _player_line_halves(x, w)
    ratio = w / PLAYER_LINE_W_MM   # fewer underscores in a narrower line
    name_text = "Name: " + "_" * max(4, round(19 * ratio))
    pattern_text = "Pattern: " + "_" * max(4, round(17 * ratio))
    return [
        TextElement(name="Player information", text=name_text, x_mm=round(nx, 2), y_mm=y,
                    w_mm=round(nw, 2), h_mm=h, style=copy.deepcopy(style)),
        TextElement(name="Pattern", text=pattern_text, x_mm=round(px, 2), y_mm=y,
                    w_mm=round(pw, 2), h_mm=h, style=copy.deepcopy(style)),
    ]


_OLD_NAME_RE = re.compile(r"^\s*name\s*:\s*_+\s*$", re.IGNORECASE)


def _has_pattern_element(elements) -> bool:
    return any("pattern" in (e.text or "").lower() or e.name.strip().lower() == "pattern"
               for e in elements)


def add_pattern_to_old_design(design: "Design") -> bool:
    """Upgrade a version-1 design: split its full-width "Name: ____" line into
    Name (left) + Pattern (right). Hand-edited Name lines are left untouched.
    Returns True when the design was changed."""
    els = design.text_elements
    if _has_pattern_element(els):
        return False
    for i, el in enumerate(els):
        if _OLD_NAME_RE.match(el.text or "") and el.w_mm >= 50:
            new = name_and_pattern_elements(el.x_mm, el.y_mm, el.w_mm, el.h_mm, el.style)
            new[0].id = el.id
            new[0].name = el.name
            new[0].border = new[1].border = el.border
            els[i:i + 1] = new
            return True
    return False


@dataclass
class Design:
    background_color: str = "#FFFFFF"
    card_border_color: str = "#1F3A68"
    card_border_width_pt: float = 1.0
    padding_mm: float = 5.0          # inner safe margin of the card
    header: HeaderDesign = field(default_factory=HeaderDesign)
    grid: GridDesign = field(default_factory=GridDesign)
    footer: FooterDesign = field(default_factory=FooterDesign)
    text_elements: list = field(default_factory=name_and_pattern_elements)
    design_version: int = DESIGN_VERSION

    def copy(self) -> "Design":
        return copy.deepcopy(self)

    def adapted_to(self, w_mm: float, h_mm: float) -> "Design":
        """A copy of this design (made for a 105 x 148.5 mm card) laid out for a
        card of w_mm x h_mm. Positions and box sizes follow the card's width
        (horizontal) and height (vertical), so the layout fills the new card in
        the same proportions. Font sizes, logo heights and line widths scale by the
        smaller of the two factors, so text and pictures are never stretched or
        distorted and always fit inside their boxes. Card numbers are not part of
        the design and are never touched."""
        sx, sy = w_mm / CARD_W_MM, h_mm / CARD_H_MM
        if abs(sx - 1.0) < 1e-9 and abs(sy - 1.0) < 1e-9:
            return self
        s = min(sx, sy)
        d = self.copy()

        def font(st: TextStyle):
            st.size = st.size * s

        d.padding_mm *= s
        d.card_border_width_pt *= s
        hd = d.header
        hd.height_mm *= sy
        hd.logo_height_mm *= s
        for st in (hd.title_style, hd.subtitle_style, hd.company_style):
            font(st)
        g = d.grid
        g.top_mm *= sy
        g.cell_w_mm *= sx
        g.cell_h_mm *= sy
        g.spacing_mm *= s
        g.line_width_pt *= s
        g.border_width_pt *= s
        for st in (g.number_style, g.letter_style, g.free_style):
            font(st)
        d.footer.height_mm *= sy
        font(d.footer.style)
        for el in d.text_elements:
            el.x_mm *= sx
            el.w_mm *= sx
            el.y_mm *= sy
            el.h_mm *= sy
            font(el.style)
        return d

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict | None) -> "Design":
        d = d or {}
        des = _from(cls, d)
        des.header = _from(HeaderDesign, d.get("header"))
        des.grid = _from(GridDesign, d.get("grid"))
        des.footer = _from(FooterDesign, d.get("footer"))
        try:
            des.grid.free_image_size_pct = max(10.0, min(100.0, float(des.grid.free_image_size_pct)))
        except (TypeError, ValueError):
            des.grid.free_image_size_pct = 80.0
        des.grid.free_image_b64 = str(des.grid.free_image_b64 or "")
        if int(d.get("design_version", 1) or 1) < 2 and "text_elements" in d:
            add_pattern_to_old_design(des)   # one-time upgrade of older designs
        des.design_version = DESIGN_VERSION
        return des

    def fit_grid_to_rules(self, rows: int, cols: int, letter_row: bool) -> None:
        """Choose a cell size that fits the available grid area."""
        avail_w = CARD_W_MM - 2 * self.padding_mm - 2
        avail_h = (CARD_H_MM - self.padding_mm - self.footer.height_mm - self.grid.top_mm - 2)
        # leave room for elements placed under the grid
        under = [e for e in self.text_elements if e.y_mm >= self.grid.top_mm]
        if under:
            avail_h = min(avail_h, min(e.y_mm for e in under) - self.grid.top_mm - 2)
        n_rows = rows + (1 if letter_row else 0)
        sp = self.grid.spacing_mm
        cw = (avail_w - (cols - 1) * sp) / cols
        ch = (avail_h - (n_rows - 1) * sp) / n_rows
        cw = max(5.0, min(cw, 19.0))
        ch = max(5.0, min(ch, cw * 1.25, 17.0))
        self.grid.cell_w_mm = round(cw, 1)
        self.grid.cell_h_mm = round(ch, 1)
        size = min(cw, ch) * 2.83 * 0.42
        self.grid.number_style.size = round(max(6.0, min(size, 20.0)), 1)
        self.grid.letter_style.size = round(max(6.0, min(size, 20.0)), 1)
        self.grid.free_style.size = round(max(5.0, min(size * 0.6, 12.0)), 1)


_NESTED = {
    ("HeaderDesign", "title_style"): TextStyle,
    ("HeaderDesign", "subtitle_style"): TextStyle,
    ("HeaderDesign", "company_style"): TextStyle,
    ("GridDesign", "number_style"): TextStyle,
    ("GridDesign", "letter_style"): TextStyle,
    ("GridDesign", "free_style"): TextStyle,
    ("FooterDesign", "style"): TextStyle,
    ("TextElement", "style"): TextStyle,
    ("Design", "text_elements"): list,
}


def default_design_for(rows: int, cols: int, letter_row: bool) -> Design:
    d = Design()
    if (rows, cols) != (5, 5):
        d.fit_grid_to_rules(rows, cols, letter_row)
    return d


TEXT_PRESETS = {
    "Custom text": dict(text="Your text here", style=TextStyle(size=9)),
    "Event instructions": dict(
        text="Mark each number as it is called. First to cover the whole card shouts BINGO!",
        h_mm=10, style=TextStyle(size=8, color="#222222")),
    "Player information": dict(text="Name: ______________________  Dept: __________",
                               style=TextStyle(size=8, align="left")),
    "Pattern field": dict(text=PATTERN_TEXT, w_mm=(PLAYER_LINE_W_MM - PLAYER_LINE_GAP_MM) / 2,
                          h_mm=PLAYER_LINE_H_MM, style=TextStyle(size=9, align="left", color="#222222")),
    "Label": dict(text="LABEL", w_mm=30, h_mm=6, style=TextStyle(size=9, bold=True)),
    "Small disclaimer": dict(text="Not valid for cash. One card per player. Organiser's decision is final.",
                             h_mm=6, style=TextStyle(size=6, color="#666666")),
}


def new_text_element(kind: str) -> TextElement:
    preset = TEXT_PRESETS.get(kind, TEXT_PRESETS["Custom text"])
    e = TextElement(name=kind)
    for k, v in preset.items():
        setattr(e, k, copy.deepcopy(v))
    e.x_mm = (CARD_W_MM - e.w_mm) / 2
    return e
