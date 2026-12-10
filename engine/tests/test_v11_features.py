"""Tests for version 1.1: Pattern field and FREE-space image.

Run with:  python -m unittest discover -s tests -v
"""
import base64
import copy
import io
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("XDG_CONFIG_HOME", tempfile.mkdtemp())
os.environ.setdefault("APPDATA", os.environ["XDG_CONFIG_HOME"])
os.environ.setdefault("PHASES_BINGO_DATA_DIR", tempfile.mkdtemp())   # never touch the real data folder

from reportlab.lib.units import mm  # noqa: E402

from phases_bingo.cards import generate_cards, validate_batch  # noqa: E402
from phases_bingo.design import (Design, TextElement, TextStyle, new_text_element, CARD_W_MM,  # noqa: E402
                                 DESIGN_VERSION)
from phases_bingo.export import PrintSettings, export_pdf, compute_layout  # noqa: E402
from phases_bingo.fonts import rl_font  # noqa: E402
from phases_bingo.renderer import fit_text, free_image_rect, render_card_pdf  # noqa: E402
from phases_bingo.rules import GameRules, GAME_90  # noqa: E402
from phases_bingo.storage import Project, cards_checksum, save_template, load_template  # noqa: E402

try:
    import pypdf
except ImportError:  # pragma: no cover
    pypdf = None
try:
    import pypdfium2
except ImportError:  # pragma: no cover
    pypdfium2 = None

TMP = tempfile.mkdtemp(prefix="phases_v11_")

# Checksum of the 400 cards made with seed 2026 by version 1.0.0 (the shipped
# sample project). Generation logic must never change, so this must match.
V100_SEED2026_CHECKSUM = "b24b4edcb8b77b21deb3f5a6d59daff2f08b2eee4969afd70babc5a1279fd837"


def make_image_file(name, size=(240, 120), color=(255, 0, 0), fmt="PNG"):
    from PIL import Image
    mode = "RGBA" if fmt == "PNG" else "RGB"
    img = Image.new(mode, size, color + ((255,) if mode == "RGBA" else ()))
    path = os.path.join(TMP, name)
    img.save(path, fmt)
    return path


def image_b64(size=(240, 120), color=(255, 0, 0)):
    from phases_bingo.images import load_logo_file
    return load_logo_file(make_image_file(f"img_{size[0]}x{size[1]}.png", size, color))


def player_elements(design):
    name = [e for e in design.text_elements if e.text.lower().startswith("name")]
    pattern = [e for e in design.text_elements if e.text.lower().startswith("pattern")]
    return name, pattern


# ----------------------------------------------------------------------------
# Generation is unchanged
# ----------------------------------------------------------------------------
class GenerationUnchanged(unittest.TestCase):
    def test_same_cards_as_version_1_0(self):
        cards, _, _ = generate_cards(GameRules(), 400, seed=2026)
        self.assertEqual(cards_checksum(cards), V100_SEED2026_CHECKSUM)

    def test_400_still_unique_with_new_design(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 400)
        before = cards_checksum(cards)
        d = Design()
        d.grid.free_image_b64 = image_b64()
        export_pdf(os.path.join(TMP, "unique_check.pdf"), cards, rules, d, PrintSettings())
        rep = validate_batch(cards, rules)
        self.assertEqual((rep.total, rep.unique, rep.duplicates, rep.invalid), (400, 400, 0, 0))
        self.assertEqual(cards_checksum(cards), before)


