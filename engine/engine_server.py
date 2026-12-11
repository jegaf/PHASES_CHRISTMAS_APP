"""Bingo Cards engine for PHASES CHRISTMAS APP.

Runs hidden in the background. The Electron app sends one JSON command per line
on stdin and receives one JSON reply per line on stdout:

    -> {"id": 7, "cmd": "cards.generate", "args": {...}}
    <- {"id": 7, "ok": true, "result": {...}}
    <- {"id": 7, "ok": false, "error": "message for the user"}
    <- {"event": "progress", "data": {"task": "generate", "done": 40, "total": 400}}

All card generation, duplicate validation, PDF/CSV export and project storage
is done by the original, tested PHASES Bingo Generator code (phases_bingo/).
"""
from __future__ import annotations

import base64
import copy
import io
import json
import os
import sys
import threading
import traceback
from datetime import datetime
from pathlib import Path

# Make "phases_bingo" importable both from source and from the PyInstaller build.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from phases_bingo import APP_VERSION, MAX_CARDS, MODULE_NAME  # noqa: E402
from phases_bingo.cards import (generate_cards, validate_batch, validate_card, GenerationError,  # noqa: E402
                                format_serial)
from phases_bingo.design import (Design, TEXT_PRESETS, new_text_element, default_design_for,  # noqa: E402
                                 CARD_W_MM, CARD_H_MM)
from phases_bingo.export import (PrintSettings, compute_layout, expected_pages, export_pdf, export_csv,  # noqa: E402
                                 page_preview_pdf, ExportError, DEFAULT_PDF_NAME, PAPERS)
from phases_bingo.fonts import family_names  # noqa: E402
from phases_bingo.images import load_logo_file  # noqa: E402
from phases_bingo.renderer import render_card_pdf, card_id_for  # noqa: E402
from phases_bingo import results as round_results  # noqa: E402
from phases_bingo.rules import GameRules, GAME_LABELS, GAME_75, GAME_90, GAME_CUSTOM  # noqa: E402
from phases_bingo.storage import (AppSettings, Project, StorageError, data_dir, save_template,  # noqa: E402
                                  load_template, PROJECT_EXT, TEMPLATE_EXT)


class UserError(Exception):
    """An error whose message is shown to the user as-is."""


def pdf_to_png_b64(pdf_bytes: bytes, width_px: int) -> str:
    import pypdfium2
    doc = pypdfium2.PdfDocument(pdf_bytes)
    try:
        page = doc[0]
        w_pt = page.get_width()
        scale = max(0.05, min(12.0, width_px / w_pt))
        img = page.render(scale=scale).to_pil()
        buf = io.BytesIO()
        img.save(buf, "PNG", optimize=False, compress_level=1)
        return base64.b64encode(buf.getvalue()).decode("ascii")
    finally:
        doc.close()


def _same_shape(a: GameRules, b: GameRules) -> bool:
    return (a.rows, a.cols, bool(a.letters())) == (b.rows, b.cols, bool(b.letters()))


