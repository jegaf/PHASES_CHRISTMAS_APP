"""Local storage: projects (.phbingo), design templates (.phdesign) and settings.

Everything is plain JSON on the local disk. No network access is used.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from dataclasses import dataclass, field, asdict, fields
from datetime import datetime
from pathlib import Path

from . import APP_NAME, APP_VERSION
from .cards import Card
from .design import Design
from .export import PrintSettings, DEFAULT_PDF_NAME
from .rules import GameRules

PROJECT_EXT = ".phbingo"
TEMPLATE_EXT = ".phdesign"
PROJECT_FORMAT = 1


class StorageError(Exception):
    pass


def data_dir() -> Path:
    """%APPDATA%\\PHASES Bingo Generator - the same folder the stand-alone Bingo
    Generator used, so its projects, templates and settings carry over.
    PHASES_BINGO_DATA_DIR overrides it (used by the automated tests)."""
    override = os.environ.get("PHASES_BINGO_DATA_DIR")
    if override:
        d = Path(override)
    else:
        if sys.platform.startswith("win"):
            base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
        else:
            base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
        d = base / APP_NAME
    for sub in ("", "projects", "templates"):
        (d / sub).mkdir(parents=True, exist_ok=True)
    return d


def documents_dir() -> Path:
    docs = Path.home() / "Documents"
    return docs if docs.is_dir() else Path.home()


def _atomic_write_json(path: Path, data) -> None:
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=1, ensure_ascii=False)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except OSError as e:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise StorageError(f"Could not save file:\n{path}\n\n{e.strerror or e}")


def _read_json(path) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        raise StorageError(f"File not found:\n{path}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise StorageError(f"The file is damaged or is not a {APP_NAME} file:\n{path}")
    except OSError as e:
        raise StorageError(f"Could not open file:\n{path}\n\n{e.strerror or e}")


# --------------------------------------------------------------------------
# settings
# --------------------------------------------------------------------------
@dataclass
class AppSettings:
    default_card_count: int = 400
    default_game: str = "75-ball"
    export_folder: str = ""
    autosave: bool = True
    reopen_last_project: bool = True
    last_project: str = ""
    recent_projects: list = field(default_factory=list)
    print_defaults: dict = field(default_factory=lambda: PrintSettings().to_dict())

    @classmethod
    def path(cls) -> Path:
        return data_dir() / "settings.json"

    @classmethod
    def load(cls) -> "AppSettings":
        p = cls.path()
        if not p.exists():
            return cls()
        try:
            d = _read_json(p)
            known = {f.name for f in fields(cls)}
            s = cls(**{k: v for k, v in d.items() if k in known})
            s.default_card_count = max(1, min(400, int(s.default_card_count)))
            return s
        except Exception:
            return cls()   # damaged settings never stop the app from starting

    def save(self) -> None:
        _atomic_write_json(self.path(), asdict(self))

    def add_recent(self, path: str) -> None:
        path = str(path)
        self.recent_projects = [p for p in self.recent_projects if p != path]
        self.recent_projects.insert(0, path)
        self.recent_projects = self.recent_projects[:8]
        self.last_project = path

    def pdf_folder(self) -> str:
        if self.export_folder and os.path.isdir(self.export_folder):
            return self.export_folder
        return str(documents_dir())


# --------------------------------------------------------------------------
# project
# --------------------------------------------------------------------------
def cards_checksum(cards: list[Card]) -> str:
    canon = json.dumps([c.to_dict() for c in cards], separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(canon.encode()).hexdigest()


@dataclass
class Project:
    rules: GameRules = field(default_factory=GameRules)   # rules the cards were made with
    cards: list = field(default_factory=list)
    design: Design = field(default_factory=Design)
    print_settings: PrintSettings = field(default_factory=PrintSettings)
    seed: int = 0
    rejected_duplicates: int = 0
    generated_at: str = ""
    path: str = ""
    integrity_warning: str = ""

    @property
    def name(self) -> str:
        return Path(self.path).stem if self.path else "Untitled project"

    def to_dict(self) -> dict:
        return {
            "format": PROJECT_FORMAT,
            "app": APP_NAME,
            "app_version": APP_VERSION,
            "saved_at": datetime.now().isoformat(timespec="seconds"),
            "generated_at": self.generated_at,
            "seed": self.seed,
            "rejected_duplicates": self.rejected_duplicates,
            "rules": self.rules.to_dict(),
            "card_count": len(self.cards),
            "cards_sha256": cards_checksum(self.cards),
            "cards": [c.to_dict() for c in self.cards],
            "design": self.design.to_dict(),
            "print_settings": self.print_settings.to_dict(),
        }

    def save(self, path: str | None = None) -> None:
        path = path or self.path
        if not path:
            raise StorageError("No file name given.")
        if not path.lower().endswith(PROJECT_EXT):
            path += PROJECT_EXT
        _atomic_write_json(Path(path), self.to_dict())
        self.path = str(path)

    @classmethod
    def load(cls, path: str) -> "Project":
        d = _read_json(path)
        if d.get("app") != APP_NAME or "cards" not in d:
            raise StorageError(f"This is not a {APP_NAME} project file:\n{path}")
        if int(d.get("format", 1)) > PROJECT_FORMAT:
            raise StorageError("This project was made with a newer version of the application.")
        try:
            cards = [Card.from_dict(c) for c in d.get("cards", [])]
            p = cls(rules=GameRules.from_dict(d.get("rules")), cards=cards,
                    design=Design.from_dict(d.get("design")),
                    print_settings=PrintSettings.from_dict(d.get("print_settings")),
                    seed=int(d.get("seed", 0)),
                    rejected_duplicates=int(d.get("rejected_duplicates", 0)),
                    generated_at=str(d.get("generated_at", "")), path=str(path))
        except (KeyError, TypeError, ValueError) as e:
            raise StorageError(f"The project file is damaged and cannot be opened:\n{path}\n\n({e})")
        expected = d.get("cards_sha256")
        if expected and expected != cards_checksum(cards):
            p.integrity_warning = ("The card numbers in this file were changed outside the application "
                                   "(checksum mismatch). Check the validation report before printing.")
        return p


# --------------------------------------------------------------------------
# design templates
# --------------------------------------------------------------------------
def save_template(design: Design, path: str) -> str:
    if not path.lower().endswith(TEMPLATE_EXT):
        path += TEMPLATE_EXT
    _atomic_write_json(Path(path), {"app": APP_NAME, "kind": "design-template",
                                    "format": 1, "design": design.to_dict()})
    return path


def load_template(path: str) -> Design:
    d = _read_json(path)
    if d.get("kind") != "design-template" or "design" not in d:
        raise StorageError(f"This is not a {APP_NAME} design template:\n{path}")
    try:
        return Design.from_dict(d["design"])
    except (TypeError, ValueError) as e:
        raise StorageError(f"The design template is damaged:\n{path}\n\n({e})")