# ----------------------------------------------------------------------------
# 1. Pattern field
# ----------------------------------------------------------------------------
class PatternField(unittest.TestCase):
    def test_default_name_and_pattern_on_same_line(self):
        d = Design()
        (name,), (pattern,) = player_elements(d)
        self.assertEqual(name.y_mm, pattern.y_mm)
        self.assertEqual(name.h_mm, pattern.h_mm)
        self.assertLess(name.x_mm, pattern.x_mm)                       # Pattern on the right
        self.assertLessEqual(name.x_mm + name.w_mm, pattern.x_mm)      # no overlap
        self.assertAlmostEqual(name.w_mm, pattern.w_mm)                # balanced
        # same left/right distance to the card edge
        self.assertAlmostEqual(name.x_mm, CARD_W_MM - (pattern.x_mm + pattern.w_mm))
        self.assertGreaterEqual(name.x_mm, d.padding_mm)

    def test_fields_fit_without_shrinking_and_leave_writing_space(self):
        from reportlab.pdfbase.pdfmetrics import stringWidth
        d = Design()
        for el in d.text_elements[:2]:
            font = rl_font(el.style.font, el.style.bold)
            size, lines = fit_text(el.text, font, el.style.size, el.w_mm * mm, el.h_mm * mm)
            self.assertEqual(size, el.style.size, el.text)       # not shrunk
            self.assertEqual(len(lines), 1, el.text)              # one line
            label = el.text.split(":")[0] + ": "
            blank_mm = (stringWidth(el.text, font, size) - stringWidth(label, font, size)) / mm
            self.assertGreaterEqual(blank_mm, 25.0, f"{el.text}: only {blank_mm:.1f} mm to write")

    def test_pattern_is_editable_text_element(self):
        d = Design()
        _, (pattern,) = player_elements(d)
        pattern.text = "Game pattern: ________"
        pattern.style.bold = True
        pattern.x_mm = 50
        d2 = Design.from_dict(d.to_dict())
        e = [x for x in d2.text_elements if x.id == pattern.id][0]
        self.assertEqual((e.text, e.style.bold, e.x_mm), ("Game pattern: ________", True, 50))
        self.assertEqual(len(d2.text_elements), len(d.text_elements))  # not duplicated

    def test_preset_available_in_add_menu(self):
        e = new_text_element("Pattern field")
        self.assertTrue(e.text.startswith("Pattern:"))

    def test_old_v1_design_is_upgraded_once(self):
        old = Design().to_dict()
        old.pop("design_version")
        old["text_elements"] = [TextElement(name="Player information", text="Name: ______________________",
                                            x_mm=8, y_mm=115, w_mm=89, h_mm=7,
                                            style=TextStyle(size=9, align="left")).to_dict()]
        d = Design.from_dict(old)
        (name,), (pattern,) = player_elements(d)
        self.assertEqual(d.design_version, DESIGN_VERSION)
        self.assertEqual(name.y_mm, pattern.y_mm)
        self.assertAlmostEqual(name.x_mm, 8)
        self.assertAlmostEqual(pattern.x_mm + pattern.w_mm, 97)
        # Loading again does not add a second Pattern field
        d2 = Design.from_dict(d.to_dict())
        self.assertEqual(len(player_elements(d2)[1]), 1)

    def test_user_deleted_pattern_stays_deleted(self):
        d = Design()
        d.text_elements = [e for e in d.text_elements if not e.text.startswith("Pattern")]
        d2 = Design.from_dict(d.to_dict())
        self.assertEqual(player_elements(d2)[1], [])

    def test_hand_edited_old_name_line_left_alone(self):
        old = Design().to_dict()
        old.pop("design_version")
        old["text_elements"] = [TextElement(text="Name: ________  Dept: ______").to_dict()]
        d = Design.from_dict(old)
        self.assertEqual([e.text for e in d.text_elements], ["Name: ________  Dept: ______"])

    def test_old_project_file_is_upgraded(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 8, seed=1)
        p = Project(rules=rules, cards=cards)
        p.design.text_elements = [TextElement(name="Player information", text="Name: ____________________",
                                              x_mm=8, y_mm=115, w_mm=89, h_mm=7)]
        path = os.path.join(TMP, "old_project.phbingo")
        p.save(path)
        import json
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        data["design"].pop("design_version")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(data, fh)
        q = Project.load(path)
        self.assertEqual(len(player_elements(q.design)[1]), 1)
        self.assertEqual(cards_checksum(q.cards), cards_checksum(cards))   # numbers untouched
        self.assertEqual(q.integrity_warning, "")


# ----------------------------------------------------------------------------
# 2. FREE-space image
# ----------------------------------------------------------------------------
class FreeImageGeometry(unittest.TestCase):
    def test_inside_cell_centred_aspect_kept(self):
        cw, ch, x, y = 16 * mm, 13 * mm, 100.0, 200.0
        for aspect in (0.2, 0.5, 1.0, 16 / 13, 2.0, 5.0):
            for pct in (5, 10, 50, 80, 100, 150):
                for lw in (0, 0.8, 3):
                    ix, iy, iw, ih = free_image_rect(x, y, cw, ch, aspect, pct, lw)
                    inset = lw / 2 + 0.5
                    self.assertGreaterEqual(ix, x + inset - 1e-6)
                    self.assertGreaterEqual(iy, y + inset - 1e-6)
                    self.assertLessEqual(ix + iw, x + cw - inset + 1e-6)
                    self.assertLessEqual(iy + ih, y + ch - inset + 1e-6)
                    self.assertAlmostEqual(iw / ih, aspect, places=6)
                    self.assertAlmostEqual(ix + iw / 2, x + cw / 2, places=6)
                    self.assertAlmostEqual(iy + ih / 2, y + ch / 2, places=6)

    def test_size_percentage(self):
        cw = ch = 50.0
        _, _, w100, _ = free_image_rect(0, 0, cw, ch, 1.0, 100, 0)
        _, _, w50, _ = free_image_rect(0, 0, cw, ch, 1.0, 50, 0)
        self.assertAlmostEqual(w50, w100 / 2)


