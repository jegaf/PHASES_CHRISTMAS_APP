"""Tests for the engine's command interface (what PHASES CHRISTMAS APP talks to).

Starts engine_server.py as a separate process - exactly how the app runs it -
and drives it through the JSON-lines protocol.
"""
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, "..", "engine_server.py")
FIXTURE_V1 = os.path.join(HERE, "fixtures", "v1_0_sample_project.phbingo")
V100_SEED2026_CHECKSUM = "b24b4edcb8b77b21deb3f5a6d59daff2f08b2eee4969afd70babc5a1279fd837"

try:
    import pypdf
except ImportError:  # pragma: no cover
    pypdf = None


class Engine:
    def __init__(self, data_dir):
        env = dict(os.environ, PHASES_BINGO_DATA_DIR=data_dir, PYTHONIOENCODING="utf-8")
        self.p = subprocess.Popen([sys.executable, ENGINE], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, env=env, text=True, encoding="utf-8", bufsize=1)
        self.n = 0
        self.events = []
        first = json.loads(self.p.stdout.readline())
        assert first["event"] == "ready", first

    def call(self, cmd, **args):
        self.n += 1
        self.p.stdin.write(json.dumps({"id": self.n, "cmd": cmd, "args": args}) + "\n")
        self.p.stdin.flush()
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError("engine stopped: " + self.p.stderr.read())
            msg = json.loads(line)
            if "event" in msg:
                self.events.append(msg)
                continue
            assert msg["id"] == self.n
            return msg

    def ok(self, cmd, **args):
        r = self.call(cmd, **args)
        assert r["ok"], r
        return r["result"]

    def close(self):
        self.p.stdin.close()
        self.p.wait(timeout=20)
        self.p.stdout.close()
        self.p.stderr.close()


