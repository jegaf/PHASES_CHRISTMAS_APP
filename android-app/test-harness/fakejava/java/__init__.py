"""Stand-in for Chaquopy's `java` module, used only by the desktop test harness.
PdfRaster -> pypdfium2 (as on Windows); PhasesNativePlugin.emitEngineEvent -> a JSON line on stdout."""
import json
import sys


class _PdfRaster:
    @staticmethod
    def toPngBase64(pdf, width):
        import base64, io
        import pypdfium2
        doc = pypdfium2.PdfDocument(bytes(pdf))
        page = doc[0]
        img = page.render(scale=max(0.05, min(12.0, width / page.get_width()))).to_pil()
        buf = io.BytesIO(); img.save(buf, "PNG")
        return base64.b64encode(buf.getvalue()).decode("ascii")


class _Plugin:
    @staticmethod
    def emitEngineEvent(line):
        sys.stdout.write(json.dumps({"event": json.loads(line)}) + "\n"); sys.stdout.flush()


def jclass(name):
    return {"com.phases.christmasapp.PdfRaster": _PdfRaster,
            "com.phases.christmasapp.PhasesNativePlugin": _Plugin}[name]
