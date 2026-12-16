import numpy as np
import pytest

from fearlessroom.corpus import eb_interval, eb_rate, load_games, mean_interval, roster_eras
from fearlessroom.engine.history import History
from fearlessroom.engine.model import fit_conditional_logit, fit_logistic, predict_logistic
from fearlessroom.engine.pool_squeeze import pinch_scores, role_pool
from fearlessroom.engine.recommender import DraftEngine


@pytest.fixture(scope="module")
def games(aggregates_dir):
    return load_games(aggregates_dir / "draft_series.json")


@pytest.fixture(scope="module")
def history(games):
    h = History(sorted({d[3] for g in games for d in g.draft}))
    for g in games:
        h.ingest(g)
    return h


def test_empirical_bayes_shrinks_small_samples():
    assert eb_rate(2, 2, 0.5) == pytest.approx((2 + 2.5) / 7)  # 2/2 wins is not 100%
    assert abs(eb_rate(80, 100, 0.5) - 0.8) < 0.02  # large n barely moves
    lo, hi = eb_interval(2, 2, 0.5)
    assert lo < 0.5 < hi
    assert mean_interval([]) == {"n": 0, "mean": None, "ci95": None}
    assert mean_interval([10.0, 20.0])["mean"] == 15.0


def test_comfort_falls_back_to_role_prior_for_unknown_player(history):
    prior = history.role_share()[0]
    assert np.allclose(history.comfort(None, "TOP"), prior)
    known = history.comfort("n_top", "TOP")
    assert (
        known.argmax() == history.idx["Champ00"]
    )  # synthetic players favour the first champion of their pool
    assert known.sum() == pytest.approx(1.0, abs=1e-6)


def test_pool_squeeze_drops_when_comfort_champions_are_locked(history):
    free = role_pool(history, "n_top", "TOP", set())
    squeezed = role_pool(history, "n_top", "TOP", {"Champ00", "Champ01"})
    assert free["remaining_pool_pct"] == pytest.approx(100.0)
    assert squeezed["remaining_pool_pct"] < free["remaining_pool_pct"] - 30
    assert squeezed["top_comfort"][0]["status"] == "locked_or_used"


def test_pinch_pick_is_asymmetric(history):
    ours = {"TOP": "n_top", "JNG": "n_jng", "MID": "n_mid", "BOT": "n_bot", "SUP": "n_sup"}
    theirs = {"TOP": "s_top", "JNG": "s_jng", "MID": "s_mid", "BOT": "s_bot", "SUP": "s_sup"}
    out = pinch_scores(history, ["Champ00"], ours, theirs, set(), games_left_after_this=2)
    p = out["Champ00"]
    assert p["opp_role_hit"] == "TOP" and p["our_role_hit"] == "TOP"
    assert p["pinch_score"] == pytest.approx(p["asymmetric_attrition_pp"] * 2, abs=0.11)


def test_roster_eras_never_mix_lineups(games):
    eras = roster_eras(games)
    by_id = {g.game_id: g for g in games}
    for team_id, team_eras in eras.items():
        for era in team_eras:
            assert all(
                by_id[gid].team(by_id[gid].side_of(team_id)).lineup == era.lineup for gid in era.game_ids
            )


def test_conditional_logit_recovers_signal():
    rng = np.random.default_rng(0)
    S, F, C = 400, 2, 10
    X = rng.normal(size=(S, F, C)).astype(np.float32)
    true_w = np.array([2.0, 0.0])
    p = np.exp(np.einsum("f,sfc->sc", true_w, X))
    y = np.array([rng.choice(C, p=row / row.sum()) for row in p])
    w = fit_conditional_logit(X, np.ones((S, C), dtype=bool), y, l2=0.1)
    assert w[0] > 1.5 and abs(w[1]) < 0.5


def test_logistic_regression_is_calibrated_on_easy_data():
    rng = np.random.default_rng(1)
    x = rng.normal(size=500)
    y = (rng.random(500) < 1 / (1 + np.exp(-2 * x))).astype(float)
    X = np.column_stack([np.ones(500), x])
    w = fit_logistic(X, y, l2=0.1)
    assert 1.5 < w[1] < 2.6
    assert predict_logistic(w, X).mean() == pytest.approx(y.mean(), abs=0.02)


def test_recommender_never_suggests_locked_or_used_champions(aggregates_dir):
    eng = DraftEngine.load(aggregates_dir)
    state = eng.new_series("t1", "t2", best_of=3)
    while not state.current.complete:
        state = state.apply(
            eng.recommend(state, top_k=1, with_evidence=False)["recommendations"][0]["champion"]
        )
    state = state.finish_game("t1")
    locked = state.locked()
    assert len(locked) == 10
    for _ in range(20):
        rec = eng.recommend(state, top_k=5)
        names = {r["champion"] for r in rec["recommendations"]}
        assert not names & (locked | set(state.current.picks()) | set(state.current.bans()))
        ev = rec["recommendations"][0]["evidence"]
        assert {
            "n_games_field",
            "sample_series_ids",
            "event_names",
            "date_range",
            "low_sample_warning",
        } <= ev.keys()
        state = state.apply(rec["recommendations"][0]["champion"])
    assert 0.0 < eng.win_probability(state, {}) < 1.0
