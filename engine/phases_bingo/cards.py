"""Card model, card generation engine and duplicate / validity checking.

Duplicate prevention
--------------------
Every card is converted into a *signature*: the sorted list of the numbers on
the card, e.g. ``"3,7,12,...,74"``.  Because Blackout is won when every number
on a card has been called, two cards holding the same set of numbers would win
at exactly the same moment even if the numbers were arranged differently.  The
signature therefore compares the number *combination*, which is stricter than
comparing the arrangement: two cards with the same signature are rejected even
when their layouts differ.

During generation each signature is stored in a ``set``; a candidate card whose
signature is already in the set is discarded and a new card is drawn.  Before
any export the whole batch is re-checked from scratch by
:func:`validate_batch`, which is independent of the generator.
"""
from __future__ import annotations

import hashlib
import random
import secrets
from dataclasses import dataclass, field
from typing import Callable, Optional

from .rules import GameRules, GAME_90

FREE = 0      # value stored for the FREE centre cell
BLANK = None  # value stored for an empty cell (90-ball style cards)

Grid = list[list[Optional[int]]]


class GenerationError(Exception):
    """Raised when cards cannot be generated with the requested settings."""


class GenerationCancelled(Exception):
    pass


@dataclass
class Card:
    serial: int
    grid: Grid

    def numbers(self) -> list[int]:
        return [v for row in self.grid for v in row if v not in (FREE, BLANK)]

    def signature(self) -> str:
        return card_signature(self.grid)

    def fingerprint(self) -> str:
        """Short, human friendly hash of the signature (shown in the app)."""
        return hashlib.sha256(self.signature().encode()).hexdigest()[:12].upper()

    def to_dict(self) -> dict:
        return {"serial": self.serial, "grid": [list(r) for r in self.grid]}

    @classmethod
    def from_dict(cls, d: dict) -> "Card":
        grid = []
        for row in d["grid"]:
            grid.append([None if v is None else int(v) for v in row])
        return cls(serial=int(d["serial"]), grid=grid)


def card_signature(grid: Grid) -> str:
    """Standardised signature: sorted numbers of the card joined by commas."""
    nums = sorted(v for row in grid for v in row if v not in (FREE, BLANK))
    return ",".join(str(n) for n in nums)


def serial_width(total: int) -> int:
    return max(3, len(str(max(total, 1))))


def format_serial(serial: int, total: int) -> str:
    return str(serial).zfill(serial_width(total))


# --------------------------------------------------------------------------
# single card generation
# --------------------------------------------------------------------------
def _sparse_mask(rules: GameRules, rng: random.Random) -> list[list[bool]]:
    """Choose which cells hold numbers: exactly ``numbers_per_row`` per row and,
    with column ranges, at least one per column and never more than the
    column's range can supply."""
    ranges = rules.column_range_list()
    use_ranges = rules.column_ranges or rules.game_type == GAME_90
    for _ in range(5000):
        mask = [[False] * rules.cols for _ in range(rules.rows)]
        for r in range(rules.rows):
            for c in rng.sample(range(rules.cols), rules.numbers_per_row):
                mask[r][c] = True
        if not use_ranges:
            return mask
        ok = True
        for c in range(rules.cols):
            count = sum(mask[r][c] for r in range(rules.rows))
            size = ranges[c][1] - ranges[c][0] + 1
            if count == 0 or count > size:
                ok = False
                break
        if ok:
            return mask
    raise GenerationError("Could not find a valid layout of numbers for these rules. "
                          "Try more numbers per row or fewer columns.")


def generate_grid(rules: GameRules, rng: random.Random) -> Grid:
    rows, cols = rules.rows, rules.cols
    grid: Grid = [[BLANK] * cols for _ in range(rows)]
    if rules.is_sparse:
        mask = _sparse_mask(rules, rng)
    else:
        mask = [[True] * cols for _ in range(rows)]
        fc = rules.free_cell
        if fc:
            mask[fc[0]][fc[1]] = False
            grid[fc[0]][fc[1]] = FREE

    if rules.column_ranges or rules.game_type == GAME_90:
        for c, (lo, hi) in enumerate(rules.column_range_list()):
            cells = [r for r in range(rows) if mask[r][c]]
            values = rng.sample(range(lo, hi + 1), len(cells))
            if rules.sort_columns:
                values.sort()
            for r, v in zip(cells, values):
                grid[r][c] = v
    else:
        cells = [(r, c) for r in range(rows) for c in range(cols) if mask[r][c]]
        values = rng.sample(range(rules.min_number, rules.max_number + 1), len(cells))
        for (r, c), v in zip(cells, values):
            grid[r][c] = v
    return grid


