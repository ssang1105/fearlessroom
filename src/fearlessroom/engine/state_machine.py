"""Bo1/Bo3/Bo5 Fearless draft state machine.

Pro tournament order, 20 steps per game, written for the first-pick team (FP) and the other team (SP):
  ban phase 1   FP SP FP SP FP SP
  pick phase 1  FP SP SP FP FP SP
  ban phase 2   SP FP SP FP
  pick phase 2  SP FP FP SP
The FP team is blue by default. Since 2026 the side-choosing team may take red side and still pick
first ("first selection"); the corpus has 242 such games, so first-pick side is a parameter.

Fearless rule (symmetric): every champion picked by either team in games 1..k-1 is locked for game k
and later. States are immutable; branching a series is just keeping two references.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

ORDER: tuple[tuple[str, str], ...] = (
    ("ban", "FP"), ("ban", "SP"), ("ban", "FP"), ("ban", "SP"), ("ban", "FP"), ("ban", "SP"),
    ("pick", "FP"), ("pick", "SP"), ("pick", "SP"), ("pick", "FP"), ("pick", "FP"), ("pick", "SP"),
    ("ban", "SP"), ("ban", "FP"), ("ban", "SP"), ("ban", "FP"),
    ("pick", "SP"), ("pick", "FP"), ("pick", "FP"), ("pick", "SP"),
)  # fmt: skip
STEPS_PER_GAME = len(ORDER)


class DraftError(ValueError):
    """Illegal action. `code` is machine readable for the API."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Action:
    step: int  # 1..20
    label: str  # e.g. "BB1" (blue ban 1), "RP3" (red pick 3)
    kind: str  # "ban" | "pick"
    side: str  # "blue" | "red"
    champion: str


@dataclass(frozen=True)
class GameDraft:
    game_number: int
    blue_team: str
    red_team: str
    first_pick_side: str = "blue"
    actions: tuple[Action, ...] = ()
    winner_side: str | None = None

    @property
    def complete(self) -> bool:
        return len(self.actions) == STEPS_PER_GAME

    def next_slot(self) -> tuple[int, str, str] | None:
        """(step, kind, side) of the next action, or None when the draft is complete."""
        if self.complete:
            return None
        kind, who = ORDER[len(self.actions)]
        side = self.first_pick_side if who == "FP" else _other(self.first_pick_side)
        return len(self.actions) + 1, kind, side

    def picks(self, side: str | None = None) -> list[str]:
        return [a.champion for a in self.actions if a.kind == "pick" and (side is None or a.side == side)]

    def bans(self, side: str | None = None) -> list[str]:
        return [a.champion for a in self.actions if a.kind == "ban" and (side is None or a.side == side)]

    def team_side(self, team_id: str) -> str:
        return "blue" if team_id == self.blue_team else "red"


@dataclass(frozen=True)
class SeriesState:
    team_a: str
    team_b: str
    best_of: int = 3
    fearless: bool = True
    games: tuple[GameDraft, ...] = field(default_factory=tuple)
    champion_pool: frozenset[str] | None = None  # optional catalog; unknown names are rejected

    @staticmethod
    def start(
        team_a: str,
        team_b: str,
        best_of: int = 3,
        blue_team: str | None = None,
        first_pick_side: str = "blue",
        fearless: bool = True,
        champion_pool: frozenset[str] | None = None,
    ) -> SeriesState:
        if best_of not in (1, 3, 5):
            raise DraftError("bad_format", "best_of must be 1, 3 or 5")
        blue = blue_team or team_a
        red = team_b if blue == team_a else team_a
        game = GameDraft(1, blue, red, first_pick_side)
        return SeriesState(team_a, team_b, best_of, fearless, (game,), champion_pool)

    # ------------------------------------------------------------------ views

    @property
    def current(self) -> GameDraft:
        return self.games[-1]

    def wins(self, team_id: str) -> int:
        return sum(
            1
            for g in self.games
            if g.winner_side and (g.blue_team if g.winner_side == "blue" else g.red_team) == team_id
        )

    @property
    def finished(self) -> bool:
        need = self.best_of // 2 + 1
        return self.wins(self.team_a) >= need or self.wins(self.team_b) >= need

    def locked(self) -> frozenset[str]:
        """Champions locked by Fearless for the current game: every pick of earlier games, both teams."""
        if not self.fearless:
            return frozenset()
        return frozenset(c for g in self.games[:-1] for c in g.picks())

    def unavailable(self) -> frozenset[str]:
        g = self.current
        return self.locked() | frozenset(g.picks()) | frozenset(g.bans())

    def check(self, champion: str) -> str | None:
        """Reason code if `champion` cannot be taken at the next slot, else None."""
        if self.finished:
            return "series_over"
        if self.current.complete:
            return "draft_complete"
        if self.champion_pool is not None and champion not in self.champion_pool:
            return "unknown_champion"
        g = self.current
        if champion in g.picks():
            return "already_picked"
        if champion in g.bans():
            return "already_banned"
        if champion in self.locked():
            return "fearless_locked"
        return None

    # ------------------------------------------------------------------ transitions

    def apply(self, champion: str) -> SeriesState:
        reason = self.check(champion)
        if reason:
            raise DraftError(reason, f"{champion!r} rejected: {reason}")
        step, kind, side = self.current.next_slot()
        n = sum(1 for a in self.current.actions if a.kind == kind and a.side == side) + 1
        action = Action(step, f"{side[0].upper()}{kind[0].upper()}{n}", kind, side, champion)
        game = replace(self.current, actions=self.current.actions + (action,))
        return replace(self, games=self.games[:-1] + (game,))

    def undo(self) -> SeriesState:
        if not self.current.actions:
            raise DraftError("nothing_to_undo", "current game has no actions")
        game = replace(self.current, actions=self.current.actions[:-1])
        return replace(self, games=self.games[:-1] + (game,))

    def finish_game(
        self, winner_team: str, next_blue_team: str | None = None, next_first_pick_side: str = "blue"
    ) -> SeriesState:
        g = self.current
        if not g.complete:
            raise DraftError("draft_incomplete", "finish the 20-step draft before recording a result")
        if winner_team not in (g.blue_team, g.red_team):
            raise DraftError("unknown_team", f"{winner_team!r} is not playing this game")
        done = replace(g, winner_side=g.team_side(winner_team))
        state = replace(self, games=self.games[:-1] + (done,))
        if state.finished:
            return state
        loser = g.red_team if done.winner_side == "blue" else g.blue_team
        blue = next_blue_team or loser  # default: the loser takes blue side
        red = self.team_b if blue == self.team_a else self.team_a
        nxt = GameDraft(g.game_number + 1, blue, red, next_first_pick_side)
        return replace(state, games=state.games + (nxt,))


def _other(side: str) -> str:
    return "red" if side == "blue" else "blue"


@dataclass
class Workspace:
    """Named Plan A / Plan B branches over one series."""

    branches: dict[str, SeriesState]

    def fork(self, source: str, name: str) -> SeriesState:
        if source not in self.branches:
            raise DraftError("unknown_branch", f"no branch {source!r}")
        if name in self.branches:
            raise DraftError("branch_exists", f"branch {name!r} already exists")
        self.branches[name] = self.branches[source]
        return self.branches[name]
