"""Bingo Blackout round results: independent verification and report export (PDF, Excel, CSV).

The app computes the results in JavaScript (shared/bingoResults.js, the same code on Windows and Android).
This module is a second, independent implementation: it has its own pattern shapes, reads the prize amounts
itself and recomputes every card, every pattern count, the first Full Blackout and every prize. A report is
only marked verified when both implementations agree exactly.
"""
from __future__ import annotations

import csv
import hashlib
import re
from datetime import datetime

FREE = 12

# ---------------------------------------------------------------- pattern shapes (independent of the JS rules)
def _grid(*rows):
    return [i for i, ch in enumerate("".join(rows)) if ch == "#"]


def _row(r):
    return [r * 5 + c for c in range(5)]


def _col(c):
    return [r * 5 + c for r in range(5)]


def _pairs(f):
    return [f(i) + f(j) for i in range(5) for j in range(i + 1, 5)]


SHAPES = {
    "LINE_HORIZONTAL": [_row(r) for r in range(5)],
    "LINE_VERTICAL": [_col(c) for c in range(5)],
    "LINE_DIAGONAL": [[0, 6, 12, 18, 24], [4, 8, 12, 16, 20]],
    "TWO_LINES_H": _pairs(_row),
    "TWO_LINES_V": _pairs(_col),
    "LETTER_P": [_grid("#####", "#...#", "#####", "#....", "#....")],
    "LETTER_H": [_grid("#...#", "#...#", "#####", "#...#", "#...#")],
    "LETTER_A": [_grid("#####", "#...#", "#####", "#...#", "#...#")],
    "LETTER_S": [_grid("#####", "#....", "#####", "....#", "#####")],
    "LETTER_E": [_grid("#####", "#....", "#####", "#....", "#####")],
    "FLIPPED_S": [_grid("#####", "....#", "#####", "#....", "#####")],
    "LETTER_Z": [_grid("#####", "...#.", "..#..", ".#...", "#####")],
    "NUMBER_8": [_grid("#####", "#...#", "#####", "#...#", "#####")],
    "X_PATTERN": [_grid("#...#", ".#.#.", "..#..", ".#.#.", "#...#")],
    "BORDER": [_grid("#####", "#...#", "#...#", "#...#", "#####")],
    "BLACKOUT": [list(range(25))],
}
STD_ORDER = ["LINE_HORIZONTAL", "LINE_VERTICAL", "LINE_DIAGONAL", "TWO_LINES_H", "TWO_LINES_V", "LETTER_P", "LETTER_H",
             "LETTER_A", "LETTER_S", "LETTER_E", "FLIPPED_S", "LETTER_Z", "NUMBER_8", "X_PATTERN", "BORDER", "BLACKOUT"]


def prize_amount(text):
    """'₱20,000' -> 20000.0, '₱_____' -> None (first number in the text, commas ignored)."""
    m = re.search(r"\d+(?:\.\d+)?", str(text or "").replace(",", ""))
    return float(m.group(0)) if m else None


def _needed(kind):
    return min(len([i for i in v if i != FREE]) for v in SHAPES[kind])


def _parse_serials(text):
    s = str(text or "").strip()
    if not s or s.lower() == "all":
        return None
    out = set()
    for part in re.split(r"[,;\s]+", s):
        if not part:
            continue
        a, _, b = part.partition("-")
        lo, hi = int(a), int(b or a)
        out.update(range(lo, hi + 1))
    return sorted(out)


def batch_fingerprint(cards):
    """Short hash of every card (serial + numbers): proves which card set a report was made from."""
    h = hashlib.sha256()
    for c in sorted(cards, key=lambda c: int(c["serial"])):
        h.update(f"{int(c['serial'])}:{','.join(str(v) for row in c['grid'] for v in row)};".encode())
    return h.hexdigest()[:16].upper()


