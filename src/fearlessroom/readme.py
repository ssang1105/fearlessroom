"""Render the README evidence matrix and results tables from bench/results.json.

`make bench` calls `render()`; the blocks between the BENCH markers are regenerated, so README
numbers can never drift from the measured file. `make submit-check` verifies the parity.
"""

from __future__ import annotations

import json
import re

from .config import BENCH_RESULTS, REPO_ROOT

README = REPO_ROOT / "README.md"


def anchor(path: str, needle: str) -> str:
    for i, line in enumerate((REPO_ROOT / path).read_text(encoding="utf-8").splitlines(), 1):
        if needle in line:
            return f"[`{path}:{i}`]({path}#L{i})"
    raise ValueError(f"{needle!r} not found in {path}")


def pct(x: float) -> str:
    return f"{100 * x:.2f}%"


def matrix(r: dict) -> str:
    h, c, acc = r["headline"], r["corpus"], r["acceptance"]
    rec = h["top5_pick_recall_g3_plus"]
    brier = h["win_prob_brier"]
    lat = r["draft_step_latency"]
    eras = r["roster_eras"]["cloud9_kia_eras"]
    rows = [
        (
            "Technological Implementation",
            f"Streaming ETL with session split, `!` rollbacks and partial-state merge {anchor('src/fearlessroom/etl/parser.py', 'def parse_feed')}, "
            f"3-signal role inference {anchor('src/fearlessroom/etl/roles.py', 'def assign_roles')}, walk-forward backtest {anchor('src/fearlessroom/backtest.py', 'def walk_forward_weights')}",
            f"{c['total_series_scanned']} feeds streamed in {c['etl_wall_seconds']} s; {c['valid_series_count']} valid series, "
            f"{c['invalid_series_excluded']} invalid series and {c['invalid_sessions_dropped']} invalid sessions dropped; "
            f"role coverage {c['role_inference']['role_inference_coverage']}, spotcheck {c['role_inference']['role_spotcheck_50_accuracy']}",
        ),
        (
            "Design",
            f"Bo1/Bo3/Bo5 Fearless state machine {anchor('src/fearlessroom/engine/state_machine.py', 'class SeriesState')}, "
            f"Plan A / Plan B board {anchor('src/fearlessroom/api/server.py', 'def compare')} rendered in {anchor('web/src/components/BranchView.tsx', 'export function BranchView')}, "
            f"Fearless guard banner {anchor('web/src/App.tsx', 'export function RuleBannerView')}, API contract [`docs/api-contract.md`](docs/api-contract.md)",
            f"illegal Fearless suggestions {acc['illegal_fearless_violation_rate']['value']}; draft step recompute p95 {lat['p95_ms']} ms",
        ),
        (
            "Potential Impact",
            f"Cloud9 Kia roster-era Series Pool Stress Matrix {anchor('src/fearlessroom/etl/aggregate.py', 'def player_pool_cliffs')} "
            f"and Draft-to-14m Macro Receipt {anchor('src/fearlessroom/etl/aggregate.py', 'def macro_profile')}, "
            f"on screen in {anchor('web/src/components/StressMatrix.tsx', 'export function StressMatrix')} and {anchor('web/src/components/MacroDrawer.tsx', 'export function MacroDrawer')}",
            f"Cloud9 Kia: {c['cloud9_kia_series_count']} series, {c['cloud9_kia_games_count']} games, eras of "
            + " / ".join(str(e["games"]) for e in eras)
            + f" games; cross-era bleed {r['roster_eras']['cross_era_roster_bleed_count']}",
        ),
        (
            "Quality of the Idea",
            f"Pool Squeeze + Pinch-Pick asymmetric attrition {anchor('src/fearlessroom/engine/pool_squeeze.py', 'def pinch_scores')}, "
            f"Fearless-aware recommender {anchor('src/fearlessroom/engine/recommender.py', 'def recommend')}, "
            f"Pinch-Pick rail {anchor('web/src/components/PinchRail.tsx', 'export function PinchRail')}",
            f"Top-5 pick recall in Games 3-5 ({h['walk_forward_g3_plus_games']} games): {pct(rec['fearlessroom_engine'])} vs "
            f"{pct(rec['baseline_global_pick_rate'])} (B0) and {pct(rec['baseline_single_game_team'])} (B1)",
        ),
        (
            "Presentation",
            f"War room web UI {anchor('web/src/App.tsx', 'function Desktop')}, 390 px prep sheet {anchor('web/src/components/MobilePrep.tsx', 'export function MobilePrep')}, "
            f"1-page brief {anchor('web/src/components/PrepBrief.tsx', 'export function PrepBrief')}, Playwright checks at 1440 and 390 [`web/scripts/verify_ui.mjs`](web/scripts/verify_ui.mjs), live at [fearlessroom.vercel.app](https://fearlessroom.vercel.app), demo video (2:25) at [youtu.be/Vbc65iOTpZ0](https://youtu.be/Vbc65iOTpZ0)",
            f"win probability Brier {brier['fearlessroom_engine']} vs side baseline {brier['b2_side_baseline']}, ECE {h['win_prob_ece']}",
        ),
        (
            "Bonus: AI-Powered Workflow",
            "[`AI_SHOWCASE.md`](AI_SHOWCASE.md), [`.air/workflow-log.md`](.air/workflow-log.md), [`.junie/guidelines.md`](.junie/guidelines.md), shared `.idea/` run configurations",
            f"{c['games_by_number']['g3']} Game 3s, {c['games_by_number']['g4']} Game 4s, {c['games_by_number']['g5']} Game 5s parsed after the traps documented there",
        ),
    ]
    lines = ["| Official criterion | Where to look | Measured (bench/results.json) |", "|---|---|---|"]
    lines += [f"| {a} | {b} | {v} |" for a, b, v in rows]
    status = "all passed" if acc["all_passed"] else "NOT all passed"
    lines.append("")
    lines.append(
        f"Acceptance gate in `bench/results.json`: {sum(1 for v in acc.values() if isinstance(v, dict))} checks, {status}."
    )
    return "\n".join(lines)


