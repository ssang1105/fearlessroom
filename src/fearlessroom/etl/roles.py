"""Role inference. GRID LoL feeds carry no role field and `players[]` order is not role order.

Three signals, combined per team-game by scoring all 120 player-to-role permutations:
  (a) starting items bought before 2:30 (jungle companion pet, support World Atlas),
  (b) 2:00-6:00 positions: side lane vs the mid diagonal vs jungle, minion share, and how close each
      laner stays to the support. The AD carry lanes with the support wherever the duo goes, so
      support proximity separates BOT from TOP even in lane swaps (common on 2025 patch 15), where
      the duo plays top lane and the top laner plays bot,
  (c) the player's corpus-wide primary role (only in the final pass; the spotcheck runs without it).
"""

from __future__ import annotations

import math
import statistics
from bisect import bisect_left
from itertools import permutations

ROLES = ("TOP", "JNG", "MID", "BOT", "SUP")
JUNGLE_ITEMS = {"Gustwalker Hatchling", "Mosstomper Seedling", "Scorchclaw Pup"}
SUPPORT_ITEMS = {"World Atlas", "Runic Compass", "Bounty of Worlds"}
LANE_WINDOW = (120, 360)  # 2:00 - 6:00
PAIR_MAX_DT = 10  # seconds between two players' position samples to compare them
PROXIMITY_CAP = 8000.0  # beyond this the two players are simply in different lanes


def region(x: float, y: float) -> str:
    """Summoner's Rift region for a position (blue base bottom-left, red base top-right)."""
    if x + y < 5200 or x + y > 24400:
        return "base"
    if (x < 2600 and y > 4400) or (y > 12400 and x < 10600):
        return "top"
    if (y < 2600 and x > 4400) or (x > 12400 and y < 10600):
        return "bot"
    if abs(y - x) < 1600:
        return "mid"
    return "jungle"


def player_signals(items: list[str], positions: list[tuple[int, float, float]], minions: int) -> dict:
    counts = {"top": 0, "mid": 0, "bot": 0, "jungle": 0}
    track = []
    for t, x, y in positions:
        if LANE_WINDOW[0] <= t <= LANE_WINDOW[1]:
            r = region(x, y)
            if r in counts:
                counts[r] += 1
                track.append((t, x, y))
    total = sum(counts.values())
    return {
        "jungle_item": any(i in JUNGLE_ITEMS for i in items),
        "support_item": any(i in SUPPORT_ITEMS for i in items),
        "lane": {k: (v / total if total else 0.0) for k, v in counts.items()},
        "lane_samples": total,
        "track": sorted(track),
        "minions": minions,
    }


def median_distance(a: list[tuple[int, float, float]], b: list[tuple[int, float, float]]) -> float | None:
    """Median distance between two players over moments both were sampled (within PAIR_MAX_DT)."""
    dists = []
    for one, other in ((a, b), (b, a)):
        times = [t for t, _, _ in other]
        for t, x, y in one:
            i = bisect_left(times, t)
            near = [
                other[j] for j in (i - 1, i) if 0 <= j < len(other) and abs(other[j][0] - t) <= PAIR_MAX_DT
            ]
            if near:
                dists.append(min(math.dist((x, y), (ox, oy)) for _, ox, oy in near))
    return statistics.median(dists) if dists else None


def _score(sig: dict, role: str, minion_share: float, prior: dict[str, float] | None) -> float:
    lane = sig["lane"]
    has_lane = sig["lane_samples"] > 0

    def lane_log(key: str) -> float:
        return math.log(lane[key] + 0.05) if has_lane else 0.0

    def side_lane_log() -> float:
        return math.log(lane["top"] + lane["bot"] + 0.05) if has_lane else 0.0

    # TOP vs BOT is decided by support proximity (in assign_roles); which side lane a player stood in
    # only nudges the choice when the support was never sampled near the laners.
    jungle_item, support_item = sig["jungle_item"], sig["support_item"]
    score = {
        "TOP": 3 * side_lane_log() + lane_log("top") - 8 * jungle_item - 8 * support_item,
        "JNG": 8 * jungle_item + lane_log("jungle") - 8 * support_item,
        "MID": 3 * lane_log("mid") - 8 * jungle_item - 8 * support_item,
        "BOT": 3 * side_lane_log() + lane_log("bot") + 3 * minion_share - 8 * jungle_item - 8 * support_item,
        "SUP": 8 * support_item + 3 * side_lane_log() - 3 * minion_share - 8 * jungle_item,
    }[role]
    if prior:
        score += 2.0 * math.log(prior.get(role, 0.0) + 0.02)
    return score


def assign_roles(
    signals: list[dict], priors: list[dict[str, float] | None] | None = None
) -> tuple[list[str], float]:
    """Return the best role per player (same order as `signals`) and the score margin to the runner-up."""
    if len(signals) != 5:
        return [], 0.0
    top_minions = max((s["minions"] for s in signals), default=0) or 1
    shares = [s["minions"] / top_minions for s in signals]
    priors = priors or [None] * 5
    table = [[_score(s, r, sh, pr) for r in ROLES] for s, sh, pr in zip(signals, shares, priors, strict=True)]
    near = {
        (i, j): median_distance(signals[i].get("track", []), signals[j].get("track", []))
        for i in range(5)
        for j in range(5)
        if i != j
    }
    bot, sup = ROLES.index("BOT"), ROLES.index("SUP")

    def total(perm: tuple[int, ...]) -> float:
        score = sum(table[p][r] for p, r in enumerate(perm))
        d = near[(perm.index(bot), perm.index(sup))]
        if d is not None:  # 1 point per 1000 units between the AD carry and the support
            score -= min(d, PROXIMITY_CAP) / 1000
        return score

    best: list[tuple[float, tuple[int, ...]]] = sorted(
        ((total(perm), perm) for perm in permutations(range(5))), reverse=True
    )[:2]
    roles = [ROLES[r] for r in best[0][1]]
    return roles, best[0][0] - best[1][0]