# ---------------------------------------------------------------- independent recomputation
def recompute(data):
    """Recompute the round from the raw game data. Returns the facts the JS result must match."""
    called = [int(n) for n in data["called"]]
    at = {n: i + 1 for i, n in enumerate(called)}
    pats = [p for p in data["patterns"] if p.get("enabled", True) is not False]
    for p in pats:
        if p["kind"] not in SHAPES:
            raise ValueError(f"Unknown pattern shape {p['kind']}")
    wanted = _parse_serials(data.get("participating"))
    cards = data["cards"]
    if wanted is not None:
        by = {int(c["serial"]): c for c in cards}
        cards = [by[s] for s in wanted]
    per_card = {}
    for c in cards:
        cells = [v for row in c["grid"] for v in row]
        done = {}
        for p in pats:
            best = None
            for shape in SHAPES[p["kind"]]:
                calls = [0 if i == FREE else at.get(int(cells[i])) for i in shape]
                if any(x is None for x in calls):
                    continue
                t = max(calls)
                best = t if best is None or t < best else best
            if best is not None:
                done[p["id"]] = best
        # highest prize only: amount, then more numbers needed, then the standard order
        priced = [(prize_amount(p["prizeName"]), _needed(p["kind"]), -STD_ORDER.index(p["kind"]), p["id"]) for p in pats if p["id"] in done]
        unpriced = [x for x in priced if x[0] is None]
        if not priced or (len(priced) > 1 and unpriced):
            prize = None
        else:
            prize = max(priced, key=lambda x: (x[0] if x[0] is not None else -1, x[1], x[2]))[3]
        per_card[int(c["serial"])] = {"done": done, "prize": prize}
    counts = {p["id"]: sum(1 for v in per_card.values() if p["id"] in v["done"]) for p in pats}
    values = {p["id"]: prize_amount(p["prizeName"]) for p in pats}
    total = sum(values[v["prize"]] for v in per_card.values() if v["prize"] and values[v["prize"]] is not None)
    bo = [p["id"] for p in pats if p["kind"] == "BLACKOUT"]
    bo_calls = [v["done"][bo[0]] for v in per_card.values() if bo and bo[0] in v["done"]]
    return {"cards": per_card, "counts": counts, "total": total, "participating": len(cards),
            "firstBlackout": min(bo_calls) if bo_calls else None,
            "awards": sum(1 for v in per_card.values() if v["prize"]),
            "variants": {p["id"]: SHAPES[p["kind"]] for p in pats}}


def verify(data, result):
    """Compare the app's (JS) result with the independent recomputation. Returns {ok, mismatches, fingerprint}."""
    out = []
    try:
        ind = recompute(data)
    except Exception as e:  # noqa: BLE001 - reported to the user
        return {"ok": False, "mismatches": [f"Independent check could not run: {e}"], "fingerprint": None}
    if result.get("summary") is None:
        return {"ok": False, "mismatches": ["The app could not compute results"], "fingerprint": batch_fingerprint(data["cards"])}
    s = result["summary"]
    if s["participating"] != ind["participating"]:
        out.append(f"participating cards {s['participating']} vs {ind['participating']}")
    for pid, shapes in ind["variants"].items():
        js = result.get("variants", {}).get(pid)
        if js is not None and sorted(map(sorted, js)) != sorted(map(sorted, shapes)):
            out.append(f"pattern shape of {pid} differs")
    for p in result["patterns"]:
        if ind["counts"].get(p["id"]) != p["completed"]:
            out.append(f"{p['name']}: {p['completed']} cards vs {ind['counts'].get(p['id'])}")
    for c in result["cards"]:
        mine = ind["cards"].get(int(c["serial"]))
        if mine is None:
            out.append(f"card {c['label']} not expected")
            continue
        if sorted(c["completed"]) != sorted(mine["done"]) or any(c["completedAt"][k] != mine["done"][k] for k in mine["done"]):
            out.append(f"card {c['label']}: completed patterns differ")
        if (c["prize"] or {}).get("patternId") != mine["prize"]:
            out.append(f"card {c['label']}: prize {(c['prize'] or {}).get('patternId')} vs {mine['prize']}")
    if abs(float(s["totalPrize"]) - ind["total"]) > 1e-6:
        out.append(f"total prize {s['totalPrize']} vs {ind['total']}")
    if s["blackoutCall"] != ind["firstBlackout"]:
        out.append(f"first Blackout call {s['blackoutCall']} vs {ind['firstBlackout']}")
    if s["prizesAwarded"] != ind["awards"]:
        out.append(f"prizes awarded {s['prizesAwarded']} vs {ind['awards']}")
    return {"ok": not out, "mismatches": out[:20], "fingerprint": batch_fingerprint(data["cards"]), "checkedCards": len(ind["cards"])}


