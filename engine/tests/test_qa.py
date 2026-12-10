"""Quality-assurance tests (run:  python -m unittest discover -s tests -v).

Covers the 12 acceptance checks from the specification plus edge cases.
"""
import base64
import copy
import io
import os
import random
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("XDG_CONFIG_HOME", tempfile.mkdtemp())
os.environ.setdefault("APPDATA", os.environ["XDG_CONFIG_HOME"])
os.environ.setdefault("PHASES_BINGO_DATA_DIR", tempfile.mkdtemp())   # never touch the real data folder

from reportlab.lib.units import mm  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402

from phases_bingo.cards import (Card, generate_cards, validate_batch, validate_card, card_signature,  # noqa: E402
                                GenerationError, FREE, BLANK)
from phases_bingo.design import Design, TextElement, TextStyle, CARD_W_MM, CARD_H_MM  # noqa: E402
from phases_bingo.export import (PrintSettings, compute_layout, export_pdf, export_csv, ExportError,  # noqa: E402
                                 expected_pages, SIZE_FIT, PAGE_W_MM, PAGE_H_MM)
from phases_bingo.fonts import rl_font  # noqa: E402
from phases_bingo.renderer import fit_text, render_card_pdf  # noqa: E402
from phases_bingo.rules import GameRules, GAME_75, GAME_90, GAME_CUSTOM  # noqa: E402
from phases_bingo.storage import Project, cards_checksum, save_template, load_template, StorageError  # noqa: E402

try:
    import pypdf
except ImportError:  # pragma: no cover
    pypdf = None
try:
    import pypdfium2
except ImportError:  # pragma: no cover
    pypdfium2 = None

TMP = tempfile.mkdtemp(prefix="phases_test_")


class T01_Generation(unittest.TestCase):
    def test_generate_400_cards_75(self):
        rules = GameRules.preset(GAME_75)
        cards, seed, _ = generate_cards(rules, 400)
        self.assertEqual(len(cards), 400)

    def test_generate_400_cards_90(self):
        rules = GameRules.preset(GAME_90)
        cards, _, _ = generate_cards(rules, 400)
        self.assertEqual(len(cards), 400)
        self.assertTrue(validate_batch(cards, rules).ok)

    def test_reproducible_with_seed(self):
        rules = GameRules()
        a, _, _ = generate_cards(rules, 50, seed=42)
        b, _, _ = generate_cards(rules, 50, seed=42)
        self.assertEqual([c.grid for c in a], [c.grid for c in b])


class T02_Uniqueness(unittest.TestCase):
    def test_all_400_unique(self):
        for game in (GAME_75, GAME_90):
            rules = GameRules.preset(game)
            cards, _, _ = generate_cards(rules, 400)
            sigs = {c.signature() for c in cards}
            self.assertEqual(len(sigs), 400)
            rep = validate_batch(cards, rules)
            self.assertEqual((rep.total, rep.unique, rep.duplicates, rep.invalid), (400, 400, 0, 0))
            self.assertTrue(rep.ok)

    def test_duplicates_rejected_during_generation(self):
        # only C(4,2)^2 = 36 possible cards: forces many rejections
        rules = GameRules(game_type=GAME_CUSTOM, rows=2, cols=2, min_number=1, max_number=8,
                          column_ranges=True, free_center=False, header_letters="")
        self.assertEqual(rules.capacity(), 36)
        cards, _, rejected = generate_cards(rules, 36)
        self.assertEqual(len({c.signature() for c in cards}), 36)
        self.assertGreater(rejected, 0)
        with self.assertRaises(GenerationError):
            generate_cards(rules, 37)

    def test_signature_ignores_arrangement(self):
        g1 = [[1, 2], [3, 4]]
        g2 = [[3, 4], [1, 2]]
        self.assertEqual(card_signature(g1), card_signature(g2))

    def test_validation_detects_duplicates_and_invalid(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 10)
        bad = copy.deepcopy(cards)
        bad[5].grid = copy.deepcopy(bad[2].grid)          # duplicate
        bad[7].grid[0][0] = 99                           # invalid number
        rep = validate_batch(bad, rules)
        self.assertEqual(rep.duplicates, 1)
        self.assertEqual(rep.invalid, 1)
        self.assertFalse(rep.ok)

    def test_export_refused_on_duplicates(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 8)
        cards[3].grid = copy.deepcopy(cards[0].grid)
        path = os.path.join(TMP, "refused.pdf")
        with self.assertRaises(ExportError):
            export_pdf(path, cards, rules, Design(), PrintSettings())
        self.assertFalse(os.path.exists(path))

    def test_export_refused_on_invalid(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 8)
        cards[1].grid[2][2] = 5   # FREE cell replaced by a number
        with self.assertRaises(ExportError):
            export_pdf(os.path.join(TMP, "refused2.pdf"), cards, rules, Design(), PrintSettings())