def results_tables(r: dict) -> str:
    wf, ho = r["walk_forward_all_g3_plus"], r["holdout_2026_lcs_lec_g3_plus"]
    systems = [
        ("baseline_global_pick_rate", "B0 global pick rate"),
        ("baseline_single_game_team", "B1 single-game team frequency"),
        ("ablation_global_pick_rate_fearless_filtered", "B0 + Fearless filter (ablation)"),
        ("fearlessroom_engine", "FearlessRoom engine"),
    ]
    out = [
        f"**Primary: walk-forward, all Game 3-5 ({wf['n_games']} games, "
        f"{wf['slots']['fearlessroom_engine']['slots']['pick_g3_plus']} pick slots, {wf['slots']['fearlessroom_engine']['slots']['ban_g3_plus']} ban slots).**",
        "",
        "| System | Top-5 pick recall | Top-5 ban recall | Illegal Fearless suggestions |",
        "|---|---|---|---|",
    ]
    for key, label in systems:
        s = wf["slots"][key]
        out.append(
            f"| {label} | {pct(s['top5_pick_recall_g3_plus'])} | {pct(s['top5_ban_recall_g3_plus'])} | {pct(s['illegal_fearless_violation_rate'])} |"
        )
    allg = wf["all_games_slots"]
    out += [
        "",
        f"All games, same protocol: Top-5 pick recall in Games 1-2 is {pct(allg['fearlessroom_engine']['top5_pick_recall_g1_g2'])} "
        f"for the engine vs {pct(allg['baseline_global_pick_rate']['top5_pick_recall_g1_g2'])} for B0, so the gain is not only the Fearless filter.",
        "",
        f"**Secondary: 2026 holdout (weights fit on 2025 only; {ho['test_games']} test games, {ho['n_games_g3_plus']} in Games 3-5).**",
        "",
        "| System | Top-5 pick recall G3-5 | Top-5 ban recall G3-5 |",
        "|---|---|---|",
    ]
    for key, label in systems:
        s = ho["slots_g3_plus"][key]
        out.append(
            f"| {label} | {pct(s['top5_pick_recall_g3_plus'])} | {pct(s['top5_ban_recall_g3_plus'])} |"
        )
    w = wf["win_probability"]
    hw = ho["win_probability"]
    out += [
        "",
        f"**Win probability at the end of the draft ({w['n_games']} games walk-forward; {hw['n_games']} games 2026 holdout).**",
        "",
        "| Model | Brier | Log loss | Accuracy | ECE | Holdout Brier | Holdout ECE |",
        "|---|---|---|---|---|---|---|",
    ]
    for key, label in (
        ("baseline_side_prior", "Side prior (B2)"),
        ("baseline_single_game_team", "Team form (B1)"),
        ("fearlessroom_engine", "FearlessRoom engine"),
    ):
        m, hm = w[key], hw[key]
        out.append(
            f"| {label} | {m['brier']} | {m['log_loss']} | {pct(m['accuracy'])} | {m['ece']} | {hm['brier']} | {hm['ece']} |"
        )
    ff = r["external_falsification_check"]
    out += [
        "",
        f"External falsification check from the idea memo: Game 3-5 recall gain {ff['g3_plus_recall5_gain_pp']} pp (needs 3.0) and "
        f"Brier {ff['brier_engine']} vs side baseline {ff['brier_side_baseline']}: {'passed' if ff['passed'] else 'failed'}.",
    ]
    return "\n".join(out)


def render() -> None:
    r = json.loads(BENCH_RESULTS.read_text(encoding="utf-8"))
    text = README.read_text(encoding="utf-8")
    for name, body in (("MATRIX", matrix(r)), ("RESULTS", results_tables(r))):
        text = re.sub(
            rf"<!-- BENCH:{name}:START -->.*?<!-- BENCH:{name}:END -->",
            f"<!-- BENCH:{name}:START -->\n{body}\n<!-- BENCH:{name}:END -->",
            text,
            flags=re.S,
        )
    README.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    render()