# ---------------------------------------------------------------- report helpers
LETTERS = "BINGO"


def ball(n):
    return f"{LETTERS[(int(n) - 1) // 15]}-{int(n)}"


def peso(v):
    if v is None:
        return "—"
    v = float(v)
    return "₱{:,.2f}".format(v) if v != int(v) else "₱{:,}".format(int(v))


def pct(v):
    return f"{float(v):.2f}%"


def _event_lines(r):
    e, s, p = r.get("event", {}), r["summary"], r.get("project", {})
    return [
        ("Event", e.get("name") or "—"),
        ("Round", e.get("roundLabel") or "—"),
        ("Called-number source", e.get("source") or "—"),
        ("Card project", p.get("name") or "—"),
        ("Card set fingerprint", p.get("fingerprint") or "—"),
        ("Generated cards", s["generatedCards"]),
        ("Participating cards", f"{s['participating']} ({s['participatingText']})"),
        ("Total called numbers", s["calledCount"]),
        ("First Full Blackout", f"call #{s['blackoutCall']} · card {', '.join('#' + x for x in s['blackoutCards'])}" if s["blackoutCall"] else "none yet – PROVISIONAL"),
        ("Patterns completed", f"{s['patternsCompleted']} of {len(r['patterns'])} patterns · {s['completionsTotal']} pattern completions in all"),
        ("Cards with at least one pattern", s["cardsWithPattern"]),
        ("Winning cards / prizes awarded", f"{s['winningCards']} cards · {s['prizesAwarded']} prizes (one per card)"),
        ("Total prize liability", peso(s["totalPrize"])),
        ("Highest prize awarded", peso(s["highestPrize"])),
        ("Prize budget", peso(s["budget"]) if s["budget"] is not None else "not set"),
        ("Remaining budget", peso(s["remaining"]) if s["remaining"] is not None else "—"),
        ("Validation status", r["status"]),
        ("Report created", r.get("generatedAt") or datetime.now().strftime("%Y-%m-%d %H:%M")),
    ]


def _by_completion(r):
    """Most cards completed first; equal counts: higher prize, then the standard pattern order."""
    return sorted(r["patterns"], key=lambda p: (-p["completed"], -(p["value"] if p["value"] is not None else -1), p["order"]))


def _pattern_rows(r):
    return [[p["name"], p["completed"], pct(p["percent"]), p["prizeName"], peso(p["value"]), p["awards"],
             peso(p["awardTotal"]) if p["awardTotal"] is not None else "amount not set", p["firstCall"] or "—"]
            for p in _by_completion(r)]


PATTERN_HEAD = ["Pattern", "Cards completed", "Completion %", "Prize (as entered)", "Prize per card", "Prizes awarded",
                "Prize total awarded", "First completed on call #"]


# ---------------------------------------------------------------- CSV
def export_csv(path, r):
    """Raw pattern completion data: one row per participating card."""
    pats = r["patterns"]
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["Card number", "Card ID", "Squares called (of 25)"] + [p["name"] for p in pats] +
                   ["Patterns completed", "Prize pattern (highest only)", "Prize", "Prize amount", "Prize completed on call #"])
        for c in r["cards"]:
            done = set(c["completed"])
            pr = c["prize"] or {}
            w.writerow([c["label"], c["cardId"], c["marked"]] + [c["completedAt"][p["id"]] if p["id"] in done else "" for p in pats] +
                       [len(done), pr.get("name", "REVIEW – no prize amount" if c.get("undecided") else ""), pr.get("prizeName", ""),
                        "" if pr.get("value") is None else pr["value"], pr.get("atCall", "")])


