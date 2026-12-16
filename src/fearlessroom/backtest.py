"""`make bench`: chronological backtest on the real GRID corpus -> bench/results.json.

One pass over all 1,697 valid games in time order. Before each game is ingested into the
walk-forward `History`, every draft slot and every draft step is scored using only earlier games.

Two protocols share those features:
- walk_forward_all_g3_plus (primary): expanding window, model weights refit at the start of every
  calendar month on all earlier months, evaluated on every game.
- holdout_2026_lcs_lec (secondary): weights fit once on 2025, evaluated on 2026 (LCS/LEC only).

Systems on identical slots:
- baseline_global_pick_rate (B0): season-to-date pick/ban rate, blind to Fearless locks; win
  probability = side prior (blue-side rate to date), i.e. the side baseline.
- baseline_single_game_team (B1): the acting team's own pick/ban frequency, blind to Fearless locks;
  win probability from team form only.
- fearlessroom_engine: conditional logit over Fearless-legal champions using comfort under Pool
  Squeeze, role fit, denial, synergy/counter and macro fit; win probability adds Elo, draft, comfort
  and squeeze features.
"""

from __future__ import annotations

import json
import subprocess
import time
from collections import defaultdict
from dataclasses import dataclass

import numpy as np

from .config import AGGREGATES_DIR, BENCH_GAMES, BENCH_RESULTS, REPO_ROOT
from .corpus import GameRec, load_games, roster_eras
from .engine.features import BAN_FEATURES, PICK_FEATURES, Slot, available, slot_features
from .engine.history import History
from .engine.model import fit_conditional_logit, fit_logistic, predict_logistic, scores
from .engine.winprob import TEAM_FEATURES, WIN_FEATURES, win_features
from .readme import README
from .readme import render as render_readme

TOP_K = 5
FORBIDDEN_DATA = (".zst", ".jsonl", ".parquet", ".sqlite", ".sqlite3", ".duckdb", "series.csv")
DEFAULT_PICK_W = np.array([1.0, 0, 0, 0, 0, 0, 0, 0])  # before any training data: global rate, Fearless-legal
DEFAULT_BAN_W = np.array([1.0, 0, 0, 0, 0, 0, 0, 0])


@dataclass
class SlotRow:
    game: int  # index into games
    kind: str
    step: int
    game_number: int
    season: int
    month: str
    X: np.ndarray  # (F, C)
    mask_fearless: np.ndarray
    mask_basic: np.ndarray
    locked_idx: np.ndarray
    y: int | None  # None: the champion had never been seen before this game
    b0: np.ndarray
    b1: np.ndarray


def champions_of(games: list[GameRec]) -> list[str]:
    return sorted(
        {d[3] for g in games for d in g.draft}
        | {p.champion for g in games for s in ("blue", "red") for p in g.team(s).players}
    )


def roles_map(team) -> dict[str, str]:
    return {p.role: p.player_id for p in team.players}


