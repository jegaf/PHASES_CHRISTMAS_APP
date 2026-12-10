"""Font discovery and registration for ReportLab.

Only TrueType fonts are offered so every font is embedded in the PDF.
DejaVu Sans / Serif are bundled with the application and always available;
common Windows fonts (Arial, Calibri, Verdana ...) are added when installed.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

from .design import DEFAULT_FONT


def resource_dir() -> Path:
    """Folder holding bundled assets (works from source and from PyInstaller)."""
    base = getattr(sys, "_MEIPASS", None)
    if base:
        return Path(base) / "phases_bingo" / "assets"
    return Path(__file__).resolve().parent / "assets"


_BUNDLED = {
    "DejaVu Sans": ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
    "DejaVu Serif": ("DejaVuSerif.ttf", "DejaVuSerif-Bold.ttf"),
}

_WINDOWS = {
    "Arial": ("arial.ttf", "arialbd.ttf"),
    "Arial Black": ("ariblk.ttf", "ariblk.ttf"),
    "Calibri": ("calibri.ttf", "calibrib.ttf"),
    "Candara": ("candara.ttf", "candarab.ttf"),
    "Comic Sans MS": ("comic.ttf", "comicbd.ttf"),
    "Consolas": ("consola.ttf", "consolab.ttf"),
    "Constantia": ("constan.ttf", "constanb.ttf"),
    "Corbel": ("corbel.ttf", "corbelb.ttf"),
    "Courier New": ("cour.ttf", "courbd.ttf"),
    "Georgia": ("georgia.ttf", "georgiab.ttf"),
    "Impact": ("impact.ttf", "impact.ttf"),
    "Segoe UI": ("segoeui.ttf", "segoeuib.ttf"),
    "Tahoma": ("tahoma.ttf", "tahomabd.ttf"),
    "Times New Roman": ("times.ttf", "timesbd.ttf"),
    "Trebuchet MS": ("trebuc.ttf", "trebucbd.ttf"),
    "Verdana": ("verdana.ttf", "verdanab.ttf"),
}

_LINUX = {
    "Liberation Sans": ("liberation/LiberationSans-Regular.ttf", "liberation/LiberationSans-Bold.ttf"),
    "Liberation Serif": ("liberation/LiberationSerif-Regular.ttf", "liberation/LiberationSerif-Bold.ttf"),
    "Liberation Mono": ("liberation/LiberationMono-Regular.ttf", "liberation/LiberationMono-Bold.ttf"),
}

_families: dict[str, tuple[str, str]] | None = None
_registered: set[str] = set()


def _find_case_insensitive(folder: Path, name: str) -> Path | None:
    p = folder / name
    if p.exists():
        return p
    try:
        lower = name.lower()
        for entry in folder.iterdir():
            if entry.name.lower() == lower:
                return entry
    except OSError:
        pass
    return None


def available_families() -> dict[str, tuple[str, str]]:
    """family name -> (regular path, bold path)."""
    global _families
    if _families is not None:
        return _families
    fams: dict[str, tuple[str, str]] = {}
    fdir = resource_dir() / "fonts"
    for fam, (reg, bold) in _BUNDLED.items():
        r, b = fdir / reg, fdir / bold
        if r.exists():
            fams[fam] = (str(r), str(b if b.exists() else r))
    win_dirs = [Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"]
    local = os.environ.get("LOCALAPPDATA")
    if local:
        win_dirs.append(Path(local) / "Microsoft" / "Windows" / "Fonts")
    for fam, (reg, bold) in _WINDOWS.items():
        for d in win_dirs:
            if not d.is_dir():
                continue
            r = _find_case_insensitive(d, reg)
            if r:
                b = _find_case_insensitive(d, bold) or r
                fams[fam] = (str(r), str(b))
                break
    lin = Path("/usr/share/fonts/truetype")
    if lin.is_dir():
        for fam, (reg, bold) in _LINUX.items():
            r, b = lin / reg, lin / bold
            if r.exists():
                fams[fam] = (str(r), str(b if b.exists() else r))
    _families = dict(sorted(fams.items(), key=lambda kv: kv[0].lower()))
    return _families


def family_names() -> list[str]:
    return list(available_families().keys())


def rl_font(family: str, bold: bool = False) -> str:
    """Return a registered ReportLab font name for the family (falls back to
    the bundled DejaVu Sans when the family is not installed)."""
    fams = available_families()
    if family not in fams:
        family = DEFAULT_FONT if DEFAULT_FONT in fams else next(iter(fams))
    reg, bold_path = fams[family]
    path = bold_path if bold else reg
    name = f"PHB-{family.replace(' ', '')}{'-Bold' if bold else ''}"
    if name not in _registered:
        try:
            pdfmetrics.registerFont(TTFont(name, path))
        except Exception:
            if family == DEFAULT_FONT:
                raise
            return rl_font(DEFAULT_FONT, bold)
        _registered.add(name)
    return name
