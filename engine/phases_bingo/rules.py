"""Bingo game rules: grid format and number ranges."""
from __future__ import annotations

from dataclasses import dataclass, asdict, fields
from math import comb

GAME_75 = "75-ball"
GAME_90 = "90-ball"
GAME_CUSTOM = "custom"

GAME_LABELS = {
    GAME_75: "75-ball Bingo (5 × 5, B-I-N-G-O, free centre)",
    GAME_90: "90-ball Bingo (3 × 9, 15 numbers, 5 per row)",
    GAME_CUSTOM: "Custom grid",
}

MAX_ROWS = 10
MAX_COLS = 10
MAX_NUMBER = 999


@dataclass
class GameRules:
    game_type: str = GAME_75
    rows: int = 5
    cols: int = 5
    min_number: int = 1
    max_number: int = 75
    # True: every column draws from its own sub-range (like B=1-15, I=16-30 ...)
    column_ranges: bool = True
    # Centre cell is a FREE space (only for odd-sized, fully filled grids)
    free_center: bool = True
    # 0 = every cell holds a number. >0 = exactly this many numbers per row,
    # the remaining cells are blank (90-ball style).
    numbers_per_row: int = 0
    # Sort numbers top-to-bottom inside each column (only with column ranges)
    sort_columns: bool = True
    # Letters shown above the columns, e.g. "BINGO". Empty = no letter row.
    header_letters: str = "BINGO"

    # ------------------------------------------------------------------ presets
    @classmethod
    def preset(cls, game_type: str) -> "GameRules":
        if game_type == GAME_90:
            return cls(game_type=GAME_90, rows=3, cols=9, min_number=1, max_number=90,
                       column_ranges=True, free_center=False, numbers_per_row=5,
                       sort_columns=True, header_letters="")
        if game_type == GAME_CUSTOM:
            r = cls()
            r.game_type = GAME_CUSTOM
            return r
        return cls()

    # ------------------------------------------------------------ serialising
    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict | None) -> "GameRules":
        data = data or {}
        known = {f.name for f in fields(cls)}
        clean = {k: v for k, v in data.items() if k in known}
        r = cls(**clean)
        r.rows = int(r.rows)
        r.cols = int(r.cols)
        r.min_number = int(r.min_number)
        r.max_number = int(r.max_number)
        r.numbers_per_row = int(r.numbers_per_row)
        r.column_ranges = bool(r.column_ranges)
        r.free_center = bool(r.free_center)
        r.sort_columns = bool(r.sort_columns)
        r.header_letters = str(r.header_letters or "")
        return r

    # ------------------------------------------------------------- derived info
    @property
    def is_sparse(self) -> bool:
        return self.numbers_per_row > 0

    @property
    def has_free_cell(self) -> bool:
        return (self.free_center and not self.is_sparse and self.rows % 2 == 1
                and self.cols % 2 == 1)

    @property
    def free_cell(self) -> tuple[int, int] | None:
        if self.has_free_cell:
            return (self.rows // 2, self.cols // 2)
        return None

    @property
    def numbers_per_card(self) -> int:
        if self.is_sparse:
            return self.rows * self.numbers_per_row
        return self.rows * self.cols - (1 if self.has_free_cell else 0)

    def letters(self) -> list[str]:
        """Column header letters, or [] when no letter row is shown."""
        text = self.header_letters.strip()
        if not text:
            return []
        if len(text) == self.cols:
            return list(text)
        parts = text.split()
        if len(parts) == self.cols:
            return parts
        return []

    def column_range_list(self) -> list[tuple[int, int]]:
        """Inclusive (low, high) number range for each column."""
        if self.game_type == GAME_90 and self.cols == 9 and self.min_number == 1 \
                and self.max_number == 90:
            ranges = [(1, 9)]
            for c in range(1, 8):
                ranges.append((c * 10, c * 10 + 9))
            ranges.append((80, 90))
            return ranges
        if not self.column_ranges:
            return [(self.min_number, self.max_number)] * self.cols
        total = self.max_number - self.min_number + 1
        base, extra = divmod(total, self.cols)
        ranges = []
        low = self.min_number
        for c in range(self.cols):
            size = base + (1 if c < extra else 0)
            ranges.append((low, low + size - 1))
            low += size
        return ranges

    def column_of_number(self, n: int) -> int | None:
        for idx, (lo, hi) in enumerate(self.column_range_list()):
            if lo <= n <= hi:
                return idx
        return None

    # -------------------------------------------------------------- validation
    def validate(self) -> list[str]:
        """Return a list of human readable problems (empty when rules are valid)."""
        errors: list[str] = []
        if not 1 <= self.rows <= MAX_ROWS:
            errors.append(f"Rows must be between 1 and {MAX_ROWS}.")
        if not 1 <= self.cols <= MAX_COLS:
            errors.append(f"Columns must be between 1 and {MAX_COLS}.")
        if self.min_number < 1:
            errors.append("The lowest number must be 1 or higher.")
        if self.max_number > MAX_NUMBER:
            errors.append(f"The highest number cannot exceed {MAX_NUMBER}.")
        if self.max_number < self.min_number:
            errors.append("The highest number must be greater than the lowest number.")
        if self.numbers_per_row < 0 or self.numbers_per_row > self.cols:
            errors.append("Numbers per row must be between 0 (all cells) and the number of columns.")
        if errors:
            return errors

        total_range = self.max_number - self.min_number + 1
        if total_range < self.numbers_per_card:
            errors.append(
                f"The range {self.min_number}–{self.max_number} has only {total_range} numbers, "
                f"but each card needs {self.numbers_per_card} different numbers.")
            return errors

        if self.column_ranges or self.game_type == GAME_90:
            for idx, (lo, hi) in enumerate(self.column_range_list()):
                size = hi - lo + 1
                needed = self.cells_needed_in_column(idx)
                if size < needed:
                    errors.append(
                        f"Column {idx + 1} range {lo}–{hi} has {size} numbers but needs at least "
                        f"{needed}. Increase the number range or turn off column ranges.")
            if self.is_sparse and self.rows * self.numbers_per_row < self.cols:
                errors.append("With column ranges every column needs at least one number: "
                              "rows × numbers-per-row must be at least the number of columns.")
        return errors

    def cells_needed_in_column(self, col: int) -> int:
        """Minimum numbers a column must be able to supply."""
        if self.is_sparse:
            return 1
        n = self.rows
        fc = self.free_cell
        if fc and fc[1] == col:
            n -= 1
        return n

    def capacity(self) -> int:
        """Number of different number combinations the rules allow.

        Exact for fully filled grids; for sparse (90-ball style) grids this is a
        safe lower bound based on one fixed column layout."""
        if self.validate():
            return 0
        if not (self.column_ranges or self.game_type == GAME_90):
            return comb(self.max_number - self.min_number + 1, self.numbers_per_card)
        ranges = self.column_range_list()
        if not self.is_sparse:
            total = 1
            for idx, (lo, hi) in enumerate(ranges):
                total *= comb(hi - lo + 1, self.cells_needed_in_column(idx))
            return total
        # sparse: spread numbers over columns as evenly as possible
        count = self.rows * self.numbers_per_row
        per_col = [1] * self.cols
        remaining = count - self.cols
        c = 0
        guard = 0
        while remaining > 0 and guard < 10000:
            if per_col[c] < min(self.rows, ranges[c][1] - ranges[c][0] + 1):
                per_col[c] += 1
                remaining -= 1
            c = (c + 1) % self.cols
            guard += 1
        total = 1
        for (lo, hi), k in zip(ranges, per_col):
            total *= comb(hi - lo + 1, k)
        return total

    def describe(self) -> str:
        parts = [f"{self.rows} × {self.cols} grid", f"numbers {self.min_number}–{self.max_number}"]
        if self.is_sparse:
            parts.append(f"{self.numbers_per_row} numbers per row")
        if self.has_free_cell:
            parts.append("free centre")
        if self.column_ranges or self.game_type == GAME_90:
            parts.append("column ranges")
        return ", ".join(parts) + f" ({self.numbers_per_card} numbers per card)"
