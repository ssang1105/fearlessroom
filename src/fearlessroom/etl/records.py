"""Turn parsed feed sessions into compact per-game records (one worker call per series file)."""

from __future__ import annotations

from collections import Counter
from pathlib import Path

from .parser import GameTimeline, Session, parse_feed
from .roles import player_signals, region
from .zstd_stream import iter_envelopes

OBJECTIVE_DEADLINE = 840  # 14:00
SKIRMISH_WINDOW = (150, 270)  # 2:30 - 4:30
PATH_WINDOW = (60, 240)  # 1:00 - 4:00 jungle pathing
DRAGON_KINDS = {"CloudDrake", "HextechDrake", "MountainDrake", "OceanDrake", "InfernalDrake", "ChemtechDrake"}


def process_series(row: dict, data_dir: str) -> dict:
    sessions = parse_feed(iter_envelopes(Path(data_dir) / row["file"]))
    return build_series(row, sessions)


def build_series(row: dict, sessions: list[Session]) -> dict:
    stats = {
        "sessions": len(sessions),
        "rollbacks": Counter(),
        "unmatched_rollbacks": Counter(),
        "draft_event_vs_state_mismatch": 0,
        "games_missing_gold15": 0,
        "invalid_games": 0,
        "dropped_sessions": [],
    }
    for s in sessions:
        stats["rollbacks"].update(s.rollbacks)
        stats["unmatched_rollbacks"].update(s.unmatched_rollbacks)
    valid_sessions = [s for s in sessions if s.valid and _finished_games(s)]
    chosen = valid_sessions[-1] if valid_sessions else None
    for s in sessions:
        if s is not chosen:
            stats["dropped_sessions"].append({"session": s.index, "valid": s.valid})
            if not s.valid:
                stats["invalid_games"] += len((s.final_state or {}).get("games") or ())
    series = {
        "series_id": row["series_id"],
        "event": row["event"],
        "stage": row["stage"],
        "scheduled_start": row["scheduled_start"],
        "valid": chosen is not None,
        "sessions": len(sessions),
        "session_used": chosen.index if chosen else None,
        "dropped_sessions": stats["dropped_sessions"],
        "format": (chosen.final_state or {}).get("format") if chosen else None,
        "games": [],
    }
    if chosen is None:
        return {"series": series, "stats": stats}
    for game in _finished_games(chosen):
        tl = chosen.games.get(str(game["id"])) or GameTimeline(str(game["id"]))
        record = _game_record(game, tl, stats)
        if record:
            series["games"].append(record)
    series["games"].sort(key=lambda g: g["game_number"])
    return {"series": series, "stats": stats}


def _finished_games(s: Session) -> list[dict]:
    games = (s.final_state or {}).get("games") or ()
    return [g for g in games if g.get("finished") and any(t.get("won") for t in g.get("teams") or ())]


def _game_record(game: dict, tl: GameTimeline, stats: dict) -> dict | None:
    teams = game.get("teams") or []
    if len(teams) != 2:
        return None
    side_of = {str(t["id"]): t.get("side") for t in teams}
    draft = _draft(game, tl, side_of, stats)
    early_items = tl.early_items()
    snap = tl.snapshot15 or {}
    if not snap:
        stats["games_missing_gold15"] += 1
    out_teams = {}
    for t in teams:
        tid = str(t["id"])
        players = []
        for p in t.get("players") or ():
            champ = (p.get("character") or {}).get("name")
            if not champ or p.get("participationStatus", "active") != "active":
                continue
            pid = str(p["id"])
            minions = sum(
                u.get("count", 0) for u in p.get("unitKills") or () if u.get("unitName") == "minion"
            )
            players.append(
                {
                    "player_id": pid,
                    "name": (p.get("name") or "").strip(),
                    "champion": champ.strip(),
                    "networth15": snap.get(pid),
                    "signals": player_signals(early_items.get(pid, []), tl.positions.get(pid, []), minions),
                }
            )
        out_teams[t.get("side")] = {
            "team_id": tid,
            "name": (t.get("name") or "").strip(),
            "won": bool(t.get("won")),
            "picks": [d[3] for d in draft if d[1] == "pick" and d[2] == t.get("side")],
            "bans": [d[3] for d in draft if d[1] == "ban" and d[2] == t.get("side")],
            "networth15": snap.get(tid),
            "players": players,
        }
    if set(out_teams) != {"blue", "red"}:
        return None
    first_pick = next((d[2] for d in draft if d[1] == "pick"), None)
    return {
        "game_id": str(game["id"]),
        "game_number": int(game.get("sequenceNumber") or 0),
        "patch": ((game.get("titleVersion") or {}).get("name") or "").strip(),
        "started_at": game.get("startedAt"),
        "duration_s": _iso_seconds(game.get("duration")),
        "winner_side": "blue" if out_teams["blue"]["won"] else "red",
        "first_pick_side": first_pick,
        "draft": draft,
        "teams": out_teams,
        "macro": _macro(tl, side_of),
    }