# ---------------------------------------------------------------- Excel
def export_xlsx(path, r):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    head_font = Font(bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="1E5631")
    peso_fmt = '"₱"#,##0.##'

    def table(ws, header, rows, widths=None, start=1):
        for j, h in enumerate(header, 1):
            c = ws.cell(row=start, column=j, value=h)
            c.font, c.fill, c.alignment = head_font, head_fill, Alignment(wrap_text=True, vertical="center")
        for i, row in enumerate(rows, start + 1):
            for j, v in enumerate(row, 1):
                ws.cell(row=i, column=j, value=v)
        ws.freeze_panes = ws.cell(row=start + 1, column=1)
        for j, wdt in enumerate(widths or [], 1):
            ws.column_dimensions[get_column_letter(j)].width = wdt

    # 1. Game Summary
    ws = wb.active
    ws.title = "Game Summary"
    ws["A1"] = "PHASES BINGO BLACKOUT – ROUND RESULTS"
    ws["A1"].font = Font(bold=True, size=14)
    for i, (k, v) in enumerate(_event_lines(r), 3):
        ws.cell(row=i, column=1, value=k).font = Font(bold=True)
        ws.cell(row=i, column=2, value=v)
    n = 3 + len(_event_lines(r)) + 1
    ws.cell(row=n, column=1, value="Validation checks").font = Font(bold=True, size=12)
    table(ws, ["Check", "Result", "Details"], [[c["name"], c["status"], c["detail"]] for c in r["checks"]], start=n + 1)
    ws.freeze_panes = None
    for col, wdt in zip("ABC", (34, 48, 110)):
        ws.column_dimensions[col].width = wdt

    # 2. Pattern Statistics (numbers as numbers so organisers can re-add them)
    ws = wb.create_sheet("Pattern Statistics")
    rows = [[p["name"], p["completed"], p["percent"] / 100, p["prizeName"], p["value"], p["awards"], p["awardTotal"], p["firstCall"]]
            for p in _by_completion(r)]
    table(ws, PATTERN_HEAD, rows, [28, 14, 13, 18, 14, 14, 18, 14])
    last = len(rows) + 1
    for i in range(2, last + 1):
        ws.cell(row=i, column=3).number_format = "0.00%"
        ws.cell(row=i, column=5).number_format = peso_fmt
        ws.cell(row=i, column=7).number_format = peso_fmt
    ws.cell(row=last + 1, column=1, value="TOTAL").font = Font(bold=True)
    ws.cell(row=last + 1, column=6, value=f"=SUM(F2:F{last})").font = Font(bold=True)
    tc = ws.cell(row=last + 1, column=7, value=f"=SUM(G2:G{last})")
    tc.font, tc.number_format = Font(bold=True), peso_fmt
    ws.cell(row=last + 3, column=1, value=f"Completion % = cards that completed the pattern ÷ {r['summary']['participating']} participating cards. "
            "A card can complete several patterns; it is counted once per pattern.")
    ws.cell(row=last + 4, column=1, value="Prizes: one prize per card – the highest prize among the patterns the card completed.")

    # 3. Individual Card Results
    ws = wb.create_sheet("Individual Card Results")
    pats = r["patterns"]
    header = ["Card number", "Card ID", "Card numbers (B I N G O, row by row)", "Squares called"] + [p["name"] for p in pats] + \
             ["Patterns completed", "Prize pattern", "Prize amount"]
    rows = []
    for c in r["cards"]:
        done = set(c["completed"])
        nums = " / ".join(" ".join("FREE" if i == FREE else str(c["numbers"][i]) for i in range(rr * 5, rr * 5 + 5)) for rr in range(5))
        pr = c["prize"] or {}
        rows.append([c["label"], c["cardId"], nums, c["marked"]] + [("✓ #%d" % c["completedAt"][p["id"]]) if p["id"] in done else "" for p in pats] +
                    [len(done), pr.get("name", "REVIEW" if c.get("undecided") else ""), pr.get("value")])
    table(ws, header, rows, [11, 14, 46, 9] + [11] * len(pats) + [11, 22, 13])
    for i in range(2, len(rows) + 2):
        ws.cell(row=i, column=len(header)).number_format = peso_fmt

    # 4. Prize Awards
    ws = wb.create_sheet("Prize Awards")
    rows = [[a["label"], a["cardId"], a["name"], a["prizeName"], a["value"], a["atCall"]] for a in
            sorted(r["awards"], key=lambda a: (-(a["value"] or -1), int(a["serial"])))]
    table(ws, ["Card number", "Card ID", "Prize pattern", "Prize (as entered)", "Prize amount", "Completed on call #"], rows, [12, 14, 28, 18, 14, 16])
    last = len(rows) + 1
    for i in range(2, last + 1):
        ws.cell(row=i, column=5).number_format = peso_fmt
    ws.cell(row=last + 1, column=1, value="TOTAL").font = Font(bold=True)
    tc = ws.cell(row=last + 1, column=5, value=f"=SUM(E2:E{last})")
    tc.font, tc.number_format = Font(bold=True), peso_fmt
    if r.get("recorded"):
        n = last + 4
        ws.cell(row=n - 1, column=1, value="Prizes recorded during the game (Check card & assign prize)").font = Font(bold=True)
        table(ws, ["Player", "Recorded pattern", "Recorded prize", "Card number", "Computed prize for that card", "Agreement"],
              [[x["player"], x["patternName"], x["prizeName"], x["label"] or "", x["expected"], x["status"]] for x in r["recorded"]], start=n)
        ws.freeze_panes = "A2"

    # 5. Called Numbers
    ws = wb.create_sheet("Called Numbers")
    table(ws, ["Call #", "Number", "Ball"], [[i + 1, n, ball(n)] for i, n in enumerate(r["called"])], [9, 10, 10])
    wb.save(path)


