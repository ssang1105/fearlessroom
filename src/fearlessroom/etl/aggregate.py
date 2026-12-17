"""Write the license-safe artifacts in `data/aggregates/` (tracked) and `data/cache/` (gitignored).

Tracked: a public pick/ban summary (`draft_series.json`, no GRID game ids, timestamps or telemetry)
and aggregate statistics. Per-game telemetry the backtest needs (team netWorth@15, game ids, start
times) goes to `data/cache/bench_games.json`, which never leaves the machine that ran `make etl`.
"""

from __future__ import annotations

import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path

from ..config import CLOUD9_TEAM_ID
from ..corpus import (
    LOW_SAMPLE_N,
    ROLES,
    SIDES,
    GameRec,
    TeamGame,
    best_of,
    eb_interval,
    eb_rate,
    games_of,
    mean_interval,
    roster_eras,
)
from ..engine.state_machine import ORDER

SCHEMA_VERSION = 1
PUBLIC_SCHEMA_VERSION = 2
MIN_ERA_GAMES = 3
EVIDENCE_IDS = 5  # most recent series ids cited per champion (keeps every tracked aggregate under 1.5 MB)
PATH_BUCKETS = ((60, 90), (90, 120), (120, 150), (150, 180), (180, 210), (210, 240))
ATTRIBUTION = "Data: GRID Esports GmbH (Sky's The Limit 2026 hackathon license). League of Legends is a trademark of Riot Games, Inc."