class Session:
    """Holds the open Bingo card project, like the old main window did."""

    def __init__(self, emit):
        self.emit = emit
        self.settings = AppSettings.load()
        self.project = self._new_project()
        self.report = None
        self.dirty = False

    # ------------------------------------------------------------ helpers
    def _new_project(self) -> Project:
        rules = GameRules.preset(self.settings.default_game)
        p = Project(rules=rules)
        p.design = default_design_for(rules.rows, rules.cols, bool(rules.letters()))
        p.print_settings = PrintSettings.from_dict(self.settings.print_defaults)
        return p

    def _save_settings(self):
        try:
            self.settings.save()
        except StorageError:
            pass

    def _cards_payload(self):
        p = self.project
        total = len(p.cards)
        out = []
        for c in p.cards:
            out.append({"serial": c.serial, "label": format_serial(c.serial, total), "grid": c.grid,
                        "numbers": c.numbers(), "fingerprint": c.fingerprint(),
                        "cardId": card_id_for(p.design, c, total),
                        "errors": validate_card(c.grid, p.rules)})
        return out

    def _report_payload(self):
        r = self.report
        if r is None:
            return None
        return {"total": r.total, "unique": r.unique, "duplicates": r.duplicates, "invalid": r.invalid,
                "serialsOk": r.serials_ok, "ok": r.ok, "problems": r.problems, "lines": r.summary_lines()}

    def _layout_payload(self):
        try:
            lay = compute_layout(self.project.print_settings)
            ps = self.project.print_settings
            return {"ok": True, "cardW": round(lay.card_w_mm, 2), "cardH": round(lay.card_h_mm, 2),
                    "exact": abs(lay.card_w_mm - CARD_W_MM) < 1e-6 and abs(lay.card_h_mm - CARD_H_MM) < 1e-6,
                    "scale": lay.scale, "paper": ps.paper, "paperLabel": PAPERS[ps.paper][0],
                    "pageW": round(lay.page_w_mm, 1), "pageH": round(lay.page_h_mm, 1),
                    "margin": lay.margin_mm, "spacing": lay.spacing_mm,
                    "cols": 2 if ps.cards_per_page == 4 else 1}
        except ExportError as e:
            return {"ok": False, "error": str(e)}

    def state(self, include_cards=True):
        p = self.project
        st = {
            "name": p.name, "path": p.path, "dirty": self.dirty,
            "rules": p.rules.to_dict(), "rulesInfo": self.rules_info(p.rules.to_dict()),
            "design": p.design.to_dict(), "print": p.print_settings.to_dict(),
            "layout": self._layout_payload(),
            "expectedPages": expected_pages(len(p.cards), p.print_settings.cards_per_page),
            "cardCount": len(p.cards), "seed": p.seed, "rejected": p.rejected_duplicates,
            "generatedAt": p.generated_at, "report": self._report_payload(),
            "integrityWarning": p.integrity_warning,
            "settings": self._settings_payload(),
        }
        if include_cards:
            st["cards"] = self._cards_payload()
        return st

    def _settings_payload(self):
        s = self.settings
        return {"defaultCardCount": s.default_card_count, "defaultGame": s.default_game,
                "exportFolder": s.export_folder, "pdfFolder": s.pdf_folder(), "autosave": s.autosave,
                "reopenLastProject": s.reopen_last_project, "lastProject": s.last_project,
                "recentProjects": [r for r in s.recent_projects if os.path.exists(r)],
                "dataDir": str(data_dir()), "projectsDir": str(data_dir() / "projects"),
                "templatesDir": str(data_dir() / "templates")}

    def _mark_dirty(self):
        self.dirty = True

    def _autosave(self):
        """Save the project after generating cards (the Bingo Generator's autosave)."""
        if not self.settings.autosave:
            return False
        p = self.project
        if not p.path:
            stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
            p.path = str(data_dir() / "projects" / f"PHASES_Bingo_{stamp}{PROJECT_EXT}")
        self._save_to(p.path)
        return True

    def _save_to(self, path):
        try:
            self.project.save(path)
        except StorageError as e:
            raise UserError(str(e))
        self.dirty = False
        self.settings.add_recent(self.project.path)
        self._save_settings()

    # ------------------------------------------------------------ commands
    def hello(self, _):
        return {"version": APP_VERSION, "module": MODULE_NAME, "maxCards": MAX_CARDS,
                "fonts": family_names(), "textPresets": list(TEXT_PRESETS.keys()),
                "games": [{"key": k, "label": GAME_LABELS[k]} for k in (GAME_75, GAME_90, GAME_CUSTOM)],
                "presets": {k: GameRules.preset(k).to_dict() for k in (GAME_75, GAME_90, GAME_CUSTOM)},
                "cardSizeMm": [CARD_W_MM, CARD_H_MM], "defaultPdfName": DEFAULT_PDF_NAME,
                "papers": [{"key": k, "label": v[0], "w": v[1], "h": v[2]} for k, v in PAPERS.items()],
                "projectExt": PROJECT_EXT, "templateExt": TEMPLATE_EXT}

    def get_state(self, a):
        return self.state(include_cards=a.get("cards", True))

    def startup(self, _):
        """Reopen the last project, like the Bingo Generator did on start-up."""
        msg = None
        s = self.settings
        if s.reopen_last_project and s.last_project and os.path.exists(s.last_project):
            try:
                self._open(s.last_project)
            except UserError as e:
                msg = "The last Bingo card project could not be reopened: " + str(e)
        return {"state": self.state(), "message": msg}

    def rules_info(self, rules_dict):
        r = GameRules.from_dict(rules_dict)
        errs = r.validate()
        info = {"errors": errs, "numbersPerCard": r.numbers_per_card if not errs else None,
                "describe": r.describe() if not errs else "", "hasFree": r.has_free_cell,
                "letters": r.letters(), "lettersIgnored": bool(r.header_letters.strip()) and not r.letters()}
        if not errs:
            cap = r.capacity()
            info["capacity"] = f"{cap:,}" if cap < 10 ** 12 else "more than a trillion"
            info["capacityNum"] = cap if cap < 10 ** 15 else 10 ** 15
        return info

    def set_rules(self, a):
        """Pending rules typed on the Generate screen. Applied to the project only
        while it has no cards (existing cards are never changed)."""
        new = GameRules.from_dict(a["rules"])
        p = self.project
        if not p.cards:
            if not _same_shape(p.rules, new):
                p.design.fit_grid_to_rules(new.rows, new.cols, bool(new.letters()) and p.design.grid.show_letters)
            p.rules = new
            self._mark_dirty()
        return {"rulesInfo": self.rules_info(new.to_dict()),
                "differsFromCards": bool(p.cards) and new.to_dict() != p.rules.to_dict(),
                "design": p.design.to_dict()}

    def generate(self, a):
        rules = GameRules.from_dict(a["rules"])
        try:
            count = int(a.get("count", 400))
        except (TypeError, ValueError):
            raise UserError("The number of cards must be a whole number.")
        if not 1 <= count <= MAX_CARDS:
            raise UserError(f"The number of cards must be between 1 and {MAX_CARDS}.")
        p = self.project
        if p.cards and not a.get("replace"):
            raise UserError("This project already has cards. Use 'Regenerate All Cards' to replace them.")

        def progress(done, total):
            self.emit("progress", {"task": "generate", "done": done, "total": total})

        try:
            cards, seed, rejected = generate_cards(rules, count, progress=progress)
        except GenerationError as e:
            raise UserError(str(e))
        if not _same_shape(p.rules, rules):
            p.design.fit_grid_to_rules(rules.rows, rules.cols, bool(rules.letters()) and p.design.grid.show_letters)
        p.rules = GameRules.from_dict(rules.to_dict())
        p.cards, p.seed, p.rejected_duplicates = cards, seed, rejected
        p.generated_at = datetime.now().isoformat(timespec="seconds")
        p.integrity_warning = ""
        self.report = validate_batch(cards, p.rules)
        self._mark_dirty()
        saved = False
        try:
            saved = self._autosave()
        except UserError as e:
            return {"state": self.state(), "warning": "Auto-save failed: " + str(e)}
        return {"state": self.state(), "saved": saved}

    def validate(self, _):
        p = self.project
        self.report = validate_batch(p.cards, p.rules)
        return {"report": self._report_payload()}

    def set_design(self, a):
        """Appearance only: the card numbers are never touched."""
        self.project.design = Design.from_dict(a["design"])
        self._mark_dirty()
        return {"ok": True}

    def reset_design(self, _):
        r = self.project.rules
        self.project.design = default_design_for(r.rows, r.cols, bool(r.letters()))
        self._mark_dirty()
        return {"design": self.project.design.to_dict()}

    def fit_grid(self, a):
        d = Design.from_dict(a.get("design") or self.project.design.to_dict())
        r = self.project.rules
        d.fit_grid_to_rules(r.rows, r.cols, bool(r.letters()) and d.grid.show_letters)
        self.project.design = d
        self._mark_dirty()
        return {"design": d.to_dict()}

    def new_element(self, a):
        return {"element": new_text_element(a.get("kind", "Custom text")).to_dict()}

    def load_image(self, a):
        try:
            return {"b64": load_logo_file(a["path"])}
        except ValueError as e:
            raise UserError(str(e))
        except OSError as e:
            raise UserError(f"The image could not be opened:\n{e}")

    def render_card(self, a):
        p = self.project
        design = Design.from_dict(a["design"]) if a.get("design") else p.design
        card = None
        serial = a.get("serial")
        if p.cards and serial:
            idx = max(1, min(int(serial), len(p.cards))) - 1
            card = p.cards[idx]
        data, info = render_card_pdf(design, p.rules, card, max(1, len(p.cards)))
        warnings = list(info.warnings)
        if not p.cards:
            warnings.insert(0, "Showing a sample card - generate cards to preview real numbers.")
        return {"png": pdf_to_png_b64(data, int(a.get("width", 600))), "warnings": warnings,
                "sample": not p.cards}

    def set_print(self, a):
        self.project.print_settings = PrintSettings.from_dict(a["print"])
        self._mark_dirty()
        return {"layout": self._layout_payload(),
                "expectedPages": expected_pages(len(self.project.cards),
                                                self.project.print_settings.cards_per_page)}

    def render_page(self, a):
        p = self.project
        if not p.cards:
            return {"png": None}
        try:
            data = page_preview_pdf(p.cards, p.rules, p.design, p.print_settings)
        except ExportError as e:
            return {"png": None, "error": str(e)}
        return {"png": pdf_to_png_b64(data, int(a.get("width", 500)))}

    def export_pdf(self, a):
        p = self.project
        self.report = validate_batch(p.cards, p.rules)
        if not self.report.ok:
            raise UserError("Export refused: the cards did not pass validation, so the PDF was not created.\n\n"
                            + "\n".join(self.report.summary_lines()))
        path = a["path"]

        def progress(done, total):
            self.emit("progress", {"task": "export", "done": done, "total": total})

        try:
            pages = export_pdf(path, p.cards, p.rules, p.design, p.print_settings, progress)
        except ExportError as e:
            raise UserError(str(e))
        if not path.lower().endswith(".pdf"):
            path += ".pdf"
        self.settings.export_folder = os.path.dirname(path)
        self._save_settings()
        return {"pages": pages, "path": path, "cards": len(p.cards), "report": self._report_payload()}

    def export_csv(self, a):
        p = self.project
        path = a["path"]
        if not path.lower().endswith(".csv"):
            path += ".csv"
        try:
            export_csv(path, p.cards, p.rules, p.design)
        except ExportError as e:
            raise UserError(str(e))
        except OSError as e:
            raise UserError(f"Could not write the file:\n{e}")
        return {"path": path, "cards": len(p.cards)}

    def new_project(self, _):
        self.project = self._new_project()
        self.report = None
        self.dirty = False
        return {"state": self.state()}

    def _open(self, path):
        try:
            proj = Project.load(path)
        except StorageError as e:
            raise UserError(str(e))
        self.project = proj
        self.report = validate_batch(proj.cards, proj.rules) if proj.cards else None
        self.dirty = False
        self.settings.add_recent(proj.path)
        self._save_settings()

    def open_project(self, a):
        self._open(a["path"])
        warnings = []
        if self.project.integrity_warning:
            warnings.append(self.project.integrity_warning)
        if self.report is not None and not self.report.ok:
            warnings.append("The cards in this project did not pass validation:\n" + "\n".join(self.report.summary_lines()))
        return {"state": self.state(), "warnings": warnings}

    def save_project(self, a):
        path = a.get("path") or self.project.path
        if not path:
            stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
            path = str(data_dir() / "projects" / f"PHASES_Bingo_{stamp}{PROJECT_EXT}")
        self._save_to(path)
        return {"path": self.project.path, "name": self.project.name}

    def autosave_if_dirty(self, _):
        """Called by the app (debounced) and before it closes."""
        if not self.dirty or not self.settings.autosave:
            return {"saved": False, "dirty": self.dirty}
        p = self.project
        if not p.path and not p.cards:
            return {"saved": False, "dirty": self.dirty}   # nothing worth a file yet
        self._autosave()
        return {"saved": True, "path": p.path}

    def save_template(self, a):
        try:
            path = save_template(Design.from_dict(a.get("design") or self.project.design.to_dict()), a["path"])
        except StorageError as e:
            raise UserError(str(e))
        return {"path": path}

    def load_template(self, a):
        try:
            self.project.design = load_template(a["path"])
        except StorageError as e:
            raise UserError(str(e))
        self._mark_dirty()
        return {"design": self.project.design.to_dict()}

    def set_settings(self, a):
        s = self.settings
        patch = a.get("patch", {})
        if "defaultCardCount" in patch:
            s.default_card_count = max(1, min(MAX_CARDS, int(patch["defaultCardCount"])))
        if "defaultGame" in patch and patch["defaultGame"] in (GAME_75, GAME_90, GAME_CUSTOM):
            s.default_game = patch["defaultGame"]
        if "exportFolder" in patch:
            s.export_folder = str(patch["exportFolder"] or "")
        if "autosave" in patch:
            s.autosave = bool(patch["autosave"])
        if "reopenLastProject" in patch:
            s.reopen_last_project = bool(patch["reopenLastProject"])
        if patch.get("restoreDefaults"):
            recent, last = s.recent_projects, s.last_project
            self.settings = s = AppSettings(recent_projects=recent, last_project=last)
        self._save_settings()
        return {"settings": self._settings_payload()}

    def selftest(self, a):
        """Same checks as the stand-alone app's --selftest, run inside the engine."""
        out_dir = a.get("dir") or os.path.join(str(data_dir()), "selftest")
        os.makedirs(out_dir, exist_ok=True)
        rules = GameRules()
        cards, _, _ = generate_cards(rules, 400)
        rep = validate_batch(cards, rules)
        png = pdf_to_png_b64(render_card_pdf(Design(), rules, cards[0], 400)[0], 300)
        pages = export_pdf(os.path.join(out_dir, "selftest.pdf"), cards, rules, Design(), PrintSettings())
        export_csv(os.path.join(out_dir, "selftest.csv"), cards, rules, Design())
        ok = rep.ok and pages == 100 and bool(png)
        return {"ok": ok, "lines": rep.summary_lines() + [f"PDF pages: {pages}", "Preview render: OK" if png else "Preview: FAILED"]}

    # ------------------------------------------------------------ Bingo Blackout round results
    @staticmethod
    def _finalize(data, result):
        """Add the independent recomputation (second program) to the app's result and update the status."""
        r = copy.deepcopy(result)
        r["checks"] = [c for c in r.get("checks", []) if c.get("name") != "Independent recomputation"]
        v = round_results.verify(data, r) if r.get("summary") else {"ok": False, "mismatches": [r.get("error") or "no result"], "fingerprint": None}
        if r.get("summary"):
            r["checks"].append({"name": "Independent recomputation", "status": "PASS" if v["ok"] else "FAIL",
                                "detail": f"A second, independent program recomputed all {v.get('checkedCards', 0)} cards, every pattern count, "
                                          "the first Full Blackout and every prize: identical results" if v["ok"]
                                else "Results differ: " + "; ".join(v["mismatches"])})
        r.setdefault("project", {})["fingerprint"] = v.get("fingerprint")
        st = [c["status"] for c in r["checks"]]
        r["status"] = "FAILED" if "FAIL" in st else "WARNING" if "WARN" in st else "PASSED"
        r["ok"] = r["status"] != "FAILED"
        return r

    def results_verify(self, a):
        return self._finalize(a["data"], a["result"])

    def results_export(self, a):
        r = self._finalize(a["data"], a["result"])
        if not r.get("summary"):
            raise UserError("These results could not be computed, so there is nothing to export:\n" + (r.get("error") or ""))
        fmt, path = a["format"], a["path"]
        ext = {"pdf": ".pdf", "xlsx": ".xlsx", "csv": ".csv"}[fmt]
        if not path.lower().endswith(ext):
            path += ext
        try:
            {"pdf": round_results.export_pdf, "xlsx": round_results.export_xlsx, "csv": round_results.export_csv}[fmt](path, r)
        except PermissionError:
            raise UserError(f"Could not write the file (is it open in another program?):\n{path}")
        except OSError as e:
            raise UserError(f"Could not write the file:\n{e}")
        return {"path": path, "status": r["status"]}

    def project_cards(self, _):
        """The open project's cards and rules, for the round results."""
        p = self.project
        total = len(p.cards)
        return {"name": p.name, "path": p.path, "rules": p.rules.to_dict(), "generatedAt": p.generated_at,
                "cards": [{"serial": c.serial, "label": format_serial(c.serial, total), "cardId": card_id_for(p.design, c, total),
                           "grid": c.grid} for c in p.cards]}

    COMMANDS = {
        "hello": hello, "state": get_state, "startup": startup,
        "rules.info": lambda self, a: self.rules_info(a["rules"]), "rules.set": set_rules,
        "cards.generate": generate, "cards.validate": validate,
        "design.set": set_design, "design.reset": reset_design, "design.fitGrid": fit_grid,
        "design.newElement": new_element, "image.load": load_image,
        "render.card": render_card, "render.page": render_page,
        "print.set": set_print, "export.pdf": export_pdf, "export.csv": export_csv,
        "project.new": new_project, "project.open": open_project, "project.save": save_project,
        "project.autosave": autosave_if_dirty,
        "template.save": save_template, "template.load": load_template,
        "settings.set": set_settings, "selftest": selftest,
        "results.verify": results_verify, "results.export": results_export, "results.cards": project_cards,
    }