# --------------------------------------------------------------------------
# batch generation
# --------------------------------------------------------------------------
def generate_cards(rules: GameRules, count: int, seed: int | None = None,
                   progress: Callable[[int, int], bool | None] | None = None) -> tuple[list[Card], int, int]:
    """Generate ``count`` unique cards.

    Returns ``(cards, seed, rejected)`` where ``rejected`` is the number of
    candidate cards that were discarded because their signature already
    existed.  ``progress(done, total)`` may return ``False`` to cancel.
    """
    errors = rules.validate()
    if errors:
        raise GenerationError("The game rules are not valid:\n• " + "\n• ".join(errors))
    if count < 1:
        raise GenerationError("The number of cards must be at least 1.")
    capacity = rules.capacity()
    if count > capacity:
        raise GenerationError(
            f"These rules only allow {capacity} different cards, but {count} were requested. "
            "Widen the number range or request fewer cards.")

    if seed is None:
        seed = secrets.randbits(63)
    rng = random.Random(seed)
    seen: set[str] = set()
    cards: list[Card] = []
    rejected = 0
    max_attempts = count * 1000 + 100000
    attempts = 0
    while len(cards) < count:
        attempts += 1
        if attempts > max_attempts:
            raise GenerationError(
                f"Only {len(cards)} unique cards could be generated after {attempts - 1} attempts. "
                "The rules leave too few possible combinations; widen the number range.")
        grid = generate_grid(rules, rng)
        sig = card_signature(grid)
        if sig in seen:            # duplicate -> reject and draw again
            rejected += 1
            continue
        if validate_card(grid, rules):   # should never happen, but never keep a bad card
            rejected += 1
            continue
        seen.add(sig)
        cards.append(Card(serial=len(cards) + 1, grid=grid))
        if progress is not None and (len(cards) % 10 == 0 or len(cards) == count):
            if progress(len(cards), count) is False:
                raise GenerationCancelled()
    return cards, seed, rejected


# --------------------------------------------------------------------------
# validation
# --------------------------------------------------------------------------
def validate_card(grid: Grid, rules: GameRules) -> list[str]:
    """Check one card against the game rules. Returns problems (empty = valid)."""
    errs: list[str] = []
    if len(grid) != rules.rows or any(len(row) != rules.cols for row in grid):
        return [f"grid is not {rules.rows} × {rules.cols}"]
    fc = rules.free_cell
    use_ranges = rules.column_ranges or rules.game_type == GAME_90
    ranges = rules.column_range_list()
    values = []
    for r, row in enumerate(grid):
        for c, v in enumerate(row):
            if fc and (r, c) == fc:
                if v != FREE:
                    errs.append(f"cell R{r + 1}C{c + 1} should be FREE")
                continue
            if v is BLANK:
                if not rules.is_sparse:
                    errs.append(f"cell R{r + 1}C{c + 1} is empty")
                continue
            if not isinstance(v, int) or isinstance(v, bool):
                errs.append(f"cell R{r + 1}C{c + 1} is not a number")
                continue
            if v == FREE:
                errs.append(f"cell R{r + 1}C{c + 1} is FREE but should hold a number")
                continue
            if not rules.min_number <= v <= rules.max_number:
                errs.append(f"{v} is outside {rules.min_number}–{rules.max_number}")
            if use_ranges:
                lo, hi = ranges[c]
                if not lo <= v <= hi:
                    errs.append(f"{v} is in column {c + 1} but belongs in {lo}–{hi}")
            values.append(v)
    if len(values) != len(set(values)):
        errs.append("a number appears more than once on the card")
    if len(values) != rules.numbers_per_card:
        errs.append(f"card has {len(values)} numbers, expected {rules.numbers_per_card}")
    if rules.is_sparse:
        for r, row in enumerate(grid):
            n = sum(1 for v in row if v is not BLANK)
            if n != rules.numbers_per_row:
                errs.append(f"row {r + 1} has {n} numbers, expected {rules.numbers_per_row}")
        if use_ranges:
            for c in range(rules.cols):
                if all(grid[r][c] is BLANK for r in range(rules.rows)):
                    errs.append(f"column {c + 1} has no numbers")
    if use_ranges and rules.sort_columns:
        for c in range(rules.cols):
            col = [grid[r][c] for r in range(rules.rows)
                   if isinstance(grid[r][c], int) and grid[r][c] != FREE]
            if col != sorted(col):
                errs.append(f"column {c + 1} is not in ascending order")
    return errs


@dataclass
class ValidationReport:
    total: int = 0
    unique: int = 0
    duplicates: int = 0
    invalid: int = 0
    serials_ok: bool = True
    problems: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return (self.total > 0 and self.duplicates == 0 and self.invalid == 0
                and self.serials_ok and self.unique == self.total)

    def summary_lines(self) -> list[str]:
        return [
            f"Total cards generated: {self.total}",
            f"Total unique cards: {self.unique}",
            f"Duplicate cards: {self.duplicates}",
            f"Invalid cards: {self.invalid}",
            f"Serial numbers: {'sequential 1–%d' % self.total if self.serials_ok else 'NOT sequential'}",
        ]


def validate_batch(cards: list[Card], rules: GameRules) -> ValidationReport:
    """Independent full check of a batch. Used before every export."""
    rep = ValidationReport(total=len(cards))
    seen: dict[str, int] = {}
    for card in cards:
        errs = validate_card(card.grid, rules)
        if errs:
            rep.invalid += 1
            rep.problems.append(f"Card {format_serial(card.serial, len(cards))}: " + "; ".join(errs))
        sig = card_signature(card.grid)
        if sig in seen:
            rep.duplicates += 1
            rep.problems.append(
                f"Card {format_serial(card.serial, len(cards))} duplicates card "
                f"{format_serial(seen[sig], len(cards))}")
        else:
            seen[sig] = card.serial
    rep.unique = len(seen)
    expected = list(range(1, len(cards) + 1))
    if [c.serial for c in cards] != expected:
        rep.serials_ok = False
        rep.problems.append("Serial numbers are not sequential starting at 1.")
    if not cards:
        rep.problems.append("There are no cards.")
    return rep
