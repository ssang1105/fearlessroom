"""SYNTHETIC test fixtures. Nothing here comes from GRID: teams, players and champions are invented
("Team North", "Ash", "Champ07"...) so the suite runs offline without the licensed corpus."""

from __future__ import annotations

import random

ROLES = ("TOP", "JNG", "MID", "BOT", "SUP")
CHAMPIONS = [f"Champ{i:02d}" for i in range(80)]
TEAMS = {
    "t1": ("Team North", ["n_top", "n_jng", "n_mid", "n_bot", "n_sup"]),
    "t2": ("Team South", ["s_top", "s_jng", "s_mid", "s_bot", "s_sup"]),
    "t3": ("Team East", ["e_top", "e_jng", "e_mid", "e_bot", "e_sup"]),
}
FP_ORDER = "B B B B B B P P P P P P B B B B P P P P".split()
WHO = "F S F S F S F S S F F S S F S F S F F S".split()


def _role_pool(role: str) -> list[str]:
    i = ROLES.index(role)
    return CHAMPIONS[i * 16 : (i + 1) * 16]


def make_series(n_series: int = 18, seed: int = 7) -> list[dict]:
    """Bo3 series that obey Fearless. Players strongly prefer the first champions of their role pool."""
    rng = random.Random(seed)
    pairs = [("t1", "t2"), ("t1", "t3"), ("t2", "t3")]
    out = []
    for s in range(n_series):
        a, b = pairs[s % 3]
        month = 1 + s // 3
        locked: set[str] = set()
        games = []
        wins = {a: 0, b: 0}
        for n in (1, 2, 3):
            if max(wins.values()) == 2:
                break
            blue, red = (a, b) if n % 2 else (b, a)
            used: set[str] = set()
            picks = {"blue": {}, "red": {}}
            draft = []
            for step, (kind, who) in enumerate(zip(FP_ORDER, WHO, strict=True), 1):
                side = "blue" if who == "F" else "red"
                if kind == "P":
                    role = next(r for r in ROLES if r not in picks[side])
                    options = [c for c in _role_pool(role) if c not in used and c not in locked]
                    champ = options[0] if rng.random() < 0.7 else rng.choice(options[:4])
                    picks[side][role] = champ
                else:
                    options = [c for c in CHAMPIONS if c not in used and c not in locked]
                    champ = rng.choice(options[:30])
                used.add(champ)
                draft.append([step, "pick" if kind == "P" else "ban", side, champ])
            blue_won = rng.random() < (0.65 if blue == "t1" else 0.45)
            winner = blue if blue_won else red
            wins[winner] += 1
            teams = {}
            for side, tid in (("blue", blue), ("red", red)):
                name, players = TEAMS[tid]
                nw = 25000 + (1500 if tid == winner else -1500) + rng.randint(-500, 500)
                teams[side] = {
                    "team_id": tid,
                    "name": name,
                    "won": tid == winner,
                    "picks": [d[3] for d in draft if d[1] == "pick" and d[2] == side],
                    "bans": [d[3] for d in draft if d[1] == "ban" and d[2] == side],
                    "networth15": nw,
                    "players": [
                        {
                            "player_id": pid,
                            "name": pid.title(),
                            "role": r,
                            "champion": picks[side][r],
                            "networth15": nw // 5,
                        }
                        for pid, r in zip(players, ROLES, strict=True)
                    ],
                }
            locked |= {d[3] for d in draft if d[1] == "pick"}
            games.append(
                {
                    "game_id": f"g{s}-{n}",
                    "game_number": n,
                    "patch": "1.1",
                    "started_at": f"2025-{month:02d}-{10 + n:02d}T10:00:00Z",
                    "duration_s": 1800.0,
                    "first_pick_side": "blue",
                    "winner_side": "blue" if blue_won else "red",
                    "draft": draft,
                    "teams": teams,
                    "macro": {
                        "first_blood": {"t": 200, "side": "blue", "region": "top"},
                        "skirmish_2m30_4m30": {"blue:top": 1},
                        "firsts": {
                            "Dragon": {"t": 400, "side": "red"},
                            "VoidGrub": {"t": 360, "side": "blue"},
                        },
                        "by_14m": {"blue:VoidGrub": 3, "red:Dragon": 1, "blue:TurretPlate": 2},
                        "barons": {"blue": 1},
                        "jungle_path": {
                            "blue": [[70, 3000, 8000], [130, 4000, 9000]],
                            "red": [[70, 12000, 6000]],
                        },
                    },
                }
            )
        out.append(
            {
                "series_id": str(9000 + s),
                "event": "Synthetic League 2025",
                "stage": "Regular",
                "scheduled_start": f"2025-{month:02d}-10T09:00:00Z",
                "format": "best-of-3",
                "valid": True,
                "sessions": 1,
                "session_used": 1,
                "dropped_sessions": [],
                "games": games,
            }
        )
    return out


# ---------------------------------------------------------------- synthetic GRID-style envelopes


def env(seq: int, *events: dict) -> dict:
    return {
        "id": f"env{seq}",
        "occurredAt": "2025-01-01T00:00:00Z",
        "seriesId": "1",
        "sequenceNumber": seq,
        "events": list(events),
    }


def full_state(games: list[dict], valid: bool = True) -> dict:
    return {
        "id": "1",
        "format": "best-of-3",
        "valid": valid,
        "teams": [{"id": "A", "name": "Alpha"}, {"id": "B", "name": "Bravo"}],
        "games": games,
    }


def game_state(
    gid: str, clock: int, finished: bool = False, draft: list | None = None, nw: tuple = (0, 0)
) -> dict:
    return {
        "id": gid,
        "sequenceNumber": 1,
        "finished": finished,
        "titleVersion": {"name": "1.1"},
        "startedAt": "2025-01-01T00:05:00Z",
        "duration": "PT30M",
        "clock": {"currentSeconds": clock},
        "draftActions": draft or [],
        "teams": [
            {
                "id": "A",
                "name": "Alpha",
                "side": "blue",
                "won": finished,
                "netWorth": nw[0],
                "money": 1,
                "players": [],
            },
            {
                "id": "B",
                "name": "Bravo",
                "side": "red",
                "won": False,
                "netWorth": nw[1],
                "money": 1,
                "players": [],
            },
        ],
    }


def ev(etype: str, actor: dict, target: dict, state: dict | None = None, full: bool = False) -> dict:
    return {"type": etype, "actor": actor, "target": target, "seriesState": state, "includesFullState": full}


def team(tid: str) -> dict:
    return {"type": "team", "id": tid, "state": {"id": tid}}


def champ(name: str) -> dict:
    return {"type": "character", "id": f"c-{name}", "state": {"id": f"c-{name}", "name": name}}


def partial(gid: str, clock: int, teams: list | None = None) -> dict:
    g = {"id": gid, "clock": {"currentSeconds": clock}}
    if teams is not None:
        g["teams"] = teams
    return {"id": "1", "games": [g]}
