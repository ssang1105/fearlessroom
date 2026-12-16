"""License boundary: tracked `draft_series.json` holds public draft information only, yet replays
every game exactly; per-game GRID telemetry lives only in the gitignored cache."""

import json
from pathlib import Path

import pytest

from fearlessroom.corpus import load_games
from fearlessroom.engine.history import History
from fearlessroom.engine.recommender import DraftEngine

ROOT = Path(__file__).resolve().parents[1]
FORBIDDEN_KEYS = ("networth15", "game_id", "started_at", "duration_s", "macro", "scheduled_start")


def _keys(obj) -> set[str]:
    if isinstance(obj, dict):
        return set(obj) | {k for v in obj.values() for k in _keys(v)}
    if isinstance(obj, list):
        return {k for v in obj for k in _keys(v)}
    return set()


def test_public_summary_has_no_telemetry(aggregates_dir):
    payload = json.loads((aggregates_dir / "draft_series.json").read_text())
    assert not _keys(payload["series"]) & set(FORBIDDEN_KEYS)
    assert all(len(s["date"]) == 10 for s in payload["series"])


def test_public_summary_replays_the_same_drafts_as_the_cache(aggregates_dir, cache_dir):
    public = {(g.series_id, g.game_number): g for g in load_games(aggregates_dir / "draft_series.json")}
    full = load_games(cache_dir / "bench_games.json")
    assert len(public) == len(full) > 0
    for f in full:
        g = public[(f.series_id, f.game_number)]
        assert g.draft == f.draft and g.first_pick_side == f.first_pick_side and g.best_of == f.best_of
        for side in ("blue", "red"):
            a, b = g.team(side), f.team(side)
            assert (a.team_id, a.name, a.won, a.picks, a.bans) == (b.team_id, b.name, b.won, b.picks, b.bans)
            assert [(p.player_id, p.role, p.champion) for p in a.players] == [
                (p.player_id, p.role, p.champion) for p in b.players
            ]
            assert a.networth15 is None and b.networth15 is not None


def test_cache_records_drop_unused_player_networth(cache_dir):
    payload = json.loads((cache_dir / "bench_games.json").read_text())
    players = [
        p for s in payload["series"] for g in s["games"] for t in g["teams"].values() for p in t["players"]
    ]
    assert players and all("networth15" not in p for p in players)


def test_early_form_override_feeds_the_live_engine(aggregates_dir, cache_dir, tmp_path):
    full = load_games(cache_dir / "bench_games.json")
    h = History(sorted({d[3] for g in full for d in g.draft}))
    for g in full:
        h.ingest(g)
    form = h.early_form()
    assert form["teams"] and any(form["champions"].values())
    live = History(h.champions)
    live.set_early_form(form["champions"], form["teams"])
    assert live.team_early("t1") == pytest.approx(h.team_early("t1"), abs=1e-5)
    assert live.champ_early() == pytest.approx(h.champ_early(), abs=1e-5)
    eng = DraftEngine.load(aggregates_dir)  # no model_weights.json: no override, still serves
    assert eng.history.early_override is None


@pytest.mark.skipif(not (ROOT / "data/aggregates/draft_series.json").exists(), reason="no tracked aggregates")
def test_tracked_public_summary_is_compact_and_telemetry_free():
    path = ROOT / "data/aggregates/draft_series.json"
    assert path.stat().st_size < 1_000_000
    payload = json.loads(path.read_text())
    assert not _keys(payload["series"]) & set(FORBIDDEN_KEYS)
