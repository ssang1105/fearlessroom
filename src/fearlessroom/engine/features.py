"""Candidate features for one draft slot, computed over every champion at once (shape F x C).

The same function feeds the live recommender and the backtest, so what is measured is what ships.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from ..corpus import ROLES
from .history import History

PICK_FEATURES = (
    "global_pick",  # how often the pro field picks it
    "team_pick",  # how often this team picks it (EB shrunk to the field)
    "comfort_open",  # comfort of our players in still-open roles, renormalized over what is still available
    "role_fit_open",  # does it fit a role we still need
    "opp_comfort_open",  # denial value: the opponent's remaining comfort on it
    "synergy",  # win-rate lift with our earlier picks
    "counter",  # win-rate lift against the opponent's picks
    "macro_fit",  # our early-game (netWorth@15) profile x the champion's early-game profile
)
BAN_FEATURES = (
    "global_ban",
    "team_ban",  # this team's ban habits
    "banned_against_opp",  # what the field bans when facing this opponent
    "opp_comfort_open",  # target bans: opponent comfort in their open roles (pool squeeze)
    "opp_role_fit_open",
    "global_pick",
    "counter_vs_us",  # how well it plays into our picks
    "macro_fit_opp",
)


@dataclass(frozen=True)
class Slot:
    kind: str  # "pick" | "ban"
    our_team: str
    opp_team: str
    our_players: dict[str, str]  # role -> player_id
    opp_players: dict[str, str]
    our_picks: tuple[str, ...] = ()
    opp_picks: tuple[str, ...] = ()
    used: frozenset[str] = frozenset()  # picked or banned in the current game
    locked: frozenset[str] = frozenset()  # Fearless locks from earlier games
    game_number: int = 1
    season: int = 2026
    extra: dict = field(default_factory=dict)


def assign_pick_roles(h: History, picks: tuple[str, ...], players: dict[str, str]) -> dict[str, str]:
    """Greedy role for each already-picked champion (champion -> role)."""
    share = h.champ_role()
    out: dict[str, str] = {}
    free = list(ROLES)
    for champ in picks:
        i = h.idx.get(champ)
        if i is None or not free:
            continue
        best = max(free, key=lambda r: share[ROLES.index(r), i] * (h.comfort(players.get(r), r)[i] + 1e-4))
        out[champ] = best
        free.remove(best)
    return out


def open_roles(h: History, picks: tuple[str, ...], players: dict[str, str]) -> list[str]:
    taken = set(assign_pick_roles(h, picks, players).values())
    return [r for r in ROLES if r not in taken] or list(ROLES)


def available(h: History, slot: Slot, fearless_aware: bool = True) -> np.ndarray:
    blocked = set(slot.used) | (set(slot.locked) if fearless_aware else set())
    return h.available_mask(blocked)


def squeezed_comfort(h: History, player_id: str | None, role: str, mask: np.ndarray) -> np.ndarray:
    """Comfort renormalized over champions still available: the Pool Squeeze in one line."""
    c = h.comfort(player_id, role) * mask
    total = c.sum()
    return c / total if total > 0 else c


def _comfort_open(h: History, roles: list[str], players: dict[str, str], mask: np.ndarray) -> np.ndarray:
    return np.mean([squeezed_comfort(h, players.get(r), r, mask) for r in roles], axis=0)


def slot_features(h: History, slot: Slot, mask: np.ndarray) -> np.ndarray:
    eps = 1e-5
    our_open = open_roles(h, slot.our_picks, slot.our_players)
    opp_open = open_roles(h, slot.opp_picks, slot.opp_players)
    share = h.champ_role()
    our_idx = [h.idx[c] for c in slot.our_picks if c in h.idx]
    opp_idx = [h.idx[c] for c in slot.opp_picks if c in h.idx]
    opp_comfort = np.log(_comfort_open(h, opp_open, slot.opp_players, mask) + eps)
    if slot.kind == "pick":
        rows = [
            np.log(h.global_pick_rate() + 1e-4),
            np.log(h.team_pick_rate(slot.our_team) + 1e-4),
            np.log(_comfort_open(h, our_open, slot.our_players, mask) + eps),
            np.log(share[[ROLES.index(r) for r in our_open]].sum(axis=0) + 1e-3),
            opp_comfort,
            h.synergy(our_idx),
            h.counter(opp_idx),
            h.team_early(slot.our_team) * h.champ_early(),
        ]
    else:
        rows = [
            np.log(h.global_ban_rate() + 1e-4),
            np.log(h.team_ban_rate(slot.our_team) + 1e-4),
            np.log(h.banned_against_rate(slot.opp_team) + 1e-4),
            opp_comfort,
            np.log(share[[ROLES.index(r) for r in opp_open]].sum(axis=0) + 1e-3),
            np.log(h.global_pick_rate() + 1e-4),
            h.counter(our_idx),
            h.team_early(slot.opp_team) * h.champ_early(),
        ]
    return np.asarray(rows, dtype=np.float32)


def feature_names(kind: str) -> tuple[str, ...]:
    return PICK_FEATURES if kind == "pick" else BAN_FEATURES
