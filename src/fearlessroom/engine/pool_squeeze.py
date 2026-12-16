"""Pool Squeeze and Pinch-Pick.

Pool Squeeze: how much of each player's comfort pool (EB-shrunk pick distribution) is still open
after Fearless locks and the current game's picks/bans.

Pinch-Pick (asymmetric attrition): picking a champion now locks it for both teams for every later
game of the series. Its value is the comfort mass it removes from the opponent minus what it removes
from us, times the games that can still be played after this one. A ban only bites this game.
"""

from __future__ import annotations

from ..corpus import LOW_SAMPLE_N, ROLES
from .history import History


def role_pool(h: History, player_id: str | None, role: str, unavailable: set[str], top: int = 6) -> dict:
    comfort = h.comfort(player_id, role)
    mask = h.available_mask(unavailable)
    remaining = float((comfort * mask).sum() / max(comfort.sum(), 1e-9))
    order = comfort.argsort()[::-1][:top]
    raw = h.player_raw.get(player_id) if player_id else None
    champs = []
    for i in order:
        name = h.champions[i]
        n = int(raw[i]) if raw is not None else 0
        champs.append(
            {
                "champion": name,
                "comfort": round(float(comfort[i]), 4),
                "n": n,
                "status": "open" if mask[i] else "locked_or_used",
                "low_sample": n < LOW_SAMPLE_N,
            }
        )
    return {
        "player_id": player_id,
        "role": role,
        "remaining_pool_pct": round(100 * remaining, 1),
        "top_comfort": champs,
    }


def squeeze_report(h: History, players: dict[str, str], unavailable: set[str]) -> dict:
    roles = {r: role_pool(h, players.get(r), r, unavailable) for r in ROLES}
    tightest = min(roles.values(), key=lambda x: x["remaining_pool_pct"])
    return {
        "roles": roles,
        "tightest_role": tightest["role"],
        "tightest_remaining_pct": tightest["remaining_pool_pct"],
    }


def pinch_scores(
    h: History,
    champions: list[str],
    our_players: dict[str, str],
    opp_players: dict[str, str],
    unavailable: set[str],
    games_left_after_this: int,
) -> dict[str, dict]:
    """Per candidate: comfort mass (percentage points of a role pool) it removes from each side."""
    mask = h.available_mask(unavailable)

    def open_shares(players: dict[str, str]) -> dict[str, object]:
        out = {}
        for r in ROLES:
            c = h.comfort(players.get(r), r) * mask
            total = float(c.sum())
            out[r] = c / total if total > 0 else c
        return out

    ours, theirs = open_shares(our_players), open_shares(opp_players)

    def loss(shares: dict[str, object], i: int) -> tuple[float, str]:
        role = max(ROLES, key=lambda r: shares[r][i])
        return float(shares[role][i]), role

    out = {}
    for champ in champions:
        i = h.idx.get(champ)
        if i is None:
            continue
        opp_loss, opp_role = loss(theirs, i)
        our_loss, our_role = loss(ours, i)
        out[champ] = {
            "opp_pool_loss_pp": round(100 * opp_loss, 1),
            "opp_role_hit": opp_role,
            "our_pool_loss_pp": round(100 * our_loss, 1),
            "our_role_hit": our_role,
            "asymmetric_attrition_pp": round(100 * (opp_loss - our_loss), 1),
            "pinch_score": round(100 * (opp_loss - our_loss) * games_left_after_this, 1),
            "games_left_after_this": games_left_after_this,
        }
    return out