class T03_Rules(unittest.TestCase):
    def test_75_ball_rules(self):
        rules = GameRules.preset(GAME_75)
        cards, _, _ = generate_cards(rules, 400)
        for c in cards:
            self.assertEqual(validate_card(c.grid, rules), [])
            self.assertEqual(c.grid[2][2], FREE)
            for col in range(5):
                lo, hi = 1 + 15 * col, 15 + 15 * col
                for r in range(5):
                    v = c.grid[r][col]
                    if (r, col) != (2, 2):
                        self.assertTrue(lo <= v <= hi)
            self.assertEqual(len(set(c.numbers())), 24)

    def test_90_ball_rules(self):
        rules = GameRules.preset(GAME_90)
        cards, _, _ = generate_cards(rules, 400)
        for c in cards:
            self.assertEqual(validate_card(c.grid, rules), [])
            self.assertEqual(len(c.numbers()), 15)
            for row in c.grid:
                self.assertEqual(sum(v is not BLANK for v in row), 5)
            for col in range(9):
                colvals = [c.grid[r][col] for r in range(3) if c.grid[r][col] is not BLANK]
                self.assertGreaterEqual(len(colvals), 1)
                self.assertEqual(colvals, sorted(colvals))

    def test_custom_rules(self):
        rules = GameRules(game_type=GAME_CUSTOM, rows=4, cols=4, min_number=1, max_number=60,
                          column_ranges=False, free_center=False, header_letters="")
        cards, _, _ = generate_cards(rules, 400)
        self.assertTrue(validate_batch(cards, rules).ok)
        for c in cards:
            self.assertTrue(all(1 <= n <= 60 for n in c.numbers()))

    def test_invalid_rules_rejected(self):
        bad = GameRules(game_type=GAME_CUSTOM, rows=5, cols=5, min_number=1, max_number=20)
        self.assertTrue(bad.validate())
        with self.assertRaises(GenerationError):
            generate_cards(bad, 10)
        with self.assertRaises(GenerationError):
            generate_cards(GameRules(), 0)


class T04_Serials(unittest.TestCase):
    def test_sequential_serials(self):
        cards, _, _ = generate_cards(GameRules(), 400)
        self.assertEqual([c.serial for c in cards], list(range(1, 401)))

    def test_bad_serials_detected(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 5)
        cards[2].serial = 9
        self.assertFalse(validate_batch(cards, rules).ok)