def _draft(game: dict, tl: GameTimeline, side_of: dict, stats: dict) -> list[list]:
    """Draft as [seq, 'ban'|'pick', side, champion]. Event replay (with rollbacks) is cross-checked
    against the final state's `draftActions`; the final state wins when they disagree."""
    from_events = [
        ["pick" if e.type == "team-picked-character" else "ban", side_of.get(e.actor_id), e.target_name]
        for e in tl.draft()
    ]
    actions = sorted(game.get("draftActions") or (), key=lambda a: a.get("sequenceNumber", 0))
    from_state = [
        [
            a.get("type"),
            side_of.get(str((a.get("drafter") or {}).get("id"))),
            ((a.get("draftable") or {}).get("name") or "").strip(),
        ]
        for a in actions
    ]
    if from_state and from_events != from_state:
        stats["draft_event_vs_state_mismatch"] += 1
    chosen = from_state or from_events
    return [[i + 1, *a] for i, a in enumerate(chosen)]


def _macro(tl: GameTimeline, side_of: dict) -> dict:
    def side(team_id: str) -> str | None:
        return side_of.get(team_id)

    kills = sorted(tl.kills)
    first_blood = None
    if kills:
        t, killer, _victim, x, y = kills[0]
        first_blood = {"t": t, "side": side(killer), "region": region(x, y) if x is not None else None}
    skirmish = Counter()
    for t, killer, _victim, x, y in kills:
        if SKIRMISH_WINDOW[0] <= t <= SKIRMISH_WINDOW[1] and x is not None:
            skirmish[f"{side(killer)}:{region(x, y)}"] += 1
    objectives = sorted(tl.objectives)
    by14 = Counter()
    firsts: dict[str, dict] = {}
    for t, kind, team in objectives:
        if kind == "Dragon":
            continue  # patch 16 sends a generic slayDragon next to the specific drake event
        group = "Dragon" if kind in DRAGON_KINDS else kind
        if group not in firsts:
            firsts[group] = {"t": t, "side": side(team)}
        if t <= OBJECTIVE_DEADLINE:
            by14[f"{side(team)}:{group}"] += 1
    barons = Counter(side(team) for _t, kind, team in objectives if kind == "Baron")
    return {
        "first_blood": first_blood,
        "skirmish_2m30_4m30": dict(skirmish),
        "firsts": firsts,
        "by_14m": dict(by14),
        "barons": dict(barons),
        "jungle_path": {},  # filled after role inference (needs to know who the jungler is)
        "positions_1m_4m": {
            pid: [(t, round(x), round(y)) for t, x, y in pts if PATH_WINDOW[0] <= t <= PATH_WINDOW[1]]
            for pid, pts in tl.positions.items()
        },
    }


def _iso_seconds(value: str | None) -> float | None:
    if not value or not value.startswith("PT"):
        return None
    total, num = 0.0, ""
    for ch in value[2:]:
        if ch.isdigit() or ch == ".":
            num += ch
        else:
            total += float(num or 0) * {"H": 3600, "M": 60, "S": 1}.get(ch, 0)
            num = ""
    return round(total, 1)
