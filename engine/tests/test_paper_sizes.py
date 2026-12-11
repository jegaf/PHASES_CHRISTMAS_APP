"""Paper sizes (A4, long bond 8.5 x 13 in, short bond 8.5 x 11 in) and automatic card sizing.

For every paper size a full 400-card PDF is exported and checked:
 1. four cards fit on every page             5. all four cards have the same size
 2. the card size follows the paper          6. PDF page size = selected paper
 3. every design element is scaled           7. the 400 cards are unchanged and unique
 4. nothing overflows (geometry + pixels)
Run:  python -m unittest tests.test_paper_sizes -v
"""
import copy
import os
import re
import sys
import tempfile
import unittest

os.environ.setdefault("PHASES_BINGO_DATA_DIR", tempfile.mkdtemp())
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pypdf  # noqa: E402
import pypdfium2  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.pdfgen import canvas as rl_canvas  # noqa: E402

from phases_bingo.cards import generate_cards, validate_batch  # noqa: E402
from phases_bingo.design import Design, CARD_W_MM, CARD_H_MM, default_design_for  # noqa: E402
from phases_bingo.export import (PrintSettings, compute_layout, export_pdf, PAPERS, PAPER_A4,  # noqa: E402
                                 PAPER_LONG, PAPER_SHORT, ExportError)
from phases_bingo.images import load_logo_file  # noqa: E402
from phases_bingo.renderer import draw_card  # noqa: E402
from phases_bingo.rules import GameRules  # noqa: E402

TMP = tempfile.mkdtemp(prefix="phases_paper_")
PT_PER_MM = 72 / 25.4
EXPECTED = {PAPER_A4: (210.0, 297.0, 105.0, 148.5),
            PAPER_LONG: (215.9, 330.2, 107.95, 165.1),
            PAPER_SHORT: (215.9, 279.4, 107.95, 139.7)}
ASSET = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "phases_bingo", "assets")


def _logo_b64():
    for root, _, files in os.walk(ASSET):
        for f in files:
            if f.lower().endswith(".png"):
                try:
                    return load_logo_file(os.path.join(root, f))
                except Exception:
                    pass
    return ""


def full_design():
    """Default 75-ball design plus a header logo and a FREE-space image."""
    d = default_design_for(5, 5, True)
    d.header.title = "PHASES CHRISTMAS BINGO"
    d.header.company = "PHASES"
    logo = _logo_b64()
    d.header.logo_png_b64 = logo
    d.grid.free_image_b64 = logo
    return d


