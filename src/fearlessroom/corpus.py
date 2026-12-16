"""Typed, chronological view of the ETL output shared by aggregates, engine, API and backtest."""

from __future__ import annotations

import json
import math
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from .engine.state_machine import ORDER

ROLES = ("TOP", "JNG", "MID", "BOT", "SUP")
SIDES = ("blue", "red")
EB_PRIOR_STRENGTH = 5.0  # pseudo-games: samples with n < 5 lean mostly on the prior
LOW_SAMPLE_N = 5


@dataclass(frozen=True)
class PlayerSlot:
    player_id: str
    name: str
    role: str
    champion: str
    networth15: int | None


@dataclass(frozen=True)
class TeamGame:
    team_id: str
    name: str
    side: str
    won: bool
    picks: tuple[str, ...]
    bans: tuple[str, ...]
    players: tuple[PlayerSlot, ...]
    networth15: int | None

    def player_in(self, role: str) -> PlayerSlot | None:
        return next((p for p in self.players if p.role == role), None)

    @property
    def lineup(self) -> frozenset[str]:
        return frozenset(p.player_id for p in self.players)


@dataclass(frozen=True)
class GameRec:
    series_id: str
    event: str
    stage: str
    scheduled_start: str
    started_at: str
    season: int
    best_of: int
    game_number: int
    game_id: str
    patch: str
    duration_s: float | None
    first_pick_side: str | None
    draft: tuple[tuple[int, str, str, str], ...]  # (seq, 'ban'|'pick', side, champion)
    blue: TeamGame
    red: TeamGame
    macro: dict | None

    def team(self, side: str) -> TeamGame:
        return self.blue if side == "blue" else self.red

    def side_of(self, team_id: str) -> str | None:
        return "blue" if self.blue.team_id == team_id else "red" if self.red.team_id == team_id else None

    @property
    def winner_side(self) -> str:
        return "blue" if self.blue.won else "red"


def best_of(fmt: str | None) -> int:
    try:
        return int((fmt or "best-of-1").rsplit("-", 1)[1])
    except (IndexError, ValueError):
        return 1


def load_games(path: Path) -> list[GameRec]:
    """Load the tracked public `data/aggregates/draft_series.json` or the gitignored per-game
    `data/cache/bench_games.json` (adds GRID game ids, start times and team netWorth@15)."""
    with path.open(encoding="utf-8") as fh:
        payload = json.load(fh)
    if isinstance(payload, dict) and "champions" in payload:
        games = public_games(payload)
    else:
        series_list = payload["series"] if isinstance(payload, dict) else payload
        games = [g for s in series_list if s.get("valid", True) for g in games_of(s)]
    games.sort(key=lambda g: (g.started_at or g.scheduled_start, g.series_id, g.game_number))
    return games


def games_of(s: dict) -> list[GameRec]:
    out = []
    for g in s["games"]:
        teams = {side: _team(g["teams"][side], side) for side in SIDES}
        out.append(
            GameRec(
                series_id=str(s["series_id"]),
                event=s["event"],
                stage=s["stage"],
                scheduled_start=s["scheduled_start"],
                started_at=g.get("started_at") or s["scheduled_start"],
                season=int(s["scheduled_start"][:4]),
                best_of=best_of(s.get("format")),
                game_number=int(g["game_number"]),
                game_id=g["game_id"],
                patch=g.get("patch") or "",
                duration_s=g.get("duration_s"),
                first_pick_side=g.get("first_pick_side"),
                draft=tuple(tuple(d) for d in g["draft"]),
                blue=teams["blue"],
                red=teams["red"],
                macro=g.get("macro"),
            )
        )
    return out


def public_draft(payload: dict, s: dict) -> list[dict]:
    """Decode one series of the public summary into readable games (also used by `/api/series`)."""
    champs = payload["champions"]
    teams = {**payload["teams"], **s.get("team_names", {})}
    players = {**payload["players"], **s.get("player_names", {})}
    out = []
    for g in s["games"]:
        fp = g.get("first_pick_side") or "blue"
        sp = "red" if fp == "blue" else "blue"
        order = g.get("draft_order") or [(k, fp if w == "FP" else sp) for k, w in ORDER]
        draft = [
            (i + 1, k, side, champs[c])
            for i, ((k, side), c) in enumerate(zip(order, g["draft"], strict=False))
        ]
        game = {k: g[k] for k in ("game_number", "patch", "winner_side", "first_pick_side")}
        game["draft"] = draft
        for side in SIDES:
            tid = g[f"{side}_team_id"]
            game[side] = {
                "team_id": tid,
                "name": teams[tid],
                "won": g["winner_side"] == side,
                "picks": [d[3] for d in draft if d[1] == "pick" and d[2] == side],
                "bans": [d[3] for d in draft if d[1] == "ban" and d[2] == side],
                "players": [
                    {"player_id": pid, "name": players[pid], "role": role, "champion": champs[c]}
                    for role, (pid, c) in zip(ROLES, g[f"{side}_lineup"], strict=False)
                ],
            }
        out.append(game)
    return out