@unittest.skipIf(pypdf is None, "pypdf not installed")
class T05_PDF(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rules = GameRules()
        cls.cards, _, _ = generate_cards(cls.rules, 400, seed=7)
        cls.design = Design()
        cls.design.background_color = "#00FF00"   # makes card edges measurable
        cls.design.card_border_width_pt = 0
        cls.path = os.path.join(TMP, "test_400.pdf")
        cls.pages = export_pdf(cls.path, cls.cards, cls.rules, cls.design, PrintSettings(cutting_guides=False))
        cls.reader = pypdf.PdfReader(cls.path)

    def test_100_pages(self):
        self.assertEqual(self.pages, 100)
        self.assertEqual(len(self.reader.pages), 100)
        self.assertEqual(expected_pages(400, 4), 100)

    def test_a4_pages(self):
        for page in self.reader.pages:
            w, h = float(page.mediabox.width), float(page.mediabox.height)
            self.assertAlmostEqual(w / mm, 210.0, places=2)
            self.assertAlmostEqual(h / mm, 297.0, places=2)

    def test_four_cards_per_page_with_correct_serials(self):
        seen = []
        for i, page in enumerate(self.reader.pages):
            text = page.extract_text()
            found = [s for s in range(1, 401) if f"Card No. {s:03d}" in text]
            self.assertEqual(len(found), 4, f"page {i + 1}: {found}")
            self.assertEqual(found, list(range(i * 4 + 1, i * 4 + 5)))
            seen += found
        self.assertEqual(seen, list(range(1, 401)))

    def test_card_numbers_in_pdf_match_project(self):
        text = self.reader.pages[0].extract_text()
        for card in self.cards[:4]:
            for n in card.numbers():
                self.assertIn(str(n), text)

    def test_fonts_embedded(self):
        fonts = set()
        for page in self.reader.pages[:2]:
            for f in page["/Resources"]["/Font"].values():
                fd = f.get_object()
                desc = fd.get("/FontDescriptor")
                if desc is None and "/DescendantFonts" in fd:
                    desc = fd["/DescendantFonts"][0].get_object().get("/FontDescriptor")
                self.assertIsNotNone(desc, "font without descriptor (not embedded)")
                desc = desc.get_object()
                self.assertTrue(any(k in desc for k in ("/FontFile", "/FontFile2", "/FontFile3")))
                fonts.add(fd["/BaseFont"])
        self.assertTrue(fonts)

    def test_layout_is_a6(self):
        lay = compute_layout(PrintSettings())
        self.assertEqual(len(lay.slots), 4)
        for s in lay.slots:
            self.assertAlmostEqual(s.w_mm, 105.0)
            self.assertAlmostEqual(s.h_mm, 148.5)
            self.assertGreaterEqual(s.x_mm, 0)
            self.assertLessEqual(s.x_mm + s.w_mm, PAGE_W_MM + 1e-9)
            self.assertLessEqual(s.y_mm + s.h_mm, PAGE_H_MM + 1e-9)

    @unittest.skipIf(pypdfium2 is None, "pypdfium2 not installed")
    def test_measured_card_size_on_rendered_page(self):
        """Render page 1 at 300 dpi and measure the green card backgrounds."""
        dpi = 300
        pdf = pypdfium2.PdfDocument(self.path)
        img = pdf[0].render(scale=dpi / 72).to_pil().convert("RGB")
        px_per_mm = dpi / 25.4
        W, H = img.size
        # scan a row through the middle of the top cards, below the header
        y = int(60 * px_per_mm)
        greens = [x for x in range(W) if img.getpixel((x, y)) == (0, 255, 0)]
        # card 1 spans from the first green pixel up to the boundary at 105 mm
        left_card = [x for x in greens if x < W / 2]
        width_mm = (max(left_card) - min(left_card) + 1) / px_per_mm
        self.assertAlmostEqual(width_mm, 105.0, delta=0.3)
        x = int(3 * px_per_mm)   # column inside the inner margin of the left cards
        greens_v = [yy for yy in range(H) if img.getpixel((x, yy)) == (0, 255, 0)]
        top_card = [yy for yy in greens_v if yy < H / 2]
        height_mm = (max(top_card) - min(top_card) + 1) / px_per_mm
        self.assertAlmostEqual(height_mm, 148.5, delta=0.3)

    def test_one_card_per_page(self):
        path = os.path.join(TMP, "one_per_page.pdf")
        pages = export_pdf(path, self.cards[:10], self.rules, Design(),
                           PrintSettings(cards_per_page=1, margin_mm=10))
        self.assertEqual(pages, 10)
        self.assertEqual(len(pypdf.PdfReader(path).pages), 10)

    def test_layout_errors_and_fit(self):
        with self.assertRaises(ExportError):
            compute_layout(PrintSettings(margin_mm=70))
        lay = compute_layout(PrintSettings(margin_mm=5, spacing_mm=4, size_mode=SIZE_FIT))
        s = lay.slots
        self.assertAlmostEqual(s[1].x_mm - (s[0].x_mm + s[0].w_mm), 4.0)
        self.assertGreaterEqual(s[0].x_mm, 5 - 1e-9)
        self.assertGreaterEqual(s[0].y_mm, 5 - 1e-9)
        self.assertLess(lay.scale, 1.0)

    def test_odd_card_count(self):
        cards, _, _ = generate_cards(self.rules, 7)
        path = os.path.join(TMP, "seven.pdf")
        self.assertEqual(export_pdf(path, cards, self.rules, Design(), PrintSettings()), 2)


class T09_Overflow(unittest.TestCase):
    def test_fit_text_never_exceeds_box(self):
        font = rl_font("DejaVu Sans", True)
        rnd = random.Random(3)
        for _ in range(200):
            words = ["".join(rnd.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ") for _ in range(rnd.randint(1, 30)))
                     for _ in range(rnd.randint(1, 60))]
            text = " ".join(words)
            w, h = rnd.uniform(20, 280), rnd.uniform(8, 80)
            size, lines = fit_text(text, font, 30, w, h)
            for line in lines:
                self.assertLessEqual(pdfmetrics.stringWidth(line, font, size), w + 0.01)
            self.assertLessEqual(len(lines) * size * 1.18, max(h, size * 1.18) + 0.01)

    def test_long_title_and_footer_render(self):
        d = Design()
        d.header.title = "PHASES BINGO BLACKOUT " * 15
        d.header.subtitle = "Subtitle " * 30
        d.header.company = "Company " * 20
        d.footer.text = "Footer text that is very long. " * 25
        d.footer.show_card_id = True
        d.text_elements.append(TextElement(text="X" * 400, w_mm=20, h_mm=5))
        d.grid.cell_w_mm = 40       # too big: must be scaled down, not cropped
        data, info = render_card_pdf(d, GameRules(), None, 400)
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertLess(info.grid_scale, 1.0)


class T10_Logo(unittest.TestCase):
    def _png(self, size=(300, 120), mode="RGBA"):
        from PIL import Image
        img = Image.new(mode, size, (200, 30, 30, 255) if mode == "RGBA" else (200, 30, 30))
        buf = io.BytesIO()
        img.save(buf, "PNG" if mode == "RGBA" else "JPEG")
        p = os.path.join(TMP, "logo." + ("png" if mode == "RGBA" else "jpg"))
        with open(p, "wb") as fh:
            fh.write(buf.getvalue())
        return p

    def test_logo_png_and_jpg(self):
        from phases_bingo.images import load_logo_file
        for mode in ("RGBA", "RGB"):
            for pos in ("left", "right", "top"):
                d = Design()
                d.header.logo_png_b64 = load_logo_file(self._png(mode=mode))
                d.header.logo_position = pos
                rules = GameRules()
                cards, _, _ = generate_cards(rules, 8)
                path = os.path.join(TMP, f"logo_{mode}_{pos}.pdf")
                export_pdf(path, cards, rules, d, PrintSettings())
                if pypdf:
                    page = pypdf.PdfReader(path).pages[0]
                    self.assertTrue(len(page.images) >= 1)

    def test_large_logo_is_shrunk_and_bad_file_rejected(self):
        from phases_bingo.images import load_logo_file
        from PIL import Image
        b64 = load_logo_file(self._png(size=(4000, 2000)))
        img = Image.open(io.BytesIO(base64.b64decode(b64)))
        self.assertLessEqual(max(img.size), 1200)
        bad = os.path.join(TMP, "not_an_image.png")
        with open(bad, "w") as fh:
            fh.write("hello")
        with self.assertRaises(ValueError):
            load_logo_file(bad)


class T11_SaveReopen(unittest.TestCase):
    def test_project_round_trip(self):
        rules = GameRules.preset(GAME_90)
        cards, seed, rej = generate_cards(rules, 400)
        p = Project(rules=rules, cards=cards, seed=seed, rejected_duplicates=rej)
        p.design.header.title = "Saved title"
        p.print_settings.cards_per_page = 1
        path = os.path.join(TMP, "round_trip")
        p.save(path)
        q = Project.load(p.path)
        self.assertEqual(cards_checksum(q.cards), cards_checksum(cards))
        self.assertEqual([c.serial for c in q.cards], list(range(1, 401)))
        self.assertEqual(q.rules.to_dict(), rules.to_dict())
        self.assertEqual(q.design.header.title, "Saved title")
        self.assertEqual(q.print_settings.cards_per_page, 1)
        self.assertEqual(q.integrity_warning, "")
        self.assertTrue(validate_batch(q.cards, q.rules).ok)

    def test_tampered_project_flagged(self):
        import json
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 5)
        p = Project(rules=rules, cards=cards)
        path = os.path.join(TMP, "tamper.phbingo")
        p.save(path)
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        d["cards"][0]["grid"][0][0] = d["cards"][0]["grid"][1][0]
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(d, fh)
        q = Project.load(path)
        self.assertTrue(q.integrity_warning)
        self.assertFalse(validate_batch(q.cards, q.rules).ok)

    def test_bad_files(self):
        p = os.path.join(TMP, "garbage.phbingo")
        with open(p, "w") as fh:
            fh.write("{not json")
        with self.assertRaises(StorageError):
            Project.load(p)
        with self.assertRaises(StorageError):
            Project.load(os.path.join(TMP, "missing.phbingo"))

    def test_template_round_trip(self):
        d = Design()
        d.grid.cell_bg = "#ABCDEF"
        d.text_elements.append(TextElement(text="Hello {serial}", style=TextStyle(size=12, bold=True)))
        path = save_template(d, os.path.join(TMP, "tpl"))
        e = load_template(path)
        self.assertEqual(e.to_dict(), d.to_dict())

    def test_csv_backup(self):
        import csv
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 400)
        path = os.path.join(TMP, "cards.csv")
        export_csv(path, cards, rules, Design())
        with open(path, encoding="utf-8-sig") as fh:
            rows = list(csv.DictReader(fh))
        self.assertEqual(len(rows), 400)
        self.assertEqual(rows[0]["serial"], "001")
        self.assertEqual(rows[399]["serial"], "400")
        self.assertEqual(rows[0]["R3C3"], "FREE")
        first = cards[0]
        self.assertEqual(rows[0]["numbers_sorted"], " ".join(map(str, sorted(first.numbers()))))
        self.assertEqual(int(rows[0]["R1C1"]), first.grid[0][0])


class T12_DesignDoesNotChangeNumbers(unittest.TestCase):
    def test_design_changes_keep_numbers(self):
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 400)
        before = cards_checksum(cards)
        snapshot = copy.deepcopy([c.grid for c in cards])
        d = Design()
        for i in range(5):
            d.header.title = f"Title {i}"
            d.grid.cell_w_mm = 10 + i
            d.grid.number_style.size = 8 + i
            d.fit_grid_to_rules(rules.rows, rules.cols, True)
            render_card_pdf(d, rules, cards[i], 400)
        export_pdf(os.path.join(TMP, "design_change.pdf"), cards, rules, d, PrintSettings())
        self.assertEqual(cards_checksum(cards), before)
        self.assertEqual([c.grid for c in cards], snapshot)


if __name__ == "__main__":
    unittest.main(verbosity=2)
