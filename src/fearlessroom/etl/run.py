"""`make etl`: stream all 745 LoL feeds in parallel; tracked aggregates to data/aggregates/, per-game
telemetry for `make bench` to the gitignored data/cache/."""

from __future__ import annotations

import csv
import json
import os
import random
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import partial

from ..config import AGGREGATES_DIR, CACHE_DIR, data_dir
from .aggregate import write_aggregates
from .records import process_series
from .roles import ROLES, assign_roles

SPOTCHECK_SEED = 20261216
SPOTCHECK_GAMES = 50


def main() -> None:
    started = time.perf_counter()
    root = data_dir()
    index = root / "lol" / "series.csv"
    if not index.exists():
        raise SystemExit(
            f"GRID data not found at STL_DATA_DIR={root}. Clone the starter repo next to this one."
        )
    with index.open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    workers = max(1, (os.cpu_count() or 2) - 1)
    with ProcessPoolExecutor(workers) as pool:
        results = list(pool.map(partial(process_series, data_dir=str(root)), rows, chunksize=4))
    parse_seconds = time.perf_counter() - started
    series = [r["series"] for r in results]
    roles_report = infer_roles(series)
    attach_jungle_paths(series)
    stats = merge_stats([r["stats"] for r in results])
    etl_seconds = round(time.perf_counter() - started, 2)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    with (CACHE_DIR / "series_full.json").open("w", encoding="utf-8") as fh:
        json.dump(series, fh, separators=(",", ":"))
    manifest = write_aggregates(
        series, stats, roles_report, etl_seconds, round(parse_seconds, 2), AGGREGATES_DIR, CACHE_DIR
    )
    print(
        json.dumps({k: manifest[k] for k in manifest if not isinstance(manifest[k], (dict, list))}, indent=2)
    )


def merge_stats(all_stats: list[dict]) -> dict:
    out = {
        "rollbacks": Counter(),
        "unmatched_rollbacks": Counter(),
        "multi_session_files": [],
        "draft_event_vs_state_mismatch": 0,
        "games_missing_gold15": 0,
        "invalid_games": 0,
    }
    for s in all_stats:
        out["rollbacks"].update(s["rollbacks"])
        out["unmatched_rollbacks"].update(s["unmatched_rollbacks"])
        out["draft_event_vs_state_mismatch"] += s["draft_event_vs_state_mismatch"]
        out["games_missing_gold15"] += s["games_missing_gold15"]
        out["invalid_games"] += s["invalid_games"]
    return out


def infer_roles(series: list[dict]) -> dict:
    """Pass 1: per-game signals only. Pass 2: add each player's corpus primary role as a prior."""
    team_games = [(g, side) for s in series if s["valid"] for g in s["games"] for side in ("blue", "red")]
    first_pass: dict[tuple[str, str], str] = {}
    for g, side in team_games:
        players = g["teams"][side]["players"]
        roles, _ = assign_roles([p["signals"] for p in players])
        for p, r in zip(players, roles, strict=False):
            first_pass[(g["game_id"], p["player_id"])] = r
    per_player: dict[str, Counter] = defaultdict(Counter)
    for (_gid, pid), r in first_pass.items():
        per_player[pid][r] += 1

    def prior(pid: str) -> dict[str, float]:
        c = per_player.get(pid) or Counter()
        n = sum(c.values())
        return {r: c[r] / n for r in ROLES} if n else {}

    covered = total = 0
    for g, side in team_games:
        players = g["teams"][side]["players"]
        total += 5
        roles, margin = assign_roles(
            [p["signals"] for p in players], [prior(p["player_id"]) for p in players]
        )
        for p, r in zip(players, roles, strict=False):
            p["role"] = r
        if len(roles) == 5:
            covered += 5
        g["teams"][side]["role_margin"] = round(margin, 2)

    # Spotcheck: 50 seeded random games, per-game signals only (no prior) vs each player's
    # leave-one-out primary role from all *other* games. Pros almost never swap roles mid-split,
    # so disagreement here is an inference error, not a real role swap, in the vast majority of cases.
    games = sorted({g["game_id"]: g for g, _ in team_games}.values(), key=lambda g: g["game_id"])
    sample = random.Random(SPOTCHECK_SEED).sample(games, SPOTCHECK_GAMES)
    agree = checked = 0
    mismatches = []
    for g in sample:
        for side in ("blue", "red"):
            for p in g["teams"][side]["players"]:
                own = first_pass.get((g["game_id"], p["player_id"]))
                others = per_player[p["player_id"]].copy()
                if own:
                    others[own] -= 1
                if not own or sum(others.values()) == 0:
                    continue
                checked += 1
                majority = others.most_common(1)[0][0]
                if own == majority:
                    agree += 1
                else:
                    mismatches.append(
                        {"game_id": g["game_id"], "player": p["name"], "inferred": own, "primary": majority}
                    )
    return {
        "role_inference_coverage": round(covered / total, 4) if total else 0.0,
        "player_slots": total,
        "role_spotcheck_50_accuracy": round(agree / checked, 4) if checked else 0.0,
        "role_spotcheck_slots": checked,
        "role_spotcheck_seed": SPOTCHECK_SEED,
        "role_spotcheck_mismatches": mismatches,
    }


def attach_jungle_paths(series: list[dict]) -> None:
    for s in series:
        for g in s["games"]:
            positions = g["macro"].pop("positions_1m_4m")
            for side in ("blue", "red"):
                jng = next((p for p in g["teams"][side]["players"] if p.get("role") == "JNG"), None)
                if jng:
                    g["macro"]["jungle_path"][side] = positions.get(jng["player_id"], [])


if __name__ == "__main__":
    main()
