"""Bingo Blackout round results: the independent (Python) recomputation and the PDF / Excel / CSV reports."""
import copy
import csv
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from phases_bingo import results as R  # noqa: E402

PRIZES = {"h": "₱300", "v": "₱300", "d": "₱400", "th": "₱500", "tv": "₱500", "lp": "₱1200", "lh": "₱1000", "la": "₱1500",
          "ls": "₱2000", "le": "2000", "lf": "₱2000", "lz": "₱1000", "n8": "₱2500", "x": "₱800", "e": "₱1800", "b": "₱20,000"}
KINDS = {"h": "LINE_HORIZONTAL", "v": "LINE_VERTICAL", "d": "LINE_DIAGONAL", "th": "TWO_LINES_H", "tv": "TWO_LINES_V", "lp": "LETTER_P",
         "lh": "LETTER_H", "la": "LETTER_A", "ls": "LETTER_S", "le": "LETTER_E", "lf": "FLIPPED_S", "lz": "LETTER_Z", "n8": "NUMBER_8",
         "x": "X_PATTERN", "e": "BORDER", "b": "BLACKOUT"}
PATTERNS = [{"id": k, "kind": KINDS[k], "name": k, "prizeName": PRIZES[k], "enabled": True} for k in KINDS]


def num(r, c):
    return c * 15 + r + 1


def grid():
    return [[0 if (r == 2 and c == 2) else num(r, c) for c in range(5)] for r in range(5)]


def row(r):
    return [num(r, c) for c in range(5) if not (r == 2 and c == 2)]


def col(c):
    return [num(r, c) for r in range(5) if not (r == 2 and c == 2)]


def one(called):
    called = list(dict.fromkeys(called))
    ind = R.recompute({"cards": [{"serial": 1, "grid": grid()}], "called": called, "patterns": PATTERNS})
    v = ind["cards"][1]
    return sorted(v["done"]), v["prize"]


class TwoLineRules(unittest.TestCase):
    def test_two_rows_only_horizontal(self):
        self.assertEqual(one(row(0) + row(4)), (["h", "th"], "th"))

    def test_two_columns_only_vertical(self):
        self.assertEqual(one(col(0) + col(4)), (["tv", "v"], "tv"))

    def test_row_and_column_is_neither(self):
        done, prize = one(row(0) + col(0))
        self.assertEqual(done, ["h", "v"])
        self.assertEqual(prize, "h")

    def test_row_and_diagonal_is_neither(self):
        self.assertEqual(one(row(0) + [num(0, 0), num(1, 1), num(3, 3), num(4, 4)]), (["d", "h"], "d"))

    def test_three_rows_and_three_columns(self):
        self.assertIn("th", one(row(0) + row(1) + row(4))[0])
        self.assertIn("tv", one(col(0) + col(1) + col(4))[0])

    def test_both_two_line_patterns_one_prize(self):
        done, prize = one(row(0) + row(1) + col(3) + col(4))
        self.assertEqual(done, ["d", "h", "th", "tv", "v"])
        self.assertEqual(prize, "th")  # ₱500 tie: horizontal first in the standard order

    def test_prize_amount_parsing(self):
        self.assertEqual(R.prize_amount("₱20,000"), 20000)
        self.assertEqual(R.prize_amount("2000"), 2000)
        self.assertIsNone(R.prize_amount("₱_____"))


class Reports(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        cards = [{"serial": 1, "label": "001", "cardId": "A1", "grid": grid()}]
        self.data = {"cards": cards, "called": col(2) + col(3) + col(4) + col(0) + col(1), "patterns": PATTERNS}
        done = R.recompute(self.data)["cards"][1]["done"]
        pats = [{"id": p["id"], "kind": p["kind"], "name": p["name"], "prizeName": p["prizeName"], "value": R.prize_amount(p["prizeName"]),
                 "completed": 1, "percent": 100.0, "awards": 1 if p["id"] == "b" else 0, "awardTotal": 20000 if p["id"] == "b" else 0,
                 "firstCall": done[p["id"]], "order": i} for i, p in enumerate(PATTERNS)]
        self.result = {"status": "PASSED", "final": True, "event": {"name": "Test", "roundLabel": "Round 1", "source": "test"},
                       "project": {"name": "p"}, "called": self.data["called"], "checks": [{"name": "x", "status": "PASS", "detail": ""}],
                       "summary": {"generatedCards": 1, "participating": 1, "participatingText": "All", "calledCount": 24, "blackoutCall": 24,
                                   "blackoutCards": ["001"], "completionsTotal": 16, "patternsCompleted": 16, "cardsWithPattern": 1,
                                   "winningCards": 1, "prizesAwarded": 1, "totalPrize": 20000, "highestPrize": 20000, "budget": None, "remaining": None},
                       "patterns": pats,
                       "cards": [{"serial": 1, "label": "001", "cardId": "A1", "completed": list(done), "completedAt": done, "marked": 25,
                                  "numbers": [v for r in grid() for v in r], "prize": {"patternId": "b", "name": "b", "prizeName": "₱20,000", "value": 20000, "atCall": 24}}],
                       "awards": [{"serial": 1, "label": "001", "cardId": "A1", "patternId": "b", "name": "b", "prizeName": "₱20,000", "value": 20000, "atCall": 24}],
                       "recorded": []}

    def test_verify_agrees_and_detects_changes(self):
        self.assertTrue(R.verify(self.data, self.result)["ok"])
        bad = copy.deepcopy(self.result)
        bad["cards"][0]["prize"]["patternId"] = "n8"
        self.assertFalse(R.verify(self.data, bad)["ok"])

    def test_three_formats(self):
        from openpyxl import load_workbook
        R.export_pdf(os.path.join(self.dir, "r.pdf"), self.result)
        R.export_xlsx(os.path.join(self.dir, "r.xlsx"), self.result)
        R.export_csv(os.path.join(self.dir, "r.csv"), self.result)
        self.assertTrue(open(os.path.join(self.dir, "r.pdf"), "rb").read(5).startswith(b"%PDF"))
        wb = load_workbook(os.path.join(self.dir, "r.xlsx"))
        self.assertEqual(wb.sheetnames, ["Game Summary", "Pattern Statistics", "Individual Card Results", "Prize Awards", "Called Numbers"])
        self.assertEqual(wb["Individual Card Results"]["A2"].value, "001")
        self.assertEqual(wb["Called Numbers"].max_row, 25)
        with open(os.path.join(self.dir, "r.csv"), encoding="utf-8-sig") as f:
            rows = list(csv.reader(f))
        self.assertEqual(rows[1][0], "001")
        self.assertEqual(rows[1][-2], "20000")


if __name__ == "__main__":
    unittest.main()
