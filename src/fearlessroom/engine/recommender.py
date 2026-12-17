"""Live draft engine: Top-5 picks/bans for the active slot with evidence, Pinch-Pick and win impact."""

from __future__ import annotations

import json
import time
from collections import Counter
from dataclasses import dataclass
from functools import cached_property

import numpy as np

from ..config import AGGREGATES_DIR
from ..corpus import LOW_SAMPLE_N, ROLES, GameRec, load_games, roster_eras
from .features import BAN_FEATURES, PICK_FEATURES, Slot, available, slot_features
from .history import History
from .model import predict_logistic, scores
from .pool_squeeze import pinch_scores, squeeze_report
from .state_machine import STEPS_PER_GAME, DraftError, SeriesState
from .winprob import WIN_FEATURES, win_features

Lineups = dict[str, dict[str, str]]  # team_id -> role -> player_id


@dataclass
class DraftEngine:
    history: History
    games: list[GameRec]
    pick_w: np.ndarray
    ban_w: np.ndarray
    win_w: np.ndarray

    @staticmethod
    def load(aggregates_dir=AGGREGATES_DIR) -> DraftEngine:
        games = load_games(aggregates_dir / "draft_series.json")
        champions = sorted(
            {d[3] for g in games for d in g.draft}
            | {p.champion for g in games for p in g.blue.players + g.red.players}
        )
        h = History(champions)
        for g in games:
            h.ingest(g)
        weights_path = aggregates_dir / "model_weights.json"
        if weights_path.exists():
            m = json.loads(weights_path.read_text(encoding="utf-8"))
            if (
                m["pick_features"] != list(PICK_FEATURES)
                or m["ban_features"] != list(BAN_FEATURES)
                or m["win_features"] != list(WIN_FEATURES)
            ):
                raise RuntimeError("model_weights.json is stale; run `make bench`")
            pick_w, ban_w, win_w = (np.array(m[k]) for k in ("pick_weights", "ban_weights", "win_weights"))
            if "early_form" in m and not any(
                t.networth15 is not None for g in games for t in (g.blue, g.red)
            ):
                h.set_early_form(m["early_form"]["champions"], m["early_form"]["teams"])
        else:  # before the first `make bench`: rank by global rate and side prior only
            pick_w = np.eye(len(PICK_FEATURES))[0]
            ban_w = np.eye(len(BAN_FEATURES))[0]
            win_w = np.zeros(len(WIN_FEATURES))
        return DraftEngine(h, games, pick_w, ban_w, win_w)

    # ------------------------------------------------------------------ lookups

    @cached_property
    def team_names(self) -> dict[str, str]:
        return {t.team_id: t.name for g in self.games for t in (g.blue, g.red)}

    @cached_property
    def player_names(self) -> dict[str, str]:
        return {p.player_id: p.name for g in self.games for t in (g.blue, g.red) for p in t.players}

    @cached_property
    def eras(self):
        return roster_eras(self.games)

    @cached_property
    def champion_pool(self) -> frozenset[str]:
        return frozenset(self.history.champions)

    @cached_property
    def champion_roles(self) -> dict[str, str]:
        """Most played role per champion across the corpus (champion picker filter)."""
        counts: dict[str, Counter] = {}
        for g in self.games:
            for p in g.blue.players + g.red.players:
                counts.setdefault(p.champion, Counter())[p.role] += 1
        return {c: n.most_common(1)[0][0] for c, n in sorted(counts.items())}

    @cached_property
    def series_games(self) -> dict[str, list[GameRec]]:
        out: dict[str, list[GameRec]] = {}
        for g in self.games:
            out.setdefault(g.series_id, []).append(g)
        for games in out.values():
            games.sort(key=lambda g: g.game_number)
        return out

    def replay_series(self, series_id: str, games_played: int, team_a: str | None = None) -> SeriesState:
        """Series state at the start of game `games_played + 1`, rebuilt from the real drafts and results."""
        series = self.series_games.get(series_id)
        if series is None:
            raise KeyError(series_id)
        if not 0 <= games_played < len(series):
            raise DraftError("bad_format", f"series {series_id} has {len(series)} games")
        first = series[0]
        ids = (first.blue.team_id, first.red.team_id)
        if team_a is not None and team_a not in ids:
            raise DraftError("unknown_team", f"{team_a!r} did not play series {series_id}")
        a = team_a or ids[0]
        b = ids[1] if a == ids[0] else ids[0]
        state = self.new_series(
            a, b, max(first.best_of, 1), first.blue.team_id, first.first_pick_side or "blue"
        )
        for idx, (prev, nxt) in enumerate(
            zip(series[:games_played], series[1 : games_played + 1], strict=True)
        ):
            for _seq, _kind, side, champ in prev.draft:
                state = state.apply(champ)
                if state.current.actions[-1].side != side:
                    raise DraftError("irregular_draft", f"game {prev.game_id} deviates from tournament order")
            winner = prev.blue.team_id if prev.blue.won else prev.red.team_id
            # Completed historical games replay their recorded order; the live open game uses
            # standard LoL tournament rules (Blue = First pick, Red = Counter-pick).
            nxt_fp = "blue" if idx == games_played - 1 else (nxt.first_pick_side or "blue")
            state = state.finish_game(winner, nxt.blue.team_id, nxt_fp)
        return state

    def latest_lineup(self, team_id: str) -> dict[str, str]:
        for g in reversed(self.games):
            side = g.side_of(team_id)
            if side:
                return {p.role: p.player_id for p in g.team(side).players}
        raise KeyError(team_id)

    def find_team(self, query: str) -> str:
        if query in self.team_names:
            return query
        q = query.strip().lower()
        hits = [tid for tid, name in self.team_names.items() if name.lower() == q] or [
            tid for tid, name in self.team_names.items() if q in name.lower()
        ]
        if not hits:
            raise KeyError(query)
        return hits[0]

    def new_series(
        self,
        team_a: str,
        team_b: str,
        best_of: int = 3,
        blue_team: str | None = None,
        first_pick_side: str = "blue",
    ) -> SeriesState:
        return SeriesState.start(
            team_a, team_b, best_of, blue_team, first_pick_side, True, self.champion_pool
        )

    # ------------------------------------------------------------------ core

    def _slot(self, state: SeriesState, lineups: Lineups) -> tuple[Slot, str]:
        nxt = state.current.next_slot()
        if nxt is None:
            raise DraftError("draft_complete", "no open slot in the current game")
        _step, kind, side = nxt
        g = state.current
        opp_side = "red" if side == "blue" else "blue"
        our, opp = (g.blue_team, g.red_team) if side == "blue" else (g.red_team, g.blue_team)
        slot = Slot(
            kind=kind,
            our_team=our,
            opp_team=opp,
            our_players=lineups.get(our) or self.latest_lineup(our),
            opp_players=lineups.get(opp) or self.latest_lineup(opp),
            our_picks=tuple(g.picks(side)),
            opp_picks=tuple(g.picks(opp_side)),
            used=frozenset(g.picks()) | frozenset(g.bans()),
            locked=state.locked(),
            game_number=g.game_number,
        )
        return slot, side

    def win_probability(
        self, state: SeriesState, lineups: Lineups, extra_pick: tuple[str, str] | None = None
    ) -> float:
        g = state.current
        blue_picks, red_picks = list(g.picks("blue")), list(g.picks("red"))
        if extra_pick:
            (blue_picks if extra_pick[0] == "blue" else red_picks).append(extra_pick[1])
        x = win_features(
            self.history,
            g.blue_team,
            g.red_team,
            lineups.get(g.blue_team) or self.latest_lineup(g.blue_team),
            lineups.get(g.red_team) or self.latest_lineup(g.red_team),
            tuple(blue_picks),
            tuple(red_picks),
            state.locked(),
        )
        return float(predict_logistic(self.win_w, x))

    def recommend(
        self, state: SeriesState, lineups: Lineups | None = None, top_k: int = 5, with_evidence: bool = True
    ) -> dict:
        lineups = lineups or {}
        h = self.history
        slot, side = self._slot(state, lineups)
        mask = available(h, slot, fearless_aware=True)
        X = slot_features(h, slot, mask)
        s = scores(self.pick_w if slot.kind == "pick" else self.ban_w, X)
        s = np.where(mask, s, -np.inf)
        order = np.argsort(-s)[:top_k]
        probs = np.exp(s - s[order[0]])
        share = probs / probs.sum()
        base_p = self.win_probability(state, lineups)
        names = [h.champions[i] for i in order]
        games_left = max(0, state.best_of - state.current.game_number)
        unavailable = set(slot.used) | set(slot.locked)
        pinch = pinch_scores(h, names, slot.our_players, slot.opp_players, unavailable, games_left)
        recs = []
        for rank, i in enumerate(order, 1):
            champ = h.champions[i]
            rec = {
                "rank": rank,
                "champion": champ,
                "model_share": round(float(share[i]), 4),
                "pinch": pinch.get(champ),
            }
            if slot.kind == "pick":
                p = self.win_probability(state, lineups, (side, champ))
                rec["blue_win_prob_if_picked"] = round(p, 4)
                rec["win_prob_delta_for_acting_side_pp"] = round(
                    100 * ((p - base_p) if side == "blue" else (base_p - p)), 2
                )
            if with_evidence:
                rec["evidence"] = self.evidence(champ, slot, "our" if slot.kind == "pick" else "opp")
            recs.append(rec)
        return {
            "game_number": state.current.game_number,
            "step": len(state.current.actions) + 1,
            "kind": slot.kind,
            "acting_side": side,
            "acting_team": slot.our_team,
            "blue_win_prob": round(base_p, 4),
            "fearless_locked": sorted(slot.locked),
            "recommendations": recs,
        }

    def evidence(self, champ: str, slot: Slot, whose: str) -> dict:
        h = self.history
        i = h.idx[champ]
        players = slot.our_players if whose == "our" else slot.opp_players
        team = slot.our_team if whose == "our" else slot.opp_team
        best_role = max(ROLES, key=lambda r: h.comfort(players.get(r), r)[i])
        pid = players.get(best_role)
        player_n = int(h.player_raw[pid][i]) if pid in h.player_raw else 0
        cites = (
            h.player_champ_series.get((pid, i))
            or h.team_champ_series.get((team, i))
            or h.champ_series.get(i)
            or []
        )[-5:]
        return {
            "n_games_field": int(len(h.champ_series.get(i, []))),
            "team": team,
            "team_picks_n": int(h.team_pick_raw[team][i]) if team in h.team_pick_raw else 0,
            "player": self.player_names.get(pid, pid),
            "player_role": best_role,
            "player_games_n": player_n,
            "player_wins_n": int(h.player_win_raw[pid][i]) if pid in h.player_win_raw else 0,
            "sample_series_ids": [c[0] for c in cites],
            "event_names": sorted({c[1] for c in cites}),
            "date_range": [cites[0][2], cites[-1][2]] if cites else None,
            "low_sample_warning": player_n < LOW_SAMPLE_N,
        }

    def squeeze(
        self,
        state: SeriesState,
        team_id: str,
        lineups: Lineups | None = None,
        *,
        carry_over_only: bool = False,
    ) -> dict:
        lineups = lineups or {}
        players = lineups.get(team_id) or self.latest_lineup(team_id)
        unavail = (
            set(state.locked()) | set(state.current.picks()) if carry_over_only else set(state.unavailable())
        )
        report = squeeze_report(self.history, players, unavail)
        for r in report["roles"].values():
            r["name"] = self.player_names.get(r["player_id"], r["player_id"])
        return report

    def pinch_pick_preview(
        self,
        state: SeriesState,
        our_team_id: str,
        lineups: Lineups | None = None,
        candidate_pool: int = 15,
    ) -> dict | None:
        """Top data-driven Pinch-Pick for `our_team_id` in the current game, evaluated on next-game Fearless locks."""
        g = state.current
        if state.finished or g.complete:
            return None
        lineups = lineups or {}
        h = self.history
        our_side = g.team_side(our_team_id)
        opp_side = "red" if our_side == "blue" else "blue"
        opp_team_id = g.red_team if our_side == "blue" else g.blue_team
        our_players = lineups.get(our_team_id) or self.latest_lineup(our_team_id)
        opp_players = lineups.get(opp_team_id) or self.latest_lineup(opp_team_id)
        slot = Slot(
            kind="pick",
            our_team=our_team_id,
            opp_team=opp_team_id,
            our_players=our_players,
            opp_players=opp_players,
            our_picks=tuple(g.picks(our_side)),
            opp_picks=tuple(g.picks(opp_side)),
            used=frozenset(g.picks()) | frozenset(g.bans()),
            locked=state.locked(),
            game_number=g.game_number,
        )
        mask = available(h, slot, fearless_aware=True)
        if not mask.any():
            return None
        X = slot_features(h, slot, mask)
        s = scores(self.pick_w, X)
        s = np.where(mask, s, -np.inf)
        top_n = min(candidate_pool, int(mask.sum()))
        order = np.argsort(-s)[:top_n]
        names = [h.champions[i] for i in order]
        carry_locks = set(state.locked()) | set(g.picks())
        games_left = max(1, state.best_of - g.game_number)
        pinch_map = pinch_scores(h, names, our_players, opp_players, carry_locks, games_left)
        best = max(
            names,
            key=lambda ch: (
                pinch_map[ch]["pinch_score"],
                pinch_map[ch]["opp_pool_loss_pp"],
                float(s[h.idx[ch]]),
            ),
        )
        pick_num = len(g.picks(our_side)) + 1
        label = f"{'BP' if our_side == 'blue' else 'RP'}{pick_num}"
        step = (7 if our_side == g.first_pick_side else 8) if pick_num == 1 else len(g.actions) + 1

        def _report(tid: str, unavail: set[str]) -> dict:
            players = lineups.get(tid) or self.latest_lineup(tid)
            rep = squeeze_report(h, players, unavail)
            for r in rep["roles"].values():
                r["name"] = self.player_names.get(r["player_id"], r["player_id"])
            return rep

        next_locks = carry_locks | {best}
        cur_unavail = set(state.unavailable()) | {best}
        return {
            "champion": best,
            "side": our_side,
            "label": label,
            "step": step,
            "team_id": our_team_id,
            "pinch": pinch_map[best],
            "locks_carried": len(next_locks),
            "pool_squeeze": {t: _report(t, cur_unavail) for t in (state.team_a, state.team_b)},
            "next_game_pool_squeeze": {t: _report(t, next_locks) for t in (state.team_a, state.team_b)},
        }