def collect(games: list[GameRec]) -> tuple[list[SlotRow], list[dict], History]:
    h = History(champions_of(games))
    slots: list[SlotRow] = []
    wins: list[dict] = []
    series_picks: dict[str, set[str]] = defaultdict(set)
    for gi, g in enumerate(games):
        locked = frozenset(series_picks[g.series_id]) if g.best_of > 1 else frozenset()
        players = {s: roles_map(g.team(s)) for s in ("blue", "red")}
        picks: dict[str, list[str]] = {"blue": [], "red": []}
        used: set[str] = set()
        month = g.started_at[:7]
        side_p = h.blue_rate()
        steps = [(0, (), ())]  # win probability before the draft and after every pick
        for seq, kind, side, champ in g.draft:
            opp = "red" if side == "blue" else "blue"
            slot = Slot(
                kind=kind,
                our_team=g.team(side).team_id,
                opp_team=g.team(opp).team_id,
                our_players=players[side],
                opp_players=players[opp],
                our_picks=tuple(picks[side]),
                opp_picks=tuple(picks[opp]),
                used=frozenset(used),
                locked=locked,
                game_number=g.game_number,
                season=g.season,
            )
            mask_f = available(h, slot, fearless_aware=True)
            mask_b = available(h, slot, fearless_aware=False)
            i = h.idx.get(champ)
            b0 = h.season_rate(g.season, kind)
            b1 = h.team_pick_rate(slot.our_team) if kind == "pick" else h.team_ban_rate(slot.our_team)
            slots.append(
                SlotRow(
                    gi, kind, seq, g.game_number, g.season, month,
                    slot_features(h, slot, mask_f), mask_f, mask_b,
                    np.array([h.idx[c] for c in locked if c in h.idx], dtype=int),
                    i if i is not None and h.seen[i] else None,
                    b0.astype(np.float32), b1.astype(np.float32),
                )
            )  # fmt: skip
            used.add(champ)
            if kind == "pick":
                picks[side].append(champ)
                steps.append((seq, tuple(picks["blue"]), tuple(picks["red"])))
        feats = [
            win_features(h, g.blue.team_id, g.red.team_id, players["blue"], players["red"], bp, rp, locked)
            for _, bp, rp in steps
        ]
        team_x = np.array([1.0, h.team_form_logit(g.blue.team_id) - h.team_form_logit(g.red.team_id)])
        wins.append(
            {
                "game": gi,
                "month": month,
                "season": g.season,
                "game_number": g.game_number,
                "y": 1.0 if g.blue.won else 0.0,
                "side_p": side_p,
                "steps": [s for s, _, _ in steps],
                "X": np.array(feats),
                "team_x": team_x,
            }
        )
        h.ingest(g)
        if g.best_of > 1:
            series_picks[g.series_id].update(c for s in ("blue", "red") for c in g.team(s).picks)
    return slots, wins, h


# ---------------------------------------------------------------- fitting per protocol


def fit_slots(rows: list[SlotRow], default: np.ndarray, w0: np.ndarray | None = None) -> np.ndarray:
    """Fit on slots whose real choice was a legal, previously seen champion; too little data -> default."""
    train = [r for r in rows if r.y is not None and r.mask_fearless[r.y]]
    if len(train) < 200:
        return default
    X = np.stack([r.X for r in train])
    M = np.stack([r.mask_fearless for r in train])
    y = np.array([r.y for r in train])
    return fit_conditional_logit(X, M, y, l2=1.0, w0=w0)


def walk_forward_weights(slots: list[SlotRow], wins: list[dict]) -> tuple[dict, dict, dict]:
    """month -> fitted weights using only months strictly before it."""
    months = sorted({r.month for r in slots})
    pick_w, ban_w, win_w = {}, {}, {}
    wp, wb = None, None
    for m in months:
        prior = [r for r in slots if r.month < m]
        wp = fit_slots([r for r in prior if r.kind == "pick"], DEFAULT_PICK_W, wp)
        wb = fit_slots([r for r in prior if r.kind == "ban"], DEFAULT_BAN_W, wb)
        pick_w[m], ban_w[m] = wp, wb
        win_w[m] = fit_win([w for w in wins if w["month"] < m])
    return pick_w, ban_w, win_w


def fit_win(rows: list[dict]) -> dict | None:
    if len(rows) < 100:
        return None
    X = np.stack([r["X"][-1] for r in rows])  # final-draft features
    T = np.stack([r["team_x"] for r in rows])
    y = np.array([r["y"] for r in rows])
    return {"engine": fit_logistic(X, y, l2=2.0), "team": fit_logistic(T, y, l2=2.0)}


# ---------------------------------------------------------------- metrics


def _topk(score: np.ndarray, mask: np.ndarray, k: int = TOP_K) -> np.ndarray:
    s = np.where(mask, score, -np.inf)
    return np.argpartition(-s, k)[:k]