# ---------------------------------------------------------------- PDF
def export_pdf(path, r):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)
    from reportlab.graphics.shapes import Drawing, Rect, String

    from .fonts import rl_font

    F, FB = rl_font("DejaVu Sans"), rl_font("DejaVu Sans", bold=True)
    GREEN, GOLD, INK, MUTE, GRID = colors.HexColor("#1E5631"), colors.HexColor("#B8860B"), colors.HexColor("#1A1A1A"), colors.HexColor("#555555"), colors.HexColor("#CCCCCC")
    st = {
        "h1": ParagraphStyle("h1", fontName=FB, fontSize=17, leading=21, textColor=GREEN),
        "h2": ParagraphStyle("h2", fontName=FB, fontSize=12.5, leading=16, textColor=GREEN, spaceBefore=8, spaceAfter=4),
        "p": ParagraphStyle("p", fontName=F, fontSize=9, leading=12, textColor=INK),
        "s": ParagraphStyle("s", fontName=F, fontSize=7.8, leading=10, textColor=MUTE),
        "c": ParagraphStyle("c", fontName=F, fontSize=8, leading=10, textColor=INK),
        "cb": ParagraphStyle("cb", fontName=FB, fontSize=8, leading=10, textColor=INK),
    }
    s = r["summary"]
    W = A4[0] - 30 * mm

    def esc(t):
        return str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    def tbl(data, widths, head=True, zebra=True, align_right=()):
        rows = [[Paragraph(esc(x), st["cb"] if head and i == 0 else st["c"]) for x in row] for i, row in enumerate(data)]
        t = Table(rows, colWidths=widths, repeatRows=1 if head else 0)
        sty = [("GRID", (0, 0), (-1, -1), 0.4, GRID), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
               ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5)]
        if head:
            sty += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E3EFE6"))]
        if zebra:
            sty += [("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F6F6")])]
        t.setStyle(TableStyle(sty))
        return t

    def bars(title, items, fmt, colour):
        """Horizontal bar chart: one bar per pattern, value written at the end of the bar."""
        items = list(items)
        row_h, label_w, val_w = 13, 120, 70
        h = 18 + row_h * max(1, len(items))
        d = Drawing(W, h)
        d.add(String(0, h - 11, title, fontName=FB, fontSize=9.5, fillColor=INK))
        top = max([v for _, v in items] + [0]) or 1
        bw = W - label_w - val_w
        for i, (name, v) in enumerate(items):
            y = h - 18 - (i + 1) * row_h + 3
            d.add(String(label_w - 4, y + 1.5, name[:30], fontName=F, fontSize=7.5, fillColor=INK, textAnchor="end"))
            w = bw * (v / top) if v else 0
            d.add(Rect(label_w, y - 1, bw, row_h - 4, fillColor=colors.HexColor("#F1F1F1"), strokeColor=None))
            if w > 0:
                d.add(Rect(label_w, y - 1, max(w, 1.2), row_h - 4, fillColor=colour, strokeColor=None))
            d.add(String(label_w + w + 4, y + 1.5, fmt(v), fontName=F, fontSize=7.5, fillColor=INK))
        return d

    story = []
    status_col = {"PASSED": colors.HexColor("#1E7B34"), "WARNING": colors.HexColor("#B26A00"), "FAILED": colors.HexColor("#B00020")}[r["status"]]
    ev = r.get("event", {})
    story += [Paragraph("PHASES BINGO BLACKOUT – ROUND RESULTS", st["h1"]),
              Paragraph(esc(f"{ev.get('name') or ''} · {ev.get('roundLabel') or ''}"), st["p"]), Spacer(1, 4)]
    banner = Table([[Paragraph(f"<b>VALIDATION: {r['status']}</b>" + ("" if r.get("final") else " · PROVISIONAL – no Full Blackout yet"),
                               ParagraphStyle("b", fontName=FB, fontSize=10, textColor=colors.white))]], colWidths=[W])
    banner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), status_col), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    story += [banner, Spacer(1, 6)]
    # headline numbers
    tiles = [("Total prize liability", peso(s["totalPrize"])), ("Prizes awarded", str(s["prizesAwarded"])),
             ("Participating cards", str(s["participating"])), ("Numbers called", str(s["calledCount"]))]
    tt = Table([[Paragraph(f"<font size=7.5 color='#555555'>{a}</font><br/><font size=15><b>{esc(b)}</b></font>", ParagraphStyle("t", fontName=F, leading=18)) for a, b in tiles]],
               colWidths=[W / 4] * 4)
    tt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, GRID), ("INNERGRID", (0, 0), (-1, -1), 0.6, GRID), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    story += [tt, Paragraph("Game summary", st["h2"]), tbl([[k, v] for k, v in _event_lines(r)], [W * 0.34, W * 0.66], head=False)]

    story += [Paragraph("Pattern statistics", st["h2"]),
              Paragraph(f"Every enabled pattern was checked on every participating card. Completion % = cards that completed the pattern ÷ "
                        f"{s['participating']} participating cards. A card can complete several patterns and is counted once for each.", st["s"]), Spacer(1, 3)]
    story.append(tbl([["Pattern", "Cards", "Completion %", "Prize", "Prizes awarded", "Total awarded", "First call #"]] +
                     [[x[0], x[1], x[2], x[4], x[5], x[6], x[7]] for x in _pattern_rows(r)],
                     [W * 0.25, W * 0.09, W * 0.13, W * 0.13, W * 0.13, W * 0.15, W * 0.12]))
    if r.get("offPatterns"):
        story.append(Paragraph("Switched off (not part of this round): " + esc(", ".join(r["offPatterns"])), st["s"]))
    by_count = _by_completion(r)
    story += [Spacer(1, 8), KeepTogether(bars(f"Cards completing each pattern (of {s['participating']})", [(p["name"], p["completed"]) for p in by_count],
                                              lambda v: f"{v}", GREEN)),
              Spacer(1, 6), KeepTogether(bars("Completion % of participating cards", [(p["name"], p["percent"]) for p in by_count], pct, GREEN))]

    story += [PageBreak(), Paragraph("Prize distribution (one prize per card – the highest)", st["h2"]),
              Paragraph("Pattern statistics and prize awards are different: a card that completed several patterns appears under each of those patterns "
                        "above, but receives only one prize – its highest. Equal prize amounts: the pattern needing more numbers, then the standard pattern order.", st["s"]), Spacer(1, 3)]
    awarded = [p for p in sorted(r["patterns"], key=lambda p: (-(p["value"] or -1), p["order"])) if p["awards"]]
    story.append(tbl([["Prize pattern", "Prize per card", "Cards awarded", "Total"]] + [[p["name"], peso(p["value"]), p["awards"], peso(p["awardTotal"])] for p in awarded] +
                     [["TOTAL", "", s["prizesAwarded"], peso(s["totalPrize"])]], [W * 0.4, W * 0.2, W * 0.2, W * 0.2]))
    story += [Spacer(1, 8), KeepTogether(bars("Prize money awarded by pattern", [(p["name"], p["awardTotal"] or 0) for p in awarded], peso, GOLD))]
    story += [Paragraph("Winning cards", st["h2"])]
    aw = sorted(r["awards"], key=lambda a: (-(a["value"] or -1), int(a["serial"])))
    story.append(tbl([["Card #", "Card ID", "Prize pattern", "Prize", "Completed on call #"]] +
                     [[a["label"], a["cardId"], a["name"], peso(a["value"]), a["atCall"]] for a in aw] or [["—", "", "No winning cards", "", ""]],
                     [W * 0.13, W * 0.2, W * 0.32, W * 0.17, W * 0.18]))
    if r.get("recorded"):
        story += [Paragraph("Prizes recorded during the game", st["h2"]),
                  tbl([["Player", "Recorded", "Card #", "Computed for that card", "Agreement"]] +
                      [[x["player"], f"{x['patternName']} – {x['prizeName']}", x["label"] or "", x["expected"], x["status"]] for x in r["recorded"]],
                      [W * 0.2, W * 0.27, W * 0.1, W * 0.27, W * 0.16])]
    story += [Paragraph("Validation", st["h2"]), tbl([["Check", "Result", "Details"]] + [[c["name"], c["status"], c["detail"]] for c in r["checks"]],
                                                    [W * 0.24, W * 0.1, W * 0.66])]
    story += [Paragraph("Called numbers (in order)", st["h2"]),
              Paragraph(esc("  ".join(f"#{i + 1} {ball(n)}" for i, n in enumerate(r["called"]))), st["c"]), Spacer(1, 8),
              Paragraph("Every figure in this report is computed from the generated card data and the called-number record, and recomputed by a second, "
                        "independent program. Card numbers trace every result back to the printed cards.", st["s"])]

    def footer(canv, doc):
        canv.saveState()
        canv.setFont(F, 7)
        canv.setFillColor(MUTE)
        canv.drawString(15 * mm, 9 * mm, f"PHASES CHRISTMAS APP · Bingo Blackout results · {ev.get('roundLabel') or ''} · {r['status']}")
        canv.drawRightString(A4[0] - 15 * mm, 9 * mm, f"Page {doc.page}")
        canv.restoreState()

    doc = SimpleDocTemplate(path, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm, bottomMargin=16 * mm,
                            title="PHASES Bingo Blackout results", author="PHASES CHRISTMAS APP")
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