class PaperSizes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rules = GameRules()
        cls.cards, _, _ = generate_cards(cls.rules, 400)
        cls.before = [(c.serial, copy.deepcopy(c.grid)) for c in cls.cards]
        cls.design = full_design()
        cls.pdfs = {}
        for key in PAPERS:
            path = os.path.join(TMP, f"cards_{key}.pdf")
            pages = export_pdf(path, cls.cards, cls.rules, cls.design, PrintSettings(paper=key))
            cls.pdfs[key] = (path, pages)

    # 1, 5, 6 -------------------------------------------------------------
    def test_1_5_6_pages_layout_and_page_size(self):
        for key, (path, pages) in self.pdfs.items():
            with self.subTest(paper=key):
                pw, ph, cw, chh = EXPECTED[key]
                self.assertEqual(pages, 100)
                reader = pypdf.PdfReader(path)
                self.assertEqual(len(reader.pages), 100)
                for page in (reader.pages[0], reader.pages[57], reader.pages[99]):
                    self.assertAlmostEqual(float(page.mediabox.width) / PT_PER_MM, pw, delta=0.05)
                    self.assertAlmostEqual(float(page.mediabox.height) / PT_PER_MM, ph, delta=0.05)
                lay = compute_layout(PrintSettings(paper=key))
                self.assertEqual(len(lay.slots), 4)
                for s in lay.slots:                      # 5: identical card sizes
                    self.assertAlmostEqual(s.w_mm, cw, places=6)
                    self.assertAlmostEqual(s.h_mm, chh, places=6)
                    self.assertGreaterEqual(s.x_mm, -1e-9)          # 1: inside the page
                    self.assertGreaterEqual(s.y_mm, -1e-9)
                    self.assertLessEqual(s.x_mm + s.w_mm, pw + 1e-9)
                    self.assertLessEqual(s.y_mm + s.h_mm, ph + 1e-9)
                xs = sorted({round(s.x_mm, 6) for s in lay.slots})
                ys = sorted({round(s.y_mm, 6) for s in lay.slots})
                self.assertEqual(len(xs), 2)                         # 2 columns x 2 rows
                self.assertEqual(len(ys), 2)
                # centred
                block_l, block_r = xs[0], xs[1] + cw
                self.assertAlmostEqual(block_l, pw - block_r, places=6)

    def test_margins_spacing_and_centring(self):
        lay = compute_layout(PrintSettings(paper=PAPER_LONG, margin_mm=6, spacing_mm=4))
        s = lay.slots
        self.assertAlmostEqual(s[0].x_mm, 6.0)
        self.assertAlmostEqual(s[0].y_mm, 6.0)
        self.assertAlmostEqual(s[1].x_mm - (s[0].x_mm + s[0].w_mm), 4.0)
        self.assertAlmostEqual(s[2].y_mm - (s[0].y_mm + s[0].h_mm), 4.0)
        self.assertAlmostEqual(s[3].x_mm + s[3].w_mm, 215.9 - 6.0)
        self.assertAlmostEqual(s[3].y_mm + s[3].h_mm, 330.2 - 6.0)
        with self.assertRaises(ExportError):
            compute_layout(PrintSettings(paper=PAPER_SHORT, margin_mm=70))

    # 2 ----------------------------------------------------------------------
    def test_2_card_size_follows_paper(self):
        sizes = {k: (compute_layout(PrintSettings(paper=k)).card_w_mm,
                     compute_layout(PrintSettings(paper=k)).card_h_mm) for k in PAPERS}
        self.assertEqual(len(set(sizes.values())), 3)
        for k, (w, h) in sizes.items():
            self.assertAlmostEqual(w, EXPECTED[k][2], places=6)
            self.assertAlmostEqual(h, EXPECTED[k][3], places=6)

    # 3, 4 (geometry) --------------------------------------------------------
    def test_3_4_every_element_scaled_and_inside(self):
        base = self.design
        snapshot = copy.deepcopy(base.to_dict())
        for key in PAPERS:
            w, h = EXPECTED[key][2], EXPECTED[key][3]
            sx, sy = w / CARD_W_MM, h / CARD_H_MM
            s = min(sx, sy)
            d = base.adapted_to(w, h)
            with self.subTest(paper=key):
                self.assertAlmostEqual(d.header.height_mm, base.header.height_mm * sy)
                self.assertAlmostEqual(d.header.logo_height_mm, base.header.logo_height_mm * s)
                self.assertAlmostEqual(d.header.title_style.size, base.header.title_style.size * s)
                self.assertAlmostEqual(d.grid.top_mm, base.grid.top_mm * sy)
                self.assertAlmostEqual(d.grid.cell_w_mm, base.grid.cell_w_mm * sx)
                self.assertAlmostEqual(d.grid.cell_h_mm, base.grid.cell_h_mm * sy)
                self.assertAlmostEqual(d.grid.number_style.size, base.grid.number_style.size * s)
                self.assertAlmostEqual(d.footer.height_mm, base.footer.height_mm * sy)
                self.assertAlmostEqual(d.footer.style.size, base.footer.style.size * s)
                self.assertAlmostEqual(d.card_border_width_pt, base.card_border_width_pt * s)
                names = {e.name: e for e in d.text_elements}
                self.assertIn("Player information", names)
                self.assertIn("Pattern", names)
                # every box inside the card, below the grid and above the footer, no overlaps
                grid_bottom = d.grid.top_mm + 6 * d.grid.cell_h_mm + 5 * d.grid.spacing_mm
                grid_w = 5 * d.grid.cell_w_mm + 4 * d.grid.spacing_mm
                self.assertLessEqual(grid_w, w - 2 * d.padding_mm + 1e-9)
                self.assertGreaterEqual(d.grid.top_mm, d.padding_mm + d.header.height_mm - 1e-9)
                footer_top = h - d.padding_mm - d.footer.height_mm
                self.assertLessEqual(grid_bottom, footer_top + 1e-9)
                boxes = []
                for e in d.text_elements:
                    self.assertGreaterEqual(e.x_mm, 0)
                    self.assertLessEqual(e.x_mm + e.w_mm, w + 1e-9)
                    self.assertGreaterEqual(e.y_mm, grid_bottom - 1e-9)
                    self.assertLessEqual(e.y_mm + e.h_mm, footer_top + 1e-9)
                    boxes.append((e.x_mm, e.x_mm + e.w_mm, e.y_mm, e.y_mm + e.h_mm))
                for i, a in enumerate(boxes):
                    for b in boxes[i + 1:]:
                        overlap = a[0] < b[1] - 1e-9 and b[0] < a[1] - 1e-9 and \
                            a[2] < b[3] - 1e-9 and b[2] < a[3] - 1e-9
                        self.assertFalse(overlap, f"text boxes overlap: {a} {b}")
        # the master design itself is never changed
        self.assertEqual(base.to_dict(), snapshot)

    # 4 (pixels) -------------------------------------------------------------
    def test_4_nothing_drawn_outside_the_card(self):
        """Draw each card size in the middle of a bigger white sheet; every pixel
        outside the card's rectangle must stay white."""
        border = 15.0
        dpi = 150
        for key in PAPERS:
            w, h = EXPECTED[key][2], EXPECTED[key][3]
            path = os.path.join(TMP, f"overflow_{key}.pdf")
            c = rl_canvas.Canvas(path, pagesize=((w + 2 * border) * mm, (h + 2 * border) * mm))
            draw_card(c, self.design, self.rules, self.cards[0], 400, x=border * mm, y=border * mm,
                      size_mm=(w, h))
            c.showPage()
            c.save()
            img = pypdfium2.PdfDocument(path)[0].render(scale=dpi / 72).to_pil().convert("L")
            px = dpi / 25.4
            W, H = img.size
            x0, x1 = int(border * px) - 2, int((border + w) * px) + 2
            y0, y1 = int(border * px) - 2, int((border + h) * px) + 2
            data = img.load()
            stray = [(x, y) for y in range(0, H, 2) for x in range(0, W, 2)
                     if not (x0 <= x <= x1 and y0 <= y <= y1) and data[x, y] < 250]
            with self.subTest(paper=key):
                self.assertEqual(stray[:5], [])

    def test_4_text_is_complete_on_every_page(self):
        for key, (path, _) in self.pdfs.items():
            reader = pypdf.PdfReader(path)
            with self.subTest(paper=key):
                for pi in (0, 50, 99):
                    t = " ".join(reader.pages[pi].extract_text().split())
                    self.assertEqual(t.count("Name:"), 4)
                    self.assertEqual(t.count("Pattern:"), 4)
                    self.assertEqual(t.count("PHASES CHRISTMAS BINGO"), 4)
                    self.assertEqual(t.count("Good luck!"), 4)
                    serials = re.findall(r"Card No\. (\d{3})", t)
                    self.assertEqual(sorted(serials), [f"{pi * 4 + i + 1:03d}" for i in range(4)])

    # 7 ----------------------------------------------------------------------
    def test_7_cards_unchanged_and_unique(self):
        self.assertEqual([(c.serial, c.grid) for c in self.cards], self.before)
        rep = validate_batch(self.cards, self.rules)
        self.assertTrue(rep.ok)
        self.assertEqual(rep.unique, 400)
        self.assertEqual([c.serial for c in self.cards], list(range(1, 401)))
        # every PDF lists every card exactly once, in order
        for key, (path, _) in self.pdfs.items():
            text = "".join(p.extract_text() for p in pypdf.PdfReader(path).pages)
            with self.subTest(paper=key):
                found = re.findall(r"Card No\. (\d{3})", text)
                self.assertEqual(found, [f"{i:03d}" for i in range(1, 401)])

    def test_a4_layout_identical_to_before(self):
        """A4, 4 per page, no margins: exactly the old A6 positions."""
        lay = compute_layout(PrintSettings())
        self.assertEqual([(s.x_mm, s.y_mm, s.w_mm, s.h_mm) for s in lay.slots],
                         [(0, 0, 105, 148.5), (105, 0, 105, 148.5), (0, 148.5, 105, 148.5),
                          (105, 148.5, 105, 148.5)])
        self.assertIs(Design().adapted_to(105.0, 148.5).__class__, Design)

    def test_old_settings_still_load(self):
        ps = PrintSettings.from_dict({"cards_per_page": 4, "size_mode": "exact", "margin_mm": 0,
                                      "spacing_mm": 0, "cutting_guides": True})
        self.assertEqual(ps.paper, PAPER_A4)
        self.assertEqual(PrintSettings.from_dict({"paper": "letter"}).paper, PAPER_A4)
        self.assertEqual(PrintSettings.from_dict({"paper": "long"}).paper, PAPER_LONG)


if __name__ == "__main__":
    unittest.main()