def write_aggregates(
    series: list[dict],
    stats: dict,
    roles_report: dict,
    etl_seconds: float,
    parse_seconds: float,
    out_dir: Path,
    cache_dir: Path | None = None,
) -> dict:
    """Write the tracked aggregates to `out_dir` and, when `cache_dir` is given, the gitignored
    per-game training records `make bench` needs (`bench_games.json`)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    valid = [s for s in series if s["valid"]]
    games = sorted(
        (g for s in valid for g in games_of(s)),
        key=lambda g: (g.started_at, g.series_id, g.game_number),
    )
    eras = roster_eras(games)
    _dump(out_dir / "draft_series.json", public_drafts(valid))
    _dump(out_dir / "player_pool_cliffs.json", player_pool_cliffs(games, eras))
    _dump(out_dir / "team_macro_profiles.json", team_macro_profiles(games, eras))
    manifest = etl_manifest(series, games, stats, roles_report, etl_seconds, parse_seconds)
    _dump(out_dir / "etl_manifest.json", manifest, indent=2)
    if cache_dir is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)
        _dump(cache_dir / "bench_games.json", bench_games(valid))
    return manifest


def _dump(path: Path, payload: dict, indent: int | None = None) -> None:
    with path.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
        fh.write("\n")


# ---------------------------------------------------------------- draft_series.json (tracked, public)

PUBLIC_SCOPE = (
    "Public draft information only (Forum #45930): series, event, stage, date, patch, best-of, teams, "
    "game number, sides, winner side, bans and picks in draft order, player names and roles. "
    "No GRID game ids, timestamps or per-game telemetry."
)
PUBLIC_ENCODING = {
    "draft": "champion indices into `champions`, in draft order",
    "draft_order": "absent: pro tournament order for `first_pick_side` (FP ban, SP ban x3; FP, SP, SP, FP, FP, SP "
    "picks; SP, FP bans x2; SP, FP, FP, SP picks). Present: the actual [kind, side] per action",
    "lineup": "[player_id, champion index] for TOP, JNG, MID, BOT, SUP",
    "team_names / player_names": "per-series overrides where a team or player used an earlier name",
}
PUBLIC_ROLES = ("TOP", "JNG", "MID", "BOT", "SUP")


def standard_order(first_pick_side: str) -> list[tuple[str, str]]:
    other = "red" if first_pick_side == "blue" else "blue"
    return [(kind, first_pick_side if who == "FP" else other) for kind, who in ORDER]


def public_drafts(valid: list[dict]) -> dict:
    """Pick/ban summary a broadcast viewer could write down. Enough to replay every Fearless series."""
    ordered = sorted(valid, key=lambda s: (s["scheduled_start"], s["series_id"]))
    champions = sorted(
        {d[3] for s in ordered for g in s["games"] for d in g["draft"]}
        | {
            p["champion"]
            for s in ordered
            for g in s["games"]
            for t in g["teams"].values()
            for p in t["players"]
        }
    )
    idx = {c: i for i, c in enumerate(champions)}
    teams: dict[str, str] = {}
    players: dict[str, str] = {}
    for s in ordered:  # latest name wins; a series that used an older name keeps it as an override
        for g in s["games"]:
            for t in g["teams"].values():
                teams[t["team_id"]] = t["name"]
                players.update((p["player_id"], p["name"]) for p in t["players"])
    out = []
    for s in ordered:
        games = []
        team_names: dict[str, str] = {}
        player_names: dict[str, str] = {}
        for g in s["games"]:
            row = {
                "game_number": g["game_number"],
                "patch": g["patch"],
                "blue_team_id": g["teams"]["blue"]["team_id"],
                "red_team_id": g["teams"]["red"]["team_id"],
                "winner_side": g["winner_side"],
                "first_pick_side": g["first_pick_side"],
                "draft": [idx[champ] for _seq, _kind, _side, champ in g["draft"]],
            }
            order = [(kind, side) for _seq, kind, side, _champ in g["draft"]]
            if order != standard_order(g["first_pick_side"] or "blue"):
                row["draft_order"] = [list(o) for o in order]
            for side in SIDES:
                t = g["teams"][side]
                if teams[t["team_id"]] != t["name"]:
                    team_names[t["team_id"]] = t["name"]
                by_role = {p.get("role"): p for p in t["players"]}
                for p in t["players"]:
                    if players[p["player_id"]] != p["name"]:
                        player_names[p["player_id"]] = p["name"]
                row[f"{side}_lineup"] = [
                    [by_role[r]["player_id"], idx[by_role[r]["champion"]]]
                    for r in PUBLIC_ROLES
                    if r in by_role
                ]
            games.append(row)
        series_row = {
            "series_id": s["series_id"],
            "event": s["event"],
            "stage": s["stage"],
            "date": s["scheduled_start"][:10],
            "best_of": best_of(s["format"]),
            "games": games,
        }
        if team_names:
            series_row["team_names"] = team_names
        if player_names:
            series_row["player_names"] = player_names
        out.append(series_row)
    return {
        "schema_version": PUBLIC_SCHEMA_VERSION,
        "attribution": ATTRIBUTION,
        "scope": PUBLIC_SCOPE,
        "encoding": PUBLIC_ENCODING,
        "champions": champions,
        "teams": dict(sorted(teams.items())),
        "players": dict(sorted(players.items())),
        "series": out,
    }


# ---------------------------------------------------------------- data/cache/bench_games.json (gitignored)


def bench_games(valid: list[dict]) -> dict:
    """Per-game training records for `make bench`: GRID game ids, start times and team netWorth@15.
    Local build artifact under data/cache/, never committed."""
    out = []
    for s in valid:
        games = []
        for g in s["games"]:
            games.append(
                {
                    "game_id": g["game_id"],
                    "game_number": g["game_number"],
                    "patch": g["patch"],
                    "started_at": g["started_at"],
                    "first_pick_side": g["first_pick_side"],
                    "winner_side": g["winner_side"],
                    "draft": g["draft"],
                    "teams": {
                        side: {
                            "team_id": t["team_id"],
                            "name": t["name"],
                            "won": t["won"],
                            "picks": t["picks"],
                            "bans": t["bans"],
                            "networth15": t["networth15"],
                            "players": [
                                {
                                    "player_id": p["player_id"],
                                    "name": p["name"],
                                    "role": p.get("role"),
                                    "champion": p["champion"],
                                }
                                for p in t["players"]
                            ],
                        }
                        for side, t in g["teams"].items()
                    },
                }
            )
        out.append(
            {
                "series_id": s["series_id"],
                "event": s["event"],
                "stage": s["stage"],
                "scheduled_start": s["scheduled_start"],
                "format": s["format"],
                "valid": True,
                "games": games,
            }
        )
    return {"schema_version": SCHEMA_VERSION, "attribution": ATTRIBUTION, "series": out}


# ---------------------------------------------------------------- player_pool_cliffs.json


def _lane_gd15(g: GameRec, side: str, role: str) -> float | None:
    me = g.team(side).player_in(role)
    opp = g.team("red" if side == "blue" else "blue").player_in(role)
    if me and opp and me.networth15 is not None and opp.networth15 is not None:
        return float(me.networth15 - opp.networth15)
    return None


def cliff_block(rows: list[tuple[GameRec, str, str]]) -> dict:
    """Pool Cliff for one player: Game 1-2 vs Game 3-5 inside multi-game series only."""
    early = [r for r in rows if r[0].best_of > 1 and r[0].game_number <= 2]
    late = [r for r in rows if r[0].best_of > 1 and r[0].game_number >= 3]

    def bucket(part: list[tuple[GameRec, str, str]]) -> dict:
        n = len(part)
        wins = sum(1 for g, side, _ in part if g.team(side).won)
        gd = [v for g, side, role in part if (v := _lane_gd15(g, side, role)) is not None]
        lo, hi = eb_interval(wins, n, 0.5)
        return {
            "n": n,
            "wins": wins,
            "win_rate_eb": round(eb_rate(wins, n, 0.5), 3),
            "win_rate_ci95": [round(lo, 3), round(hi, 3)],
            "lane_gd15": mean_interval(gd),
            "low_sample": n < LOW_SAMPLE_N,
        }

    e, lt = bucket(early), bucket(late)
    gd_delta = (
        round(lt["lane_gd15"]["mean"] - e["lane_gd15"]["mean"], 1)
        if lt["lane_gd15"]["mean"] is not None and e["lane_gd15"]["mean"] is not None
        else None
    )
    return {
        "g1_g2": e,
        "g3_g5": lt,
        "cliff_win_rate_pp": round(100 * (lt["win_rate_eb"] - e["win_rate_eb"]), 1),
        "cliff_lane_gd15": gd_delta,
        "low_sample": lt["low_sample"],
        "evidence_series_ids_g3_plus": sorted({g.series_id for g, _, _ in late}),
    }


def champion_pool(
    rows: list[tuple[GameRec, str, str]],
    role_share: dict[str, dict[str, float]],
    top: int = 8,
    evidence: bool = True,
) -> dict:
    n = len(rows)
    counts: Counter = Counter()
    wins: Counter = Counter()
    series_by_champ: dict[str, set[str]] = defaultdict(set)
    roles = Counter(role for _, _, role in rows)
    primary = roles.most_common(1)[0][0] if roles else ""
    for g, side, role in rows:
        champ = g.team(side).player_in(role).champion
        counts[champ] += 1
        wins[champ] += g.team(side).won
        series_by_champ[champ].add(g.series_id)
    shares = role_share.get(primary, {})
    pool = []
    for champ, c in counts.most_common(top):
        row = {
            "champion": champ,
            "n": c,
            "wins": wins[champ],
            "win_rate_eb": round(eb_rate(wins[champ], c, 0.5), 3),
            "comfort": round(eb_rate(c, n, shares.get(champ, 0.0)), 3),
            "low_sample": c < LOW_SAMPLE_N,
        }
        if evidence:
            row["evidence_series_ids"] = sorted(series_by_champ[champ])[-EVIDENCE_IDS:]
        pool.append(row)
    return {
        "games": n,
        "primary_role": primary,
        "pool_depth": sum(1 for c in counts.values() if c >= 2),
        "distinct_champions": len(counts),
        "top_champions": pool,
    }


def role_champion_share(games: list[GameRec]) -> dict[str, dict[str, float]]:
    by_role: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for side in SIDES:
            for p in g.team(side).players:
                by_role[p.role][p.champion] += 1
    return {r: {c: v / sum(cnt.values()) for c, v in cnt.items()} for r, cnt in by_role.items()}


def player_pool_cliffs(games: list[GameRec], eras: dict) -> dict:
    role_share = role_champion_share(games)
    rows: dict[str, list[tuple[GameRec, str, str]]] = defaultdict(list)
    names: dict[str, str] = {}
    teams_of: dict[str, list[str]] = defaultdict(list)
    for g in games:
        for side in SIDES:
            t = g.team(side)
            for p in t.players:
                rows[p.player_id].append((g, side, p.role))
                names[p.player_id] = p.name
                if t.team_id not in teams_of[p.player_id]:
                    teams_of[p.player_id].append(t.team_id)
    players = {}
    for pid, r in rows.items():
        players[pid] = {
            "name": names[pid],
            "team_ids": teams_of[pid],
            **champion_pool(r, role_share, evidence=False),  # receipts live in team_eras
            "pool_cliff": cliff_block(r),
        }
    by_id = {g.game_id: g for g in games}
    team_eras = {}
    for team_id, team_era_list in eras.items():
        out = []
        for era in team_era_list:
            if len(era.game_ids) < MIN_ERA_GAMES:
                continue
            era_games = [by_id[gid] for gid in era.game_ids]
            matrix = {}
            for role in ROLES:
                prow = []
                for g in era_games:
                    side = g.side_of(team_id)
                    if g.team(side).player_in(role):
                        prow.append((g, side, role))
                if not prow:
                    continue
                p = prow[0][0].team(prow[0][1]).player_in(role)
                matrix[role] = {
                    "player_id": p.player_id,
                    "name": p.name,
                    **champion_pool(prow, role_share, top=6),
                    "pool_cliff": cliff_block(prow),
                }
            out.append(
                {
                    "era_id": era.era_id,
                    "start": era.start,
                    "end": era.end,
                    "events": list(era.events),
                    "games": len(era.game_ids),
                    "series_ids": list(era.series_ids),
                    "lineup": [
                        {"role": r, "player_id": m["player_id"], "name": m["name"]} for r, m in matrix.items()
                    ],
                    "matrix": matrix,
                }
            )
        if out:
            team_eras[team_id] = out
    return {
        "schema_version": SCHEMA_VERSION,
        "attribution": ATTRIBUTION,
        "method": {
            "pool_cliff": "Game 3-5 minus Game 1-2 inside Bo3/Bo5 series; win rates use Empirical Bayes beta shrinkage toward 0.5 with 5 pseudo-games",
            "lane_gd15": "player netWorth at 15:00 minus the same-role opponent netWorth (GRID netWorth, not unspent money)",
            "comfort": "share of the player's games on the champion, shrunk toward the role-wide pick share with 5 pseudo-games",
            "low_sample": f"n < {LOW_SAMPLE_N}",
            "eras": "a team era is a maximal run of consecutive games with the same five-player lineup",
        },
        "players": players,
        "team_eras": team_eras,
    }


# ---------------------------------------------------------------- team_macro_profiles.json


def macro_profile(rows: list[tuple[GameRec, TeamGame]]) -> dict:
    n = len(rows)
    side_stats = {}
    for side in SIDES:
        part = [(g, t) for g, t in rows if t.side == side]
        wins = sum(t.won for _, t in part)
        lo, hi = eb_interval(wins, len(part), 0.5)
        side_stats[side] = {
            "n": len(part),
            "wins": wins,
            "win_rate_eb": round(eb_rate(wins, len(part), 0.5), 3),
            "ci95": [round(lo, 3), round(hi, 3)],
        }
    fb_n = fb_ours = 0
    fb_regions: Counter = Counter()
    fb_times = []
    skirmish_ours: Counter = Counter()
    skirmish_theirs: Counter = Counter()
    grubs_ours, grubs_theirs, plates_ours, plates_theirs = [], [], [], []
    first_dragon = first_dragon_by14 = herald = first_tower = 0
    first_tower_times = []
    first_neutral: Counter = Counter()
    barons_ours = barons_total = baron_games = baron_games_ours = 0
    gd15 = []
    path_start: Counter = Counter()
    path_points: dict[str, dict[int, list[tuple[float, float]]]] = {s: defaultdict(list) for s in SIDES}
    cluster_points: dict[str, dict[str, dict[int, list[tuple[float, float]]]]] = {
        s: {"topside": defaultdict(list), "botside": defaultdict(list)} for s in SIDES
    }
    cluster_games: dict[str, Counter] = {s: Counter() for s in SIDES}
    for g, t in rows:
        me, opp = t.side, "red" if t.side == "blue" else "blue"
        if t.networth15 is not None and g.team(opp).networth15 is not None:
            gd15.append(float(t.networth15 - g.team(opp).networth15))
        m = g.macro or {}
        fb = m.get("first_blood")
        if fb:
            fb_n += 1
            if fb["side"] == me:
                fb_ours += 1
                fb_regions[fb.get("region") or "unknown"] += 1
            fb_times.append(fb["t"])
        for key, v in (m.get("skirmish_2m30_4m30") or {}).items():
            side, reg = key.split(":", 1)
            (skirmish_ours if side == me else skirmish_theirs)[reg] += v
        by14 = m.get("by_14m") or {}
        grubs_ours.append(by14.get(f"{me}:VoidGrub", 0))
        grubs_theirs.append(by14.get(f"{opp}:VoidGrub", 0))
        plates_ours.append(by14.get(f"{me}:TurretPlate", 0))
        plates_theirs.append(by14.get(f"{opp}:TurretPlate", 0))
        firsts = m.get("firsts") or {}
        if (firsts.get("Dragon") or {}).get("side") == me:
            first_dragon += 1
            if firsts["Dragon"]["t"] <= 840:
                first_dragon_by14 += 1
        herald += (firsts.get("RiftHerald") or {}).get("side") == me
        if (firsts.get("Tower") or {}).get("side") == me:
            first_tower += 1
            first_tower_times.append(firsts["Tower"]["t"])
        neutral = [
            (v["t"], k) for k, v in firsts.items() if k in ("VoidGrub", "Dragon") and v.get("side") == me
        ]
        if neutral:
            first_neutral[min(neutral)[1]] += 1
        b = m.get("barons") or {}
        barons_ours += b.get(me, 0)
        barons_total += sum(b.values())
        if b:
            baron_games += 1
            baron_games_ours += b.get(me, 0) > 0
        path = (m.get("jungle_path") or {}).get(me) or []
        if path:
            _t, x, y = path[0]
            start_cluster = "topside" if y > x else "botside"
            path_start[start_cluster] += 1
            cluster_games[me][start_cluster] += 1
            per_bucket: dict[int, list[tuple[float, float]]] = defaultdict(list)
            for t_, x_, y_ in path:
                if _is_fountain(x_, y_):
                    continue
                for i, (a, z) in enumerate(PATH_BUCKETS):
                    if a <= t_ < z:
                        per_bucket[i].append((x_, y_))
                        break
            for i, pts in per_bucket.items():
                mx = sum(p[0] for p in pts) / len(pts)
                my = sum(p[1] for p in pts) / len(pts)
                path_points[me][i].append((mx, my))
                cluster_points[me][start_cluster][i].append((mx, my))
    league_fb = 0.5

    def avg(values: list[float]) -> float | None:
        return round(sum(values) / len(values), 2) if values else None

    lo, hi = eb_interval(fb_ours, fb_n, league_fb)
    top_k, bot_k = skirmish_ours.get("top", 0), skirmish_ours.get("bot", 0)
    return {
        "games": n,
        "side_win_rate": side_stats,
        "first_blood": {
            "n": fb_n,
            "ours": fb_ours,
            "rate_eb": round(eb_rate(fb_ours, fb_n, league_fb), 3),
            "ci95": [round(lo, 3), round(hi, 3)],
            "our_regions": dict(fb_regions),
            "median_time_s": statistics.median(fb_times) if fb_times else None,
        },
        "early_skirmish_2m30_4m30": {
            "our_kills_by_region": dict(skirmish_ours),
            "their_kills_by_region": dict(skirmish_theirs),
            "top_vs_bot_bias": round((top_k - bot_k) / (top_k + bot_k), 3) if top_k + bot_k else None,
            "n_kills": sum(skirmish_ours.values()),
        },
        "objectives_by_14m": {
            "void_grubs_avg_ours": avg(grubs_ours),
            "void_grubs_avg_theirs": avg(grubs_theirs),
            "turret_plates_avg_ours": avg(plates_ours),
            "turret_plates_avg_theirs": avg(plates_theirs),
            "first_dragon_rate": round(first_dragon / n, 3) if n else None,
            "first_dragon_by_14m_rate": round(first_dragon_by14 / n, 3) if n else None,
            "first_neutral_priority": dict(first_neutral),
        },
        "rift_herald_first_rate": round(herald / n, 3) if n else None,
        "first_tower": {
            "rate": round(first_tower / n, 3) if n else None,
            "median_time_s": statistics.median(first_tower_times) if first_tower_times else None,
        },
        "baron": {
            "share_of_barons": round(barons_ours / barons_total, 3) if barons_total else None,
            "control_rate": round(baron_games_ours / baron_games, 3) if baron_games else None,
            "games_with_baron": baron_games,
        },
        "networth_diff_15": _distribution(gd15),
        "jungle_path_1m_4m": {
            "start_side": dict(path_start),
            "centroids": {side: _build_centroids(path_points[side]) for side in SIDES},
            "clusters": {
                side: {
                    cluster: {
                        "n_games": cluster_games[side][cluster],
                        "centroids": _build_centroids(cluster_points[side][cluster]),
                    }
                    for cluster in ("topside", "botside")
                }
                for side in SIDES
            },
        },
        "evidence": {
            "series_ids": sorted({g.series_id for g, _ in rows}),
            "date_range": [rows[0][0].started_at[:10], rows[-1][0].started_at[:10]] if rows else None,
            "events": sorted({g.event for g, _ in rows}),
        },
    }


def _is_fountain(x: float, y: float) -> bool:
    """Spawn fountain recall/shopping coordinates on Summoner's Rift."""
    return (x < 1600 and y < 1600) or (x > 13200 and y > 13200)