@unittest.skipIf(pypdfium2 is None, "pypdfium2 not installed")
class FreeImageRendering(unittest.TestCase):
    """Render a card at 600 dpi and locate the red image pixels."""

    def red_bbox_mm(self, design, rules=None):
        rules = rules or GameRules()
        cards, _, _ = generate_cards(rules, 1, seed=3)
        data, _ = render_card_pdf(design, rules, cards[0], 1)
        pdf = pypdfium2.PdfDocument(data)
        dpi = 600
        img = pdf[0].render(scale=dpi / 72).to_pil().convert("RGB")
        px = dpi / 25.4
        w, h = img.size
        pix = img.load()
        xs, ys = [], []
        for yy in range(0, h, 2):
            for xx in range(0, w, 2):
                r, g, b = pix[xx, yy]
                if r > 200 and g < 60 and b < 60:
                    xs.append(xx)
                    ys.append(yy)
        if not xs:
            return None
        return min(xs) / px, min(ys) / px, max(xs) / px, max(ys) / px

    def test_image_drawn_centred_inside_free_cell(self):
        d = Design()                         # default 75-ball: cells 16 x 13 mm
        d.grid.free_image_b64 = image_b64((300, 300))
        d.grid.free_image_size_pct = 100
        x0, y0, x1, y1 = self.red_bbox_mm(d)
        # FREE cell: column 3, row 3 (+1 letter row), grid starts x=12.5, top=34 mm
        cx0, cy0 = 12.5 + 2 * 16, 34 + 3 * 13
        cx1, cy1 = cx0 + 16, cy0 + 13
        tol = 0.15
        self.assertGreaterEqual(x0, cx0 - tol)
        self.assertGreaterEqual(y0, cy0 - tol)
        self.assertLessEqual(x1, cx1 + tol)
        self.assertLessEqual(y1, cy1 + tol)
        self.assertAlmostEqual((x0 + x1) / 2, (cx0 + cx1) / 2, delta=0.2)
        self.assertAlmostEqual((y0 + y1) / 2, (cy0 + cy1) / 2, delta=0.2)
        self.assertAlmostEqual(x1 - x0, y1 - y0, delta=0.2)       # square image stays square

    def test_no_image_shows_free_text_and_grid_unchanged(self):
        d = Design()
        self.assertIsNone(self.red_bbox_mm(d))
        data, _ = render_card_pdf(d, GameRules(), None, 1)
        if pypdf:
            self.assertIn("FREE", pypdf.PdfReader(io.BytesIO(data)).pages[0].extract_text())
        d.grid.free_image_b64 = image_b64()
        data2, _ = render_card_pdf(d, GameRules(), None, 1)
        if pypdf:
            self.assertNotIn("FREE", pypdf.PdfReader(io.BytesIO(data2)).pages[0].extract_text())
        # removing the image restores the text
        d.grid.free_image_b64 = ""
        data3, _ = render_card_pdf(d, GameRules(), None, 1)
        if pypdf:
            self.assertIn("FREE", pypdf.PdfReader(io.BytesIO(data3)).pages[0].extract_text())

    def test_90_ball_ignores_image(self):
        d = Design()
        d.grid.free_image_b64 = image_b64()
        self.assertIsNone(self.red_bbox_mm(d, GameRules.preset(GAME_90)))


class FreeImageStorage(unittest.TestCase):
    def test_template_round_trip(self):
        d = Design()
        d.grid.free_image_b64 = image_b64()
        d.grid.free_image_size_pct = 65
        e = load_template(save_template(d, os.path.join(TMP, "free_tpl")))
        self.assertEqual(e.grid.free_image_b64, d.grid.free_image_b64)
        self.assertEqual(e.grid.free_image_size_pct, 65)

    def test_old_template_without_new_fields_loads(self):
        d = Design().to_dict()
        for k in ("free_image_b64", "free_image_size_pct"):
            d["grid"].pop(k)
        e = Design.from_dict(d)
        self.assertEqual(e.grid.free_image_b64, "")
        self.assertEqual(e.grid.free_image_size_pct, 80.0)

    def test_bad_size_values_clamped(self):
        d = Design().to_dict()
        d["grid"]["free_image_size_pct"] = 500
        self.assertEqual(Design.from_dict(d).grid.free_image_size_pct, 100.0)
        d["grid"]["free_image_size_pct"] = "abc"
        self.assertEqual(Design.from_dict(d).grid.free_image_size_pct, 80.0)

    def test_jpeg_kept_without_recompression(self):
        from phases_bingo.images import load_logo_file
        path = make_image_file("photo.jpg", (400, 300), (10, 120, 200), "JPEG")
        with open(path, "rb") as fh:
            raw = fh.read()
        self.assertEqual(base64.b64decode(load_logo_file(path)), raw)

    def test_rejects_non_image(self):
        from phases_bingo.images import load_logo_file
        bad = os.path.join(TMP, "fake.jpg")
        with open(bad, "w") as fh:
            fh.write("not an image")
        with self.assertRaises(ValueError):
            load_logo_file(bad)


