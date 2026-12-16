"""Terminal entry points.

fearlessroom scout --team "Cloud9 Kia" [--era latest]
fearlessroom simulate --team-a "Cloud9 Kia" --team-b "Team Liquid" [--best-of 5] [--games 3]
fearlessroom serve [--port 8000]
"""

from __future__ import annotations

import argparse
import json

from .config import AGGREGATES_DIR
from .engine.recommender import DraftEngine


def scout(args: argparse.Namespace) -> None:
    eng = DraftEngine.load()
    tid = eng.find_team(args.team)
    eras = json.loads((AGGREGATES_DIR / "player_pool_cliffs.json").read_text(encoding="utf-8"))[
        "team_eras"
    ].get(tid, [])
    macro = json.loads((AGGREGATES_DIR / "team_macro_profiles.json").read_text(encoding="utf-8"))["teams"][
        tid
    ]
    era = eras[-1] if args.era == "latest" else next(e for e in eras if e["era_id"] == args.era)
    print(
        f"{eng.team_names[tid]} ({tid})  era {era['era_id']}  {era['start'][:10]} .. {era['end'][:10]}  games={era['games']}"
    )
    print(f"events: {', '.join(era['events'])}")
    print()
    print(
        f"{'role':4} {'player':12} {'depth':>5} {'G1-2 WR':>14} {'G3-5 WR':>14} {'cliff':>7} {'laneGD15 G1-2':>14} {'G3-5':>8}  top comfort"
    )
    for role, m in era["matrix"].items():
        c = m["pool_cliff"]
        e, lt = c["g1_g2"], c["g3_g5"]
        flag = " (low n)" if c["low_sample"] else ""
        top = ", ".join(f"{x['champion']} {x['n']}" for x in m["top_champions"][:4])
        print(
            f"{role:4} {m['name']:12} {m['pool_depth']:>5} "
            f"{e['win_rate_eb']:>6.3f} n={e['n']:<5} {lt['win_rate_eb']:>6.3f} n={lt['n']:<5} "
            f"{c['cliff_win_rate_pp']:>+6.1f} {_num(e['lane_gd15']['mean']):>14} {_num(lt['lane_gd15']['mean']):>8}  {top}{flag}"
        )
    prof = next((p for p in macro["eras"] if p["era_id"] == era["era_id"]), macro["overall"])
    obj = prof["objectives_by_14m"]
    print()
    print(
        f"macro (same era, n={prof['games']}): first blood {prof['first_blood']['rate_eb']:.3f}  "
        f"grubs@14 {obj['void_grubs_avg_ours']} vs {obj['void_grubs_avg_theirs']}  "
        f"first dragon {obj['first_dragon_rate']}  netWorth diff@15 mean {prof['networth_diff_15'].get('mean')}"
    )
    print(f"receipts: {', '.join(prof['evidence']['series_ids'][-8:])}")


def _num(v: float | None) -> str:
    return "-" if v is None else f"{v:+.0f}"


def simulate(args: argparse.Namespace) -> None:
    """Self-play: both teams take the engine's top choice each step, then the actual series continues
    under Fearless locks. Shows how pools shrink game over game."""
    eng = DraftEngine.load()
    a, b = eng.find_team(args.team_a), eng.find_team(args.team_b)
    state = eng.new_series(a, b, args.best_of, blue_team=a)
    for _ in range(min(args.games, args.best_of)):
        g = state.current
        print(
            f"\n=== Game {g.game_number}: blue {eng.team_names[g.blue_team]} vs red {eng.team_names[g.red_team]} ==="
        )
        print(f"Fearless locked ({len(state.locked())}): {', '.join(sorted(state.locked())) or '-'}")
        while not state.current.complete:
            rec = eng.recommend(state, top_k=3, with_evidence=False)
            top = rec["recommendations"]
            choice = top[0]["champion"]
            alts = ", ".join(r["champion"] for r in top[1:])
            print(
                f"  {rec['step']:>2} {rec['acting_side']:4} {rec['kind']:4} {choice:14} (alt: {alts})  "
                f"blue win {rec['blue_win_prob']:.3f}"
            )
            state = state.apply(choice)
        p = eng.win_probability(state, {})
        print(f"  final blue win probability {p:.3f}")
        for team in (a, b):
            sq = eng.squeeze(state, team)
            print(
                f"  {eng.team_names[team]}: tightest role {sq['tightest_role']} {sq['tightest_remaining_pct']}% of comfort pool still open"
            )
        if state.current.game_number == state.best_of:
            break
        winner = g.blue_team if p >= 0.5 else g.red_team
        state = state.finish_game(winner)
        if state.finished:
            break


def serve(args: argparse.Namespace) -> None:
    import uvicorn

    uvicorn.run("fearlessroom.api.server:app", host=args.host, port=args.port)


def main() -> None:
    parser = argparse.ArgumentParser(prog="fearlessroom")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("scout", help="Series Pool Stress Matrix + macro receipt for one team")
    p.add_argument("--team", required=True)
    p.add_argument("--era", default="latest")
    p.set_defaults(fn=scout)
    p = sub.add_parser("simulate", help="engine self-play over a Fearless series")
    p.add_argument("--team-a", required=True)
    p.add_argument("--team-b", required=True)
    p.add_argument("--best-of", type=int, default=5)
    p.add_argument("--games", type=int, default=3)
    p.set_defaults(fn=simulate)
    p = sub.add_parser("serve", help="run the REST API")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.set_defaults(fn=serve)
    args = parser.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