def _build_centroids(bucket_points: dict[int, list[tuple[float, float]]]) -> list[dict]:
    return [
        {
            "t_from": PATH_BUCKETS[i][0],
            "t_to": PATH_BUCKETS[i][1],
            "x": round(sum(p[0] for p in pts) / len(pts)),
            "y": round(sum(p[1] for p in pts) / len(pts)),
            "n": len(pts),
        }
        for i, pts in sorted(bucket_points.items())
        if pts
    ]


def _distribution(values: list[float]) -> dict:
    if not values:
        return {"n": 0}
    s = sorted(values)
    q = statistics.quantiles(s, n=4) if len(s) >= 2 else [s[0]] * 3
    return {
        **mean_interval(s),
        "median": round(statistics.median(s), 1),
        "p25": round(q[0], 1),
        "p75": round(q[2], 1),
    }


def team_macro_profiles(games: list[GameRec], eras: dict) -> dict:
    rows: dict[str, list[tuple[GameRec, TeamGame]]] = defaultdict(list)
    names: dict[str, str] = {}
    for g in games:
        for side in SIDES:
            t = g.team(side)
            rows[t.team_id].append((g, t))
            names[t.team_id] = t.name
    by_id = {g.game_id: g for g in games}
    teams = {}
    for team_id, r in rows.items():
        era_profiles = []
        for era in eras.get(team_id, []):
            if len(era.game_ids) < MIN_ERA_GAMES:
                continue
            era_rows = [(by_id[gid], by_id[gid].team(by_id[gid].side_of(team_id))) for gid in era.game_ids]
            era_profiles.append(
                {"era_id": era.era_id, "start": era.start, "end": era.end, **macro_profile(era_rows)}
            )
        teams[team_id] = {"name": names[team_id], "overall": macro_profile(r), "eras": era_profiles}
    return {
        "schema_version": SCHEMA_VERSION,
        "attribution": ATTRIBUTION,
        "method": {
            "networth_diff_15": "team netWorth minus opponent netWorth at 15:00, frozen from the merged GRID state just before the clock passes 900 s",
            "objectives_by_14m": "player/team objective-completion events with game clock <= 840 s",
            "first_blood_region": "Summoner's Rift region of the killer at the first player-killed-player event",
            "jungle_path_1m_4m": "per-game mean jungler position per 30 s bucket from 1:00 to 4:00 (excluding spawn fountain), grouped by map side and topside/botside start cluster",
            "rates": "Empirical Bayes shrinkage toward 0.5 with 5 pseudo-games where marked _eb",
        },
        "teams": teams,
    }