def replay_latency(engine: DraftEngine, games: list[GameRec], team_id: str, last_n_games: int = 25) -> dict:
    """Replay real drafts through the state machine; time apply + Top-5 recommend + win probability."""
    mine = [g for g in games if team_id in (g.blue.team_id, g.red.team_id)][-last_n_games:]
    by_series: dict[str, list[GameRec]] = {}
    for g in games:
        by_series.setdefault(g.series_id, []).append(g)
    times: list[float] = []
    replayed = 0
    for g in mine:
        series = sorted(by_series[g.series_id], key=lambda x: x.game_number)
        first = series[0]
        state = engine.new_series(
            first.blue.team_id,
            first.red.team_id,
            max(first.best_of, 1),
            first.blue.team_id,
            first.first_pick_side or "blue",
        )
        try:
            for prev in series:
                if len(prev.draft) != STEPS_PER_GAME:
                    raise DraftError("irregular_draft", prev.game_id)
                timed = prev.game_id == g.game_id
                for _seq, _kind, _side, champ in prev.draft:
                    t0 = time.perf_counter()
                    state = state.apply(champ)
                    if not state.current.complete:
                        engine.recommend(state, top_k=5, with_evidence=True)
                    if timed:
                        times.append((time.perf_counter() - t0) * 1000)
                if timed:
                    replayed += 1
                    break
                nxt = series[series.index(prev) + 1]
                winner = prev.blue.team_id if prev.blue.won else prev.red.team_id
                state = state.finish_game(winner, nxt.blue.team_id, nxt.first_pick_side or "blue")
        except DraftError:
            continue
    arr = np.array(times)
    return {
        "team_id": team_id,
        "games_replayed": replayed,
        "steps_timed": len(times),
        "p50_ms": round(float(np.percentile(arr, 50)), 2) if len(arr) else None,
        "p95_ms": round(float(np.percentile(arr, 95)), 2) if len(arr) else None,
        "max_ms": round(float(arr.max()), 2) if len(arr) else None,
    }
