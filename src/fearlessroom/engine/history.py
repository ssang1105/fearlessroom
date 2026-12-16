"""Walk-forward knowledge base. `ingest` games strictly in time order; every query reflects only
what had happened before the game being scored, so the same object serves the live API and the
chronological backtest without leakage.

Counts are recency weighted: a game played `half_life_days` earlier counts half as much.
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime

import numpy as np

from ..corpus import EB_PRIOR_STRENGTH, ROLES, SIDES, GameRec

EPOCH = datetime(2025, 1, 1)
ELO_K = 24.0


def _cached(method):
    """Memoize a corpus-wide vector until the next `ingest`."""
    name = method.__name__

    def wrapper(self):
        if name not in self._cache:
            self._cache[name] = method(self)
        return self._cache[name]

    return wrapper


def day_of(iso: str) -> float:
    return (
        datetime.fromisoformat(iso.replace("Z", "+00:00")).replace(tzinfo=None) - EPOCH
    ).total_seconds() / 86400


class History:
    def __init__(self, champions: list[str], half_life_days: float = 120.0):
        self.champions = list(champions)
        self.idx = {c: i for i, c in enumerate(self.champions)}
        self.half_life = half_life_days
        c = len(self.champions)
        self.C = c
        self.seen = np.zeros(c, dtype=bool)
        self.g_pick = np.zeros(c)
        self.g_ban = np.zeros(c)
        self.g_games = 0.0
        self.season_pick: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.season_ban: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.season_games: dict[int, float] = defaultdict(float)
        self.role_pick = np.zeros((5, c))
        self.champ_win = np.zeros(c)
        self.champ_n = np.zeros(c)
        self.champ_gd = np.zeros(c)
        self.champ_gd_n = np.zeros(c)
        self.team_pick: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.team_pick_raw: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.team_ban: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.team_banned_against: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.team_games: dict[str, float] = defaultdict(float)
        self.team_games_raw: dict[str, float] = defaultdict(float)
        self.team_wins: dict[str, float] = defaultdict(float)
        self.team_gd: dict[str, float] = defaultdict(float)
        self.team_gd_n: dict[str, float] = defaultdict(float)
        self.elo: dict[str, float] = defaultdict(lambda: 1500.0)
        self.player_pick: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.player_raw: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.player_win_raw: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.player_games: dict[str, float] = defaultdict(float)
        self.player_role: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(5))
        self.pair_n: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.pair_w: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.vs_n: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.vs_w: dict[int, np.ndarray] = defaultdict(lambda: np.zeros(c))
        self.side_n = 0.0
        self.blue_wins = 0.0
        self.games_ingested = 0
        self.last_day = 0.0
        # evidence: most recent series ids per (player|team, champion)
        self.player_champ_series: dict[tuple[str, int], list[tuple[str, str, str]]] = defaultdict(list)
        self.team_champ_series: dict[tuple[str, int], list[tuple[str, str, str]]] = defaultdict(list)
        self.champ_series: dict[int, list[tuple[str, str, str]]] = defaultdict(list)
        self._cache: dict[str, np.ndarray] = {}
        # Final early-game form fitted by `make bench` on per-game netWorth@15 (data/cache/). The live
        # engine reads the tracked public draft summary, which has no netWorth, so it uses these.
        self.early_override: tuple[np.ndarray, dict[str, float]] | None = None

    def set_early_form(self, champions: dict[str, float], teams: dict[str, float]) -> None:
        arr = np.array([champions.get(c, 0.0) for c in self.champions])
        self.early_override = (arr, dict(teams))
        self._cache.clear()

    def early_form(self) -> dict:
        """Snapshot of the current early-game form, stored in model_weights.json by `make bench`."""
        champ = self.champ_early()
        teams = sorted(set(self.team_gd_n) | (set(self.early_override[1]) if self.early_override else set()))
        return {
            "champions": {c: round(float(champ[i]), 5) for i, c in enumerate(self.champions) if champ[i]},
            "teams": {t: round(self.team_early(t), 5) for t in teams},
        }

    # ------------------------------------------------------------------ ingest

    def weight(self, day: float) -> float:
        return 2.0 ** (day / self.half_life)

    def ingest(self, g: GameRec) -> None:
        self._cache.clear()
        day = day_of(g.started_at)
        w = self.weight(day)
        self.last_day = day
        self.games_ingested += 1
        self.g_games += w
        self.season_games[g.season] += 1
        cite = (g.series_id, g.event, g.started_at[:10])
        for _seq, kind, side, champ in g.draft:
            i = self.idx.get(champ)
            if i is None:
                continue
            self.seen[i] = True
            team = g.team(side)
            opp = g.team("red" if side == "blue" else "blue")
            if kind == "ban":
                self.g_ban[i] += w
                self.season_ban[g.season][i] += 1
                self.team_ban[team.team_id][i] += w
                self.team_banned_against[opp.team_id][i] += w
        for side in SIDES:
            t, o = g.team(side), g.team("red" if side == "blue" else "blue")
            self.team_games[t.team_id] += w
            self.team_games_raw[t.team_id] += 1
            self.team_wins[t.team_id] += w * t.won
            if t.networth15 is not None and o.networth15 is not None:
                gd = (t.networth15 - o.networth15) / 1000.0
                self.team_gd[t.team_id] += w * gd
                self.team_gd_n[t.team_id] += w
            else:
                gd = None
            ids = []
            for p in t.players:
                i = self.idx.get(p.champion)
                if i is None:
                    continue
                ids.append(i)
                self.seen[i] = True
                r = ROLES.index(p.role) if p.role in ROLES else None
                self.g_pick[i] += w
                self.season_pick[g.season][i] += 1
                self.team_pick[t.team_id][i] += w
                self.team_pick_raw[t.team_id][i] += 1
                self.champ_win[i] += w * t.won
                self.champ_n[i] += w
                if gd is not None:
                    self.champ_gd[i] += w * gd
                    self.champ_gd_n[i] += w
                if r is not None:
                    self.role_pick[r, i] += w
                    self.player_role[p.player_id][r] += 1
                self.player_pick[p.player_id][i] += w
                self.player_raw[p.player_id][i] += 1
                self.player_win_raw[p.player_id][i] += t.won
                self.player_games[p.player_id] += w
                self.player_champ_series[(p.player_id, i)].append(cite)
                self.team_champ_series[(t.team_id, i)].append(cite)
                self.champ_series[i].append(cite)
            for a in ids:
                for b in ids:
                    if a != b:
                        self.pair_n[a][b] += w
                        self.pair_w[a][b] += w * t.won
            opp_ids = [self.idx[p.champion] for p in o.players if p.champion in self.idx]
            for a in opp_ids:
                for b in ids:
                    self.vs_n[a][b] += w
                    self.vs_w[a][b] += w * t.won
        self.side_n += 1
        self.blue_wins += g.blue.won
        self._update_elo(g)

    def _update_elo(self, g: GameRec) -> None:
        a, b = g.blue.team_id, g.red.team_id
        expected = 1.0 / (1.0 + 10 ** ((self.elo[b] - self.elo[a]) / 400))
        delta = ELO_K * ((1.0 if g.blue.won else 0.0) - expected)
        self.elo[a] += delta
        self.elo[b] -= delta

    # ------------------------------------------------------------------ queries

    def available_mask(self, used: set[str]) -> np.ndarray:
        mask = self.seen.copy()
        for c in used:
            i = self.idx.get(c)
            if i is not None:
                mask[i] = False
        return mask

    @_cached
    def global_pick_rate(self) -> np.ndarray:
        return self.g_pick / max(self.g_games, 1e-9)

    @_cached
    def global_ban_rate(self) -> np.ndarray:
        return self.g_ban / max(self.g_games, 1e-9)

    def season_rate(self, season: int, kind: str) -> np.ndarray:
        games = self.season_games.get(season, 0.0)
        if games < 20:  # early in a season fall back to everything seen so far
            arr = self.g_pick if kind == "pick" else self.g_ban
            return arr / max(self.g_games, 1e-9)
        arr = self.season_pick[season] if kind == "pick" else self.season_ban[season]
        return arr / games

    def team_pick_rate(self, team_id: str) -> np.ndarray:
        prior = self.global_pick_rate()
        return (self.team_pick[team_id] + EB_PRIOR_STRENGTH * prior * self._w()) / (
            self.team_games[team_id] + EB_PRIOR_STRENGTH * self._w()
        )

    def team_ban_rate(self, team_id: str) -> np.ndarray:
        prior = self.global_ban_rate()
        return (self.team_ban[team_id] + EB_PRIOR_STRENGTH * prior * self._w()) / (
            self.team_games[team_id] + EB_PRIOR_STRENGTH * self._w()
        )

    def banned_against_rate(self, team_id: str) -> np.ndarray:
        prior = self.global_ban_rate()
        return (self.team_banned_against[team_id] + EB_PRIOR_STRENGTH * prior * self._w()) / (
            self.team_games[team_id] + EB_PRIOR_STRENGTH * self._w()
        )

    @_cached
    def role_share(self) -> np.ndarray:
        """P(champion | role), shape (5, C)."""
        return (self.role_pick + 1e-3) / (self.role_pick.sum(axis=1, keepdims=True) + 1e-3 * self.C)

    @_cached
    def champ_role(self) -> np.ndarray:
        """P(role | champion), shape (5, C)."""
        return (self.role_pick + 0.05) / (self.role_pick.sum(axis=0, keepdims=True) + 0.25)

    def comfort(self, player_id: str | None, role: str) -> np.ndarray:
        """P(player picks champion), Empirical Bayes shrunk toward the role-wide pick share."""
        r = ROLES.index(role)
        prior = self.role_share()[r]
        if not player_id:
            return prior
        w = self._w()
        return (self.player_pick[player_id] + EB_PRIOR_STRENGTH * prior * w) / (
            self.player_games[player_id] + EB_PRIOR_STRENGTH * w
        )

    @_cached
    def champ_win_logit(self) -> np.ndarray:
        p = (self.champ_win + EB_PRIOR_STRENGTH * 0.5 * self._w()) / (
            self.champ_n + EB_PRIOR_STRENGTH * self._w()
        )
        return np.log(p / (1 - p))

    @_cached
    def champ_early(self) -> np.ndarray:
        """EB-shrunk mean team netWorth diff at 15:00 (thousands) when the champion is on the team."""
        if self.early_override is not None:
            return self.early_override[0]
        return self.champ_gd / (self.champ_gd_n + EB_PRIOR_STRENGTH * self._w())

    def team_early(self, team_id: str) -> float:
        if self.early_override is not None:
            return self.early_override[1].get(team_id, 0.0)
        return self.team_gd[team_id] / (self.team_gd_n[team_id] + EB_PRIOR_STRENGTH * self._w())

    def team_form_logit(self, team_id: str) -> float:
        w = self._w()
        p = (self.team_wins[team_id] + EB_PRIOR_STRENGTH * 0.5 * w) / (
            self.team_games[team_id] + EB_PRIOR_STRENGTH * w
        )
        return math.log(p / (1 - p))

    def blue_rate(self) -> float:
        return (self.blue_wins + EB_PRIOR_STRENGTH * 0.5) / (self.side_n + EB_PRIOR_STRENGTH)

    def synergy(self, ally_idx: list[int]) -> np.ndarray:
        if not ally_idx:
            return np.zeros(self.C)
        w = self._w()
        lifts = [np.log((self.pair_w[a] + 2.5 * w) / (self.pair_n[a] + 5.0 * w) / 0.5) for a in ally_idx]
        return np.mean(lifts, axis=0)

    def counter(self, enemy_idx: list[int]) -> np.ndarray:
        if not enemy_idx:
            return np.zeros(self.C)
        w = self._w()
        lifts = [np.log((self.vs_w[a] + 2.5 * w) / (self.vs_n[a] + 5.0 * w) / 0.5) for a in enemy_idx]
        return np.mean(lifts, axis=0)

    def primary_role(self, player_id: str) -> str | None:
        counts = self.player_role.get(player_id)
        if counts is None or counts.sum() == 0:
            return None
        return ROLES[int(np.argmax(counts))]

    def _w(self) -> float:
        """Weight of a game played 'now' (the latest ingested day): the unit for pseudo-counts."""
        return self.weight(self.last_day)