# ---------------------------------------------------------------- etl_manifest.json


def etl_manifest(
    series: list[dict],
    games: list[GameRec],
    stats: dict,
    roles_report: dict,
    etl_seconds: float,
    parse_seconds: float,
) -> dict:
    valid = [s for s in series if s["valid"]]
    numbers = Counter(g.game_number for g in games)
    multi = [s for s in valid if (s["format"] or "") != "best-of-1"]
    max_game = {s["series_id"]: max((g["game_number"] for g in s["games"]), default=0) for s in valid}
    c9 = [g for g in games if CLOUD9_TEAM_ID in (g.blue.team_id, g.red.team_id)]
    by_season = defaultdict(lambda: {"series": set(), "games": 0})
    for g in games:
        by_season[str(g.season)]["series"].add(g.series_id)
        by_season[str(g.season)]["games"] += 1
    dual = next((s for s in series if s["series_id"] == "2885343"), None)
    invalid_sessions = len([s for s in series if not s["valid"]]) + sum(
        1 for s in series if s["valid"] and any(not d["valid"] for d in s.get("dropped_sessions", []))
    )
    return {
        "schema_version": SCHEMA_VERSION,
        "source": "GRID LoL series feeds (lol/events_*_grid.jsonl.zst), streamed line by line",
        "total_series_scanned": len(series),
        "valid_series": len(valid),
        "invalid_series_excluded": len(series) - len(valid),
        "invalid_sessions_dropped": invalid_sessions,
        "invalid_games_excluded": stats["invalid_games"],
        "bo1_format_valid_series": len(valid) - len(multi),
        "single_game_valid_series": sum(1 for v in max_game.values() if v == 1),
        "multi_game_valid_series": sum(1 for v in max_game.values() if v >= 2),
        "total_valid_games": len(games),
        "games_by_number": {f"g{k}": numbers[k] for k in sorted(numbers)},
        "g3_plus_series": sum(1 for v in max_game.values() if v >= 3),
        "g4_plus_series": sum(1 for v in max_game.values() if v >= 4),
        "g5_series": sum(1 for v in max_game.values() if v >= 5),
        "g3_plus_games": sum(v for k, v in numbers.items() if k >= 3),
        "seasons": {
            k: {"series": len(v["series"]), "games": v["games"]} for k, v in sorted(by_season.items())
        },
        "cloud9_kia_team_id": CLOUD9_TEAM_ID,
        "cloud9_kia_series": len({g.series_id for g in c9}),
        "cloud9_kia_games": len(c9),
        "data_date_range": [games[0].started_at[:10], games[-1].started_at[:10]] if games else None,
        "etl_wall_seconds": etl_seconds,
        "etl_parse_seconds": parse_seconds,
        "rollbacks_applied": dict(sorted(stats["rollbacks"].items())),
        "rollbacks_unmatched": dict(stats["unmatched_rollbacks"]),
        "draft_feed_gap_recovered_from_state": stats["draft_event_vs_state_mismatch"],
        "games_missing_networth15": stats["games_missing_gold15"],
        "dual_session_2885343": {
            "sessions": dual["sessions"] if dual else None,
            "session_used": dual["session_used"] if dual else None,
            "dropped_sessions": dual.get("dropped_sessions") if dual else None,
            "games_kept": len(dual["games"]) if dual else None,
        },
        "role_inference": {k: v for k, v in roles_report.items() if k != "role_spotcheck_mismatches"},
        "role_spotcheck_mismatches": roles_report["role_spotcheck_mismatches"],
    }
