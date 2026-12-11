"""Android bridge for the PHASES Bingo Cards engine.

The Windows app runs engine_server.py as a helper process and talks to it with one
JSON line per command. On Android the same engine runs inside the app (Chaquopy):
Java calls start() once and then call(line) for every command, on one background
thread, so commands are handled one at a time exactly as before.

Only two things differ from Windows:
  * the data folder is inside the app (set before the engine is imported);
  * the on-screen preview pictures are made by Android's own PDF renderer,
    because the Windows renderer (pypdfium2) is not available on Android.
"""
import json
import os
import sys
import traceback

_session = None
_native = None


def _pdf_to_png_b64(pdf_bytes, width_px):
    # Java: com.phases.christmasapp.PdfRaster.toPngBase64(byte[] pdf, int widthPx) -> String
    return str(_native.toPngBase64(bytes(pdf_bytes), int(width_px)))


def start(data_dir, export_dir):
    """Prepare the engine. Returns the engine's 'ready' information as JSON."""
    global _session, _native
    os.environ["PHASES_BINGO_DATA_DIR"] = data_dir
    os.environ.setdefault("HOME", data_dir)
    from java import jclass
    _native = jclass("com.phases.christmasapp.PdfRaster")
    emitter = jclass("com.phases.christmasapp.PhasesNativePlugin")

    import engine_server
    engine_server.pdf_to_png_b64 = _pdf_to_png_b64

    def emit(event, data):
        emitter.emitEngineEvent(json.dumps({"event": event, "data": data}, ensure_ascii=True))

    _session = engine_server.Session(emit)
    try:   # default PDF folder on Android: the app's export folder (copies go to Download/PHASES)
        if not _session.settings.export_folder or not os.path.isdir(_session.settings.export_folder):
            _session.settings.export_folder = export_dir
    except Exception:
        pass
    from phases_bingo import APP_VERSION
    return json.dumps({"version": APP_VERSION})


def call(line):
    """One command in, one reply out - the same JSON as engine_server.serve() uses on Windows."""
    import engine_server
    rid = None
    s = _session
    try:
        msg = json.loads(line)
        rid = msg.get("id")
        fn = engine_server.Session.COMMANDS.get(msg.get("cmd"))
        if fn is None:
            raise engine_server.UserError(f"Unknown command: {msg.get('cmd')}")
        result = fn(s, msg.get("args") or {})
        out = {"id": rid, "ok": True, "result": result, "dirty": s.dirty, "path": s.project.path or ""}
    except engine_server.UserError as e:
        out = {"id": rid, "ok": False, "error": str(e), "dirty": s.dirty, "path": s.project.path or ""}
    except Exception as e:   # never let the engine die on one bad command
        sys.stderr.write(traceback.format_exc())
        out = {"id": rid, "ok": False, "error": f"Unexpected error in the Bingo Cards engine: {e}"}
    return json.dumps(out, ensure_ascii=True, separators=(",", ":"))
