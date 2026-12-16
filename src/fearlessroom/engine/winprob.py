"""Blue-side win probability that updates at every draft step."""

from __future__ import annotations

import math

import numpy as np

from ..corpus import ROLES
from .features import assign_pick_roles
from .history import History

WIN_FEATURES = (
    "intercept",  # side advantage
    "elo_diff",  # team strength (Elo / 400)
    "form_diff",  # EB-shrunk recent win rate, logit scale
    "early_diff",  # EB-shrunk netWorth@15 form, thousands of gold
    "draft_wr_diff",  # sum of champion win-rate logits of the picks so far
    "comfort_diff",  # player comfort lift on the picks so far
    "squeeze_diff",  # share of each roster's comfort pool still open under Fearless locks
)
TEAM_FEATURES = ("intercept", "form_diff")  # baseline_single_game_team


def remaining_pool(h: History, players: dict[str, str], locked: frozenset[str]) -> float:
    """Average over roles of the comfort mass that Fearless locks have not taken away (1.0 = untouched)."""
    if not locked:
        return 1.0
    not_locked = h.available_mask(set(locked)) | ~h.seen
    vals = [float((h.comfort(players.get(r), r) * not_locked).sum()) for r in ROLES]
    return sum(vals) / len(vals)


def _comfort_lift(h: History, picks: tuple[str, ...], players: dict[str, str]) -> float:
    share = h.role_share()
    total = 0.0
    for champ, role in assign_pick_roles(h, picks, players).items():
        i = h.idx[champ]
        r = ROLES.index(role)
        total += math.log((h.comfort(players.get(role), role)[i] + 1e-4) / (share[r, i] + 1e-4))
    return total


def win_features(
    h: History,
    blue_team: str,
    red_team: str,
    blue_players: dict[str, str],
    red_players: dict[str, str],
    blue_picks: tuple[str, ...],
    red_picks: tuple[str, ...],
    locked: frozenset[str],
) -> np.ndarray:
    wl = h.champ_win_logit()

    def draft_strength(picks: tuple[str, ...]) -> float:
        return float(sum(wl[h.idx[c]] for c in picks if c in h.idx))

    return np.array(
        [
            1.0,
            (h.elo[blue_team] - h.elo[red_team]) / 400.0,
            h.team_form_logit(blue_team) - h.team_form_logit(red_team),
            h.team_early(blue_team) - h.team_early(red_team),
            draft_strength(blue_picks) - draft_strength(red_picks),
            _comfort_lift(h, blue_picks, blue_players) - _comfort_lift(h, red_picks, red_players),
            remaining_pool(h, blue_players, locked) - remaining_pool(h, red_players, locked),
        ]
    )