# ----------------------------------------------------------------------------
# 3. PDF export: 400 cards, 4 per A4 page
# ----------------------------------------------------------------------------
@unittest.skipIf(pypdf is None, "pypdf not installed")
class PdfExport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rules = GameRules()
        cls.cards, _, _ = generate_cards(cls.rules, 400, seed=11)
        cls.design = Design()
        cls.img = image_b64((600, 400))
        cls.design.grid.free_image_b64 = cls.img
        cls.path = os.path.join(TMP, "v11_400.pdf")
        cls.pages = export_pdf(cls.path, cls.cards, cls.rules, cls.design, PrintSettings())
        cls.reader = pypdf.PdfReader(cls.path)

    def test_100_pages_with_name_and_pattern_on_every_card(self):
        self.assertEqual(self.pages, 100)
        for i, page in enumerate(self.reader.pages):
            text = page.extract_text()
            self.assertEqual(text.count("Name:"), 4, f"page {i + 1}")
            self.assertEqual(text.count("Pattern:"), 4, f"page {i + 1}")
            self.assertNotIn("FREE", text)
            serials = [s for s in range(1, 401) if f"Card No. {s:03d}" in text]
            self.assertEqual(serials, list(range(i * 4 + 1, i * 4 + 5)))

    def test_free_image_on_every_card_stored_once(self):
        for page in self.reader.pages:
            self.assertEqual(len(page.images), 1)            # one image resource per page
            content = page.get_contents().get_data()
            self.assertEqual(content.count(b" Do"), 4)       # ...drawn on all 4 cards
        # full resolution kept, and stored once for the whole document
        self.assertEqual(self.reader.pages[0].images[0].image.size, (600, 400))
        size_without = os.path.getsize(os.path.join(TMP, "v11_noimg.pdf")) if os.path.exists(
            os.path.join(TMP, "v11_noimg.pdf")) else None
        if size_without is None:
            export_pdf(os.path.join(TMP, "v11_noimg.pdf"), self.cards, self.rules, Design(), PrintSettings())
            size_without = os.path.getsize(os.path.join(TMP, "v11_noimg.pdf"))
        self.assertLess(os.path.getsize(self.path) - size_without, 200_000)

    def test_layout_and_card_size_unchanged(self):
        lay = compute_layout(PrintSettings())
        self.assertEqual([(s.x_mm, s.y_mm, s.w_mm, s.h_mm) for s in lay.slots],
                         [(0, 0, 105, 148.5), (105, 0, 105, 148.5), (0, 148.5, 105, 148.5),
                          (105, 148.5, 105, 148.5)])

    @unittest.skipIf(pypdfium2 is None, "pypdfium2 not installed")
    def test_free_image_position_on_a4_page(self):
        """On the A4 page each of the 4 images sits in its card's FREE cell."""
        d = copy.deepcopy(self.design)
        d.grid.free_image_b64 = image_b64((300, 300))
        d.grid.free_image_size_pct = 100
        path = os.path.join(TMP, "v11_pos.pdf")
        export_pdf(path, self.cards[:4], self.rules, d, PrintSettings(cutting_guides=False))
        dpi = 300
        img = pypdfium2.PdfDocument(path)[0].render(scale=dpi / 72).to_pil().convert("RGB")
        px = dpi / 25.4
        pix = img.load()
        for ox, oy in ((0, 0), (105, 0), (0, 148.5), (105, 148.5)):
            cx0, cy0 = ox + 12.5 + 32, oy + 34 + 39
            # sample centre must be red, points just outside the cell must not be
            self.assertEqual(pix[int((cx0 + 8) * px), int((cy0 + 6.5) * px)][:1], (255,))
            for mx, my in ((cx0 - 1, cy0 + 6.5), (cx0 + 17, cy0 + 6.5), (cx0 + 8, cy0 - 1), (cx0 + 8, cy0 + 14)):
                r, g, b = pix[int(mx * px), int(my * px)]
                self.assertFalse(r > 200 and g < 60 and b < 60, (ox, oy, mx, my))


if __name__ == "__main__":
    unittest.main(verbosity=2)