def serve(stdin=None, stdout=None):
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    lock = threading.Lock()

    def send(obj):
        line = json.dumps(obj, ensure_ascii=True, separators=(",", ":"))
        with lock:
            stdout.write(line + "\n")
            stdout.flush()

    session = Session(lambda ev, data: send({"event": ev, "data": data}))
    send({"event": "ready", "data": {"version": APP_VERSION}})
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            msg = json.loads(line)
            rid = msg.get("id")
            cmd = msg.get("cmd")
            fn = Session.COMMANDS.get(cmd)
            if fn is None:
                raise UserError(f"Unknown command: {cmd}")
            result = fn(session, msg.get("args") or {})
            send({"id": rid, "ok": True, "result": result, "dirty": session.dirty, "path": session.project.path or ""})
        except UserError as e:
            send({"id": rid, "ok": False, "error": str(e), "dirty": session.dirty, "path": session.project.path or ""})
        except Exception as e:  # never let the engine die on one bad command
            sys.stderr.write(traceback.format_exc())
            sys.stderr.flush()
            send({"id": rid, "ok": False, "error": f"Unexpected error in the Bingo Cards engine: {e}"})


def main():
    if "--selftest" in sys.argv:
        i = sys.argv.index("--selftest")
        out = sys.argv[i + 1] if len(sys.argv) > i + 1 else None
        res = Session(lambda *_: None).selftest({"dir": out})
        print("\n".join(res["lines"]))
        print("SELFTEST " + ("PASSED" if res["ok"] else "FAILED"))
        return 0 if res["ok"] else 1
    # UTF-8 pipes regardless of the Windows code page
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    serve()
    return 0


if __name__ == "__main__":
    sys.exit(main())