class EngineProtocol(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="phases_engine_")
        cls.eng = Engine(os.path.join(cls.tmp, "data"))

    @classmethod
    def tearDownClass(cls):
        cls.eng.close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_hello(self):
        h = self.eng.ok("hello")
        self.assertEqual(h["maxCards"], 400)
        self.assertIn("DejaVu Sans", h["fonts"])
        self.assertIn("Pattern field", h["textPresets"])
        self.assertEqual(h["defaultPdfName"], "PHASES_BINGO_CARDS.pdf")

    def test_02_generate_400_validate_and_render(self):
        e = self.eng
        e.ok("project.new")
        rules = e.ok("hello")["presets"]["75-ball"]
        res = e.ok("cards.generate", rules=rules, count=400)
        st = res["state"]
        self.assertEqual(st["cardCount"], 400)
        self.assertEqual(len(st["cards"]), 400)
        rep = st["report"]
        self.assertEqual((rep["total"], rep["unique"], rep["duplicates"], rep["invalid"]), (400, 400, 0, 0))
        self.assertTrue(rep["ok"] and rep["serialsOk"])
        self.assertEqual([c["serial"] for c in st["cards"]], list(range(1, 401)))
        self.assertEqual(st["cards"][0]["label"], "001")
        self.assertTrue(all(c["errors"] == [] for c in st["cards"]))
        self.assertTrue(res["saved"])                                   # autosaved like before
        self.assertTrue(os.path.exists(st["path"]))
        self.assertTrue(any(ev["data"]["task"] == "generate" for ev in e.events if ev["event"] == "progress"))
        # second Generate without 'replace' is refused; regenerate replaces
        r = e.call("cards.generate", rules=rules, count=400)
        self.assertFalse(r["ok"])
        before = [c["grid"] for c in st["cards"]]
        st2 = e.ok("cards.generate", rules=rules, count=400, replace=True)["state"]
        self.assertNotEqual(before, [c["grid"] for c in st2["cards"]])
        # preview PNG
        png = e.ok("render.card", serial=5, width=420)["png"]
        from PIL import Image
        img = Image.open(io.BytesIO(base64.b64decode(png)))
        self.assertEqual(img.size[0], 420)
        self.assertAlmostEqual(img.size[1] / img.size[0], 148.5 / 105, places=2)

    def test_03_design_changes_never_change_numbers(self):
        e = self.eng
        st = e.ok("state")
        grids = [c["grid"] for c in st["cards"]]
        d = st["design"]
        d["header"]["title"] = "CHANGED " * 10
        d["grid"]["cell_w_mm"] = 30
        e.ok("design.set", design=d)
        e.ok("design.fitGrid")
        e.ok("design.reset")
        self.assertEqual([c["grid"] for c in e.ok("state")["cards"]], grids)

    def test_04_free_image_and_pattern(self):
        e = self.eng
        from PIL import Image
        img_path = os.path.join(self.tmp, "logo.png")
        Image.new("RGBA", (120, 80), (255, 0, 0, 255)).save(img_path)
        b64 = e.ok("image.load", path=img_path)["b64"]
        d = e.ok("state", cards=False)["design"]
        self.assertTrue(any(el["text"].startswith("Pattern:") for el in d["text_elements"]))
        d["grid"]["free_image_b64"] = b64
        e.ok("design.set", design=d)
        self.assertEqual(e.ok("state", cards=False)["design"]["grid"]["free_image_b64"], b64)
        bad = os.path.join(self.tmp, "bad.png")
        with open(bad, "w") as fh:
            fh.write("x")
        r = e.call("image.load", path=bad)
        self.assertFalse(r["ok"])
        self.assertIn("PNG or JPG", r["error"])

    @unittest.skipIf(pypdf is None, "pypdf not installed")
    def test_05_export_pdf_and_csv(self):
        e = self.eng
        ps = e.ok("state", cards=False)["print"]
        ps["cards_per_page"] = 4
        lay = e.ok("print.set", print=ps)
        self.assertTrue(lay["layout"]["ok"] and lay["layout"]["exact"])
        self.assertEqual(lay["expectedPages"], 100)
        self.assertTrue(e.ok("render.page", width=300)["png"])
        pdf = os.path.join(self.tmp, "out.pdf")
        r = e.ok("export.pdf", path=pdf)
        self.assertEqual(r["pages"], 100)
        reader = pypdf.PdfReader(pdf)
        self.assertEqual(len(reader.pages), 100)
        self.assertIn("PHASES CHRISTMAS APP", reader.metadata.get("/Creator", ""))
        t = reader.pages[0].extract_text()
        self.assertEqual(t.count("Pattern:"), 4)
        csv_path = e.ok("export.csv", path=os.path.join(self.tmp, "backup"))["path"]
        with open(csv_path, encoding="utf-8-sig") as fh:
            self.assertEqual(len(fh.read().strip().splitlines()), 401)
        # impossible layout is reported, not crashed
        ps["margin_mm"] = 70
        self.assertFalse(e.ok("print.set", print=ps)["layout"]["ok"])
        ps["margin_mm"] = 0
        e.ok("print.set", print=ps)

    def test_06_save_open_template(self):
        e = self.eng
        st = e.ok("state")
        path = os.path.join(self.tmp, "event")
        saved = e.ok("project.save", path=path)["path"]
        self.assertTrue(saved.endswith(".phbingo"))
        e.ok("project.new")
        self.assertEqual(e.ok("state", cards=False)["cardCount"], 0)
        st2 = e.ok("project.open", path=saved)["state"]
        self.assertEqual([c["grid"] for c in st2["cards"]], [c["grid"] for c in st["cards"]])
        tpl = e.ok("template.save", path=os.path.join(self.tmp, "design"))["path"]
        self.assertTrue(tpl.endswith(".phdesign"))
        d = e.ok("template.load", path=tpl)["design"]
        self.assertEqual(d["header"]["title"], st["design"]["header"]["title"])
        r = e.call("project.open", path=os.path.join(self.tmp, "missing.phbingo"))
        self.assertFalse(r["ok"])

    def test_07_open_version_1_0_project(self):
        """A project saved by the original stand-alone Bingo Generator 1.0."""
        e = self.eng
        copy = os.path.join(self.tmp, "v1.phbingo")
        shutil.copy(FIXTURE_V1, copy)
        res = e.ok("project.open", path=copy)
        st = res["state"]
        self.assertEqual(res["warnings"], [])
        self.assertEqual(st["cardCount"], 400)
        self.assertTrue(st["report"]["ok"])
        self.assertEqual(st["integrityWarning"], "")
        els = st["design"]["text_elements"]
        self.assertTrue(any(x["text"].startswith("Pattern:") for x in els))   # upgraded
        # the same cards the 1.0 generator produced with seed 2026
        sys.path.insert(0, os.path.join(HERE, ".."))
        from phases_bingo.storage import Project, cards_checksum
        self.assertEqual(cards_checksum(Project.load(copy).cards), V100_SEED2026_CHECKSUM)

    def test_08_bad_input(self):
        e = self.eng
        for count in (0, 401, "abc"):
            r = e.call("cards.generate", rules=e.ok("hello")["presets"]["75-ball"], count=count, replace=True)
            self.assertFalse(r["ok"])
        bad_rules = dict(e.ok("hello")["presets"]["custom"], max_number=10)
        info = e.ok("rules.info", rules=bad_rules)
        self.assertTrue(info["errors"])
        r = e.call("no.such.command")
        self.assertFalse(r["ok"])
        r = e.call("design.set")          # missing argument -> error reply, engine keeps running
        self.assertFalse(r["ok"])
        self.assertTrue(e.ok("hello"))

    def test_09_settings(self):
        e = self.eng
        s = e.ok("settings.set", patch={"defaultCardCount": 250, "autosave": False})["settings"]
        self.assertEqual(s["defaultCardCount"], 250)
        self.assertFalse(s["autosave"])
        s = e.ok("settings.set", patch={"restoreDefaults": True})["settings"]
        self.assertEqual(s["defaultCardCount"], 400)
        self.assertTrue(s["autosave"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