def evaluate_slots(rows: list[SlotRow], weights_for) -> dict:
    out: dict[str, dict] = {}
    systems = (
        "baseline_global_pick_rate",
        "baseline_single_game_team",
        "fearlessroom_engine",
        "ablation_global_pick_rate_fearless_filtered",
    )
    hits = {s: defaultdict(list) for s in systems}
    illegal = {s: [0, 0] for s in systems}
    for r in rows:
        w = weights_for(r)
        ranked = {
            "baseline_global_pick_rate": _topk(r.b0, r.mask_basic),
            "baseline_single_game_team": _topk(r.b1, r.mask_basic),
            "fearlessroom_engine": _topk(scores(w, r.X), r.mask_fearless),
            "ablation_global_pick_rate_fearless_filtered": _topk(r.b0, r.mask_fearless),
        }
        buckets = [f"{r.kind}_overall", f"{r.kind}_g1_g2" if r.game_number <= 2 else f"{r.kind}_g3_plus"]
        locked = set(r.locked_idx.tolist())
        for s, top in ranked.items():
            hit = r.y is not None and r.y in top
            for b in buckets:
                hits[s][b].append(hit)
            if locked:
                illegal[s][0] += sum(1 for i in top if i in locked)
                illegal[s][1] += len(top)
    for s in systems:
        out[s] = {
            f"top5_{b.split('_', 1)[0]}_recall_{b.split('_', 1)[1]}": _rate(v) for b, v in hits[s].items()
        }
        out[s]["slots"] = {b: len(v) for b, v in hits[s].items()}
        out[s]["illegal_fearless_violation_rate"] = (
            round(illegal[s][0] / illegal[s][1], 4) if illegal[s][1] else 0.0
        )
    return out


def _rate(v: list[bool]) -> float:
    return round(sum(v) / len(v), 4) if v else 0.0


def evaluate_win(rows: list[dict], weights_for) -> dict:
    probs = {"baseline_side_prior": [], "baseline_single_game_team": [], "fearlessroom_engine": []}
    pre_draft, y = [], []
    for r in rows:
        w = weights_for(r)
        y.append(r["y"])
        probs["baseline_side_prior"].append(r["side_p"])
        if w is None:
            probs["baseline_single_game_team"].append(r["side_p"])
            probs["fearlessroom_engine"].append(r["side_p"])
            pre_draft.append(r["side_p"])
            continue
        probs["baseline_single_game_team"].append(float(predict_logistic(w["team"], r["team_x"])))
        p_steps = predict_logistic(w["engine"], r["X"])
        probs["fearlessroom_engine"].append(float(p_steps[-1]))
        pre_draft.append(float(p_steps[0]))
    y_arr = np.array(y)
    out = {name: calibration(np.array(p), y_arr) for name, p in probs.items()}
    out["fearlessroom_engine"]["pre_draft_brier"] = calibration(np.array(pre_draft), y_arr)["brier"]
    out["n_games"] = len(rows)
    out["blue_win_rate_observed"] = round(float(y_arr.mean()), 4) if len(y_arr) else None
    return out


def calibration(p: np.ndarray, y: np.ndarray, bins: int = 10) -> dict:
    if len(p) == 0:
        return {}
    pc = np.clip(p, 1e-6, 1 - 1e-6)
    edges = np.linspace(0, 1, bins + 1)
    ece = 0.0
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        sel = (p >= lo) & (p < hi) if hi < 1 else (p >= lo)
        if sel.any():
            ece += sel.mean() * abs(p[sel].mean() - y[sel].mean())
    return {
        "brier": round(float(np.mean((p - y) ** 2)), 4),
        "log_loss": round(float(-np.mean(y * np.log(pc) + (1 - y) * np.log(1 - pc))), 4),
        "accuracy": round(float(np.mean((p >= 0.5) == (y == 1))), 4),
        "ece": round(float(ece), 4),
    }


# ---------------------------------------------------------------- run


