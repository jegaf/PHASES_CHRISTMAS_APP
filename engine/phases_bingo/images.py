"""Logo / FREE-space image loading (no GUI dependencies)."""
from __future__ import annotations

import base64
import io

MAX_LOGO_PX = 1200


def load_logo_file(path: str) -> str:
    """Read a PNG/JPG logo, shrink very large images, return base64 PNG/JPEG.

    A JPEG that needs no resizing or rotation is kept byte-for-byte (no
    re-compression), so print quality is preserved."""
    from PIL import Image, ImageOps
    try:
        with open(path, "rb") as fh:
            raw = fh.read()
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Exception:
        raise ValueError("The file could not be read as an image. Please choose a PNG or JPG file.")
    if img.format not in ("PNG", "JPEG", "MPO"):
        raise ValueError(f"Unsupported image format ({img.format}). Please use PNG or JPG.")
    fmt = img.format
    rotated = img.getexif().get(0x0112, 1) not in (None, 1)   # EXIF orientation (phone photos)
    if rotated:
        img = ImageOps.exif_transpose(img)
    if fmt == "JPEG" and not rotated and max(img.size) <= MAX_LOGO_PX and img.mode in ("RGB", "L"):
        return base64.b64encode(raw).decode("ascii")
    if max(img.size) > MAX_LOGO_PX:
        img.thumbnail((MAX_LOGO_PX, MAX_LOGO_PX), Image.LANCZOS)
    out = io.BytesIO()
    if img.mode in ("RGBA", "LA", "P"):
        img.convert("RGBA").save(out, "PNG", optimize=True)
    else:
        img.convert("RGB").save(out, "JPEG", quality=95)
    return base64.b64encode(out.getvalue()).decode("ascii")