def public_games(payload: dict) -> list[GameRec]:
    """Public summary: day-level dates, a synthetic `{series_id}-g{n}` game id, no netWorth."""
    out = []
    for s in payload["series"]:
        day = f"{s['date']}T00:00:00Z"
        for g in public_draft(payload, s):
            out.append(
                GameRec(
                    series_id=str(s["series_id"]),
                    event=s["event"],
                    stage=s["stage"],
                    scheduled_start=day,
                    started_at=day,
                    season=int(s["date"][:4]),
                    best_of=int(s["best_of"]),
                    game_number=int(g["game_number"]),
                    game_id=f"{s['series_id']}-g{g['game_number']}",
                    patch=g.get("patch") or "",
                    duration_s=None,
                    first_pick_side=g.get("first_pick_side"),
                    draft=tuple(g["draft"]),
                    blue=_team(g["blue"], "blue"),
                    red=_team(g["red"], "red"),
                    macro=None,
                )
            )
    return out


def _team(t: dict, side: str) -> TeamGame:
    players = tuple(
        PlayerSlot(p["player_id"], p["name"], p.get("role") or "", p["champion"], p.get("networth15"))
        for p in t["players"]
    )
    return TeamGame(
        team_id=t["team_id"],
        name=t["name"],
        side=side,
        won=bool(t["won"]),
        picks=tuple(t["picks"]),
        bans=tuple(t["bans"]),
        players=players,
        networth15=t.get("networth15"),
    )


# ---------------------------------------------------------------- roster eras


@dataclass(frozen=True)
class Era:
    era_id: str
    team_id: str
    lineup: frozenset[str]
    game_ids: tuple[str, ...]
    series_ids: tuple[str, ...]
    start: str
    end: str
    events: tuple[str, ...]


def roster_eras(games: list[GameRec], min_games: int = 1) -> dict[str, list[Era]]:
    """Split each team's chronological games into eras: a new era starts whenever the five-player
    starting lineup changes. Stats scoped to an era therefore never mix lineups."""
    by_team: dict[str, list[tuple[GameRec, TeamGame]]] = defaultdict(list)
    for g in games:
        for side in SIDES:
            by_team[g.team(side).team_id].append((g, g.team(side)))
    eras: dict[str, list[Era]] = {}
    for team_id, rows in by_team.items():
        runs: list[list[tuple[GameRec, TeamGame]]] = []
        for g, t in rows:
            if runs and runs[-1][-1][1].lineup == t.lineup:
                runs[-1].append((g, t))
            else:
                runs.append([(g, t)])
        team_eras = []
        for i, run in enumerate(runs):
            if len(run) < min_games:
                continue
            events = tuple(dict.fromkeys(g.event for g, _ in run))
            team_eras.append(
                Era(
                    era_id=f"{team_id}-e{i + 1}",
                    team_id=team_id,
                    lineup=run[0][1].lineup,
                    game_ids=tuple(g.game_id for g, _ in run),
                    series_ids=tuple(dict.fromkeys(g.series_id for g, _ in run)),
                    start=run[0][0].started_at,
                    end=run[-1][0].started_at,
                    events=events,
                )
            )
        eras[team_id] = team_eras
    return eras


# ---------------------------------------------------------------- small-sample statistics


def eb_rate(successes: float, n: float, prior_mean: float, strength: float = EB_PRIOR_STRENGTH) -> float:
    """Empirical Bayes (beta prior) shrinkage: with n << strength the estimate stays near the prior."""
    return (successes + strength * prior_mean) / (n + strength)


def eb_interval(
    successes: float, n: float, prior_mean: float, strength: float = EB_PRIOR_STRENGTH
) -> tuple[float, float]:
    p = eb_rate(successes, n, prior_mean, strength)
    half = 1.96 * math.sqrt(p * (1 - p) / (n + strength + 1))
    return max(0.0, p - half), min(1.0, p + half)


def mean_interval(values: list[float]) -> dict:
    n = len(values)
    if n == 0:
        return {"n": 0, "mean": None, "ci95": None}
    mean = sum(values) / n
    if n == 1:
        return {"n": 1, "mean": round(mean, 1), "ci95": None}
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / (n - 1))
    half = 1.96 * sd / math.sqrt(n)
    return {"n": n, "mean": round(mean, 1), "ci95": [round(mean - half, 1), round(mean + half, 1)]}