def git_grid_data_leak_count() -> int:
    try:
        out = subprocess.run(
            ["git", "rev-list", "--objects", "--all"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        return -1
    paths = [line.split(" ", 1)[1] for line in out.splitlines() if " " in line]
    return sum(
        1
        for p in paths
        if p.endswith(FORBIDDEN_DATA) or p.startswith(("meta/", "data/cache/")) or "/meta/" in p
    )


def cross_era_bleed(games: list[GameRec]) -> dict:
    """Recompute every era from scratch and check the published Pool Stress Matrix never mixes lineups."""
    by_id = {g.game_id: g for g in games}
    eras = roster_eras(games)
    bleed = 0
    for team_id, team_eras in eras.items():
        for era in team_eras:
            for gid in era.game_ids:
                g = by_id[gid]
                if g.team(g.side_of(team_id)).lineup != era.lineup:
                    bleed += 1
    with (AGGREGATES_DIR / "player_pool_cliffs.json").open(encoding="utf-8") as fh:
        published = json.load(fh)["team_eras"]
    era_index = {e.era_id: e for team in eras.values() for e in team}
    for team_eras in published.values():
        for e in team_eras:
            truth = era_index.get(e["era_id"])
            members = {m["player_id"] for m in e["lineup"]}
            if truth is None or not members <= truth.lineup or e["games"] != len(truth.game_ids):
                bleed += 1
    c9 = [
        {
            "era_id": e.era_id,
            "games": len(e.game_ids),
            "events": list(e.events),
            "start": e.start[:10],
            "end": e.end[:10],
        }
        for e in eras.get("47351", [])
    ]
    return {"cross_era_roster_bleed_count": bleed, "cloud9_kia_eras": c9}


def main() -> None:
    t0 = time.perf_counter()
    if not BENCH_GAMES.exists():
        raise SystemExit(f"{BENCH_GAMES} missing: run `make etl` first (needs STL_DATA_DIR)")
    games = load_games(BENCH_GAMES)
    manifest = json.loads((AGGREGATES_DIR / "etl_manifest.json").read_text(encoding="utf-8"))
    slots, wins, history = collect(games)
    collect_s = time.perf_counter() - t0

    pick_w, ban_w, win_w = walk_forward_weights(slots, wins)

    def wf(r: SlotRow) -> np.ndarray:
        return (pick_w if r.kind == "pick" else ban_w)[r.month]

    g3 = [r for r in slots if r.game_number >= 3]
    walk_forward = {
        "description": "expanding window; weights refit monthly on all earlier months; features use only earlier games",
        "n_games": len({r.game for r in g3}),
        "slots": evaluate_slots(g3, wf),
        "all_games_slots": evaluate_slots(slots, wf),
        "win_probability": evaluate_win(wins, lambda r: win_w[r["month"]]),
        "win_probability_g3_plus": evaluate_win(
            [w for w in wins if w["game_number"] >= 3], lambda r: win_w[r["month"]]
        ),
    }

    train25 = [r for r in slots if r.season == 2025]
    hp = fit_slots([r for r in train25 if r.kind == "pick"], DEFAULT_PICK_W)
    hb = fit_slots([r for r in train25 if r.kind == "ban"], DEFAULT_BAN_W)
    hw = fit_win([w for w in wins if w["season"] == 2025])
    test26 = [r for r in slots if r.season == 2026]
    test26_g3 = [r for r in test26 if r.game_number >= 3]
    holdout = {
        "description": "weights fit on 2025 only; evaluated on 2026 (LEC + LCS); features use only earlier games",
        "train_boundary": {
            "train_last_game": max(games[r.game].started_at for r in train25)[:10],
            "test_first_game": min(games[r.game].started_at for r in test26)[:10],
        },
        "train_games": len({r.game for r in train25}),
        "test_games": len({r.game for r in test26}),
        "test_events": sorted({games[r.game].event for r in test26}),
        "n_games_g3_plus": len({r.game for r in test26_g3}),
        "slots_g3_plus": evaluate_slots(test26_g3, lambda r: hp if r.kind == "pick" else hb),
        "slots_all": evaluate_slots(test26, lambda r: hp if r.kind == "pick" else hb),
        "win_probability": evaluate_win([w for w in wins if w["season"] == 2026], lambda r: hw),
    }

    # runtime weights for the API: refit on everything
    all_pick = fit_slots([r for r in slots if r.kind == "pick"], DEFAULT_PICK_W)
    all_ban = fit_slots([r for r in slots if r.kind == "ban"], DEFAULT_BAN_W)
    all_win = fit_win(wins)
    model = {
        "pick_features": list(PICK_FEATURES),
        "pick_weights": [round(float(x), 5) for x in all_pick],
        "ban_features": list(BAN_FEATURES),
        "ban_weights": [round(float(x), 5) for x in all_ban],
        "win_features": list(WIN_FEATURES),
        "win_weights": [round(float(x), 5) for x in all_win["engine"]],
        "team_win_features": list(TEAM_FEATURES),
        "team_win_weights": [round(float(x), 5) for x in all_win["team"]],
        "fitted_on_games": len(games),
        "early_form": history.early_form(),
    }
    (AGGREGATES_DIR / "model_weights.json").write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")

    from .engine.recommender import DraftEngine, replay_latency

    engine = DraftEngine.load()
    latency = replay_latency(engine, games, team_id="47351", last_n_games=25)
    era = cross_era_bleed(games)
    results = build_results(
        manifest, walk_forward, holdout, model, latency, era, history, time.perf_counter() - t0, collect_s
    )
    BENCH_RESULTS.parent.mkdir(parents=True, exist_ok=True)
    BENCH_RESULTS.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    if README.exists():
        render_readme()
    print(json.dumps(results["headline"], indent=2))
    print(json.dumps(results["acceptance"], indent=2))


def _gain(a: dict, b: dict, key: str) -> float:
    return round(100 * (a[key] - b[key]), 2)


def build_results(manifest, wf, ho, model, latency, era, history, wall_s, collect_s) -> dict:
    s = wf["slots"]
    fr, b0, b1 = s["fearlessroom_engine"], s["baseline_global_pick_rate"], s["baseline_single_game_team"]
    win = wf["win_probability"]
    side = win["baseline_side_prior"]
    eng = win["fearlessroom_engine"]
    hs = ho["slots_g3_plus"]
    leak = git_grid_data_leak_count()
    role = manifest["role_inference"]
    g3_gain_b0 = _gain(fr, b0, "top5_pick_recall_g3_plus")
    g3_gain_b1 = _gain(fr, b1, "top5_pick_recall_g3_plus")
    headline = {
        "walk_forward_g3_plus_games": wf["n_games"],
        "top5_pick_recall_g3_plus": {
            "fearlessroom_engine": fr["top5_pick_recall_g3_plus"],
            "baseline_global_pick_rate": b0["top5_pick_recall_g3_plus"],
            "baseline_single_game_team": b1["top5_pick_recall_g3_plus"],
        },
        "g3_plus_recall5_gain_pp_vs_b0": g3_gain_b0,
        "g3_plus_recall5_gain_pp_vs_b1": g3_gain_b1,
        "top5_ban_recall_g3_plus": {
            "fearlessroom_engine": fr["top5_ban_recall_g3_plus"],
            "baseline_global_pick_rate": b0["top5_ban_recall_g3_plus"],
            "baseline_single_game_team": b1["top5_ban_recall_g3_plus"],
        },
        "win_prob_brier": {
            "fearlessroom_engine": eng["brier"],
            "b2_side_baseline": side["brier"],
            "baseline_single_game_team": win["baseline_single_game_team"]["brier"],
        },
        "win_prob_ece": eng["ece"],
        "holdout_2026_g3_plus_games": ho["n_games_g3_plus"],
        "holdout_2026_g3_plus_recall5_gain_pp_vs_b0": _gain(
            hs["fearlessroom_engine"], hs["baseline_global_pick_rate"], "top5_pick_recall_g3_plus"
        ),
        "holdout_2026_g3_plus_recall5_gain_pp_vs_b1": _gain(
            hs["fearlessroom_engine"], hs["baseline_single_game_team"], "top5_pick_recall_g3_plus"
        ),
    }
    checks = {
        "git_grid_data_leak_count": (leak, "== 0", leak == 0),
        "illegal_fearless_violation_rate": (
            fr["illegal_fearless_violation_rate"],
            "== 0.0",
            fr["illegal_fearless_violation_rate"] == 0.0,
        ),
        "role_inference_coverage": (
            role["role_inference_coverage"],
            ">= 0.995",
            role["role_inference_coverage"] >= 0.995,
        ),
        "role_spotcheck_50_accuracy": (
            role["role_spotcheck_50_accuracy"],
            ">= 0.98",
            role["role_spotcheck_50_accuracy"] >= 0.98,
        ),
        "walk_forward_g3_plus_gain_pp_vs_b0": (g3_gain_b0, ">= 5.0", g3_gain_b0 >= 5.0),
        "walk_forward_g3_plus_gain_pp_vs_b1": (g3_gain_b1, ">= 3.0", g3_gain_b1 >= 3.0),
        "brier_vs_b2_side_baseline": (eng["brier"], f"< {side['brier']}", eng["brier"] < side["brier"]),
        "ece": (eng["ece"], "<= 0.05", eng["ece"] <= 0.05),
        "etl_wall_clock_sec": (manifest["etl_wall_seconds"], "< 90.0", manifest["etl_wall_seconds"] < 90.0),
        "draft_step_recompute_p95_ms": (latency["p95_ms"], "< 50.0", latency["p95_ms"] < 50.0),
        "cross_era_roster_bleed_count": (
            era["cross_era_roster_bleed_count"],
            "== 0",
            era["cross_era_roster_bleed_count"] == 0,
        ),
    }
    acceptance = {k: {"value": v, "threshold": t, "passed": bool(p)} for k, (v, t, p) in checks.items()}
    acceptance["all_passed"] = all(v["passed"] for v in acceptance.values() if isinstance(v, dict))
    falsification = {
        "source": "ideas.md external falsification criteria",
        "g3_plus_recall5_gain_pp": g3_gain_b0,
        "g3_plus_recall5_gain_threshold_pp": 3.0,
        "brier_engine": eng["brier"],
        "brier_side_baseline": side["brier"],
        "brier_beats_side_baseline": eng["brier"] < side["brier"],
        "passed": g3_gain_b0 >= 3.0 and eng["brier"] < side["brier"],
    }
    return {
        "schema_version": 1,
        "generated_by": "make bench (python -m fearlessroom.backtest)",
        "headline": headline,
        "acceptance": acceptance,
        "external_falsification_check": falsification,
        "corpus": {
            "total_series_scanned": manifest["total_series_scanned"],
            "valid_series_count": manifest["valid_series"],
            "invalid_series_excluded": manifest["invalid_series_excluded"],
            "invalid_sessions_dropped": manifest["invalid_sessions_dropped"],
            "invalid_games_excluded": manifest["invalid_games_excluded"],
            "total_valid_games": manifest["total_valid_games"],
            "single_game_valid_series": manifest["single_game_valid_series"],
            "multi_game_valid_series": manifest["multi_game_valid_series"],
            "bo1_format_valid_series": manifest["bo1_format_valid_series"],
            "games_by_number": manifest["games_by_number"],
            "g3_plus_series_count": manifest["g3_plus_series"],
            "g3_plus_games": manifest["g3_plus_games"],
            "cloud9_kia_series_count": manifest["cloud9_kia_series"],
            "cloud9_kia_games_count": manifest["cloud9_kia_games"],
            "seasons": manifest["seasons"],
            "data_date_range": manifest["data_date_range"],
            "etl_wall_seconds": manifest["etl_wall_seconds"],
            "role_inference": role,
        },
        "walk_forward_all_g3_plus": wf,
        "holdout_2026_lcs_lec_g3_plus": ho,
        "model": {k: v for k, v in model.items() if k != "early_form"},
        "draft_step_latency": latency,
        "roster_eras": era,
        "bench_wall_seconds": round(wall_s, 1),
        "bench_feature_collection_seconds": round(collect_s, 1),
        "history_games_ingested": history.games_ingested,
        "git_grid_data_leak_count": leak,
    }


if __name__ == "__main__":
    main()
