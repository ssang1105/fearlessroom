import pytest
from fastapi.testclient import TestClient

from fearlessroom.api.server import create_app


@pytest.fixture(scope="module")
def client(aggregates_dir, bench_file):
    return TestClient(create_app(aggregates_dir, bench_file))


def test_health_meta_teams(client):
    assert client.get("/api/health").json()["status"] == "ok"
    meta = client.get("/api/meta").json()
    assert meta["manifest"]["total_valid_games"] > 0
    assert "not endorsed by Riot Games" in meta["disclaimer"]
    teams = client.get("/api/teams").json()
    assert {t["name"] for t in teams} == {"Team North", "Team South", "Team East"}


def test_scouting_and_macro_by_name_and_era(client):
    s = client.get("/api/teams/Team North/scouting").json()
    matrix = s["series_pool_stress_matrix"]["matrix"]
    assert set(matrix) == {"TOP", "JNG", "MID", "BOT", "SUP"}
    cliff = matrix["TOP"]["pool_cliff"]
    assert {"g1_g2", "g3_g5", "cliff_win_rate_pp", "evidence_series_ids_g3_plus"} <= cliff.keys()
    assert (
        cliff["g3_g5"]["win_rate_ci95"][0]
        <= cliff["g3_g5"]["win_rate_eb"]
        <= cliff["g3_g5"]["win_rate_ci95"][1]
    )
    m = client.get("/api/teams/t1/macro?era=all").json()["macro_receipt"]
    assert m["evidence"]["series_ids"] and "networth_diff_15" in m
    assert set(m["jungle_path_1m_4m"]["clusters"]["blue"]) == {"topside", "botside"}
    assert client.get("/api/teams/Nobody/macro").status_code == 404


def test_draft_session_actions_branches_and_compare(client):
    session = client.post("/api/draft/session", json={"team_a": "t1", "team_b": "t2", "best_of": 3})
    sid = session.json()["session_id"]
    rec = client.post("/api/draft/recommend", json={"session_id": sid}).json()
    assert rec["kind"] == "ban" and len(rec["recommendations"]) == 5
    assert "pool_squeeze" in rec
    first = rec["recommendations"][0]["champion"]
    r = client.post("/api/draft/action", json={"session_id": sid, "champion": first})
    assert r.status_code == 200
    bad = client.post("/api/draft/action", json={"session_id": sid, "champion": first})
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "already_banned"
    fork = client.post("/api/draft/branch", json={"session_id": sid, "from_branch": "A", "new_branch": "B"})
    assert fork.status_code == 200
    client.post("/api/draft/action", json={"session_id": sid, "branch": "B", "undo": True})
    board = client.get(f"/api/draft/compare?session_id={sid}").json()
    assert len(board["A"]["state"]["games"][0]["actions"]) == 1
    assert len(board["B"]["state"]["games"][0]["actions"]) == 0
    # Bans in the current game do not carry over into the next game under Fearless rules.
    assert board["A"]["locks_carried"] == 0
    assert board["B"]["locks_carried"] == 0
    assert board["A"]["next_game_pool_squeeze"] == board["B"]["next_game_pool_squeeze"]


def test_compare_pinch_preview_uses_real_pick_and_carry_over_locks(home_client):
    preset = home_client.get("/api/preset/default").json()
    seed = preset["seed"]
    out = home_client.post(
        "/api/draft/session",
        json={
            "team_a": "t1",
            "team_b": preset["opponent"]["id"],
            "best_of": preset["best_of"],
            "seed_series_id": seed["series_id"],
            "seed_games": seed["games_played"],
        },
    ).json()
    sid = out["session_id"]
    board = home_client.get(f"/api/draft/compare?session_id={sid}").json()
    assert board["A"]["locks_carried"] == 20
    preview = board["A"]["pinch_preview"]
    assert preview["locks_carried"] == 21
    assert preview["label"] in ("BP1", "RP1")
    assert preview["champion"] not in out["state"]["fearless_locked"]
    opp_id = preset["opponent"]["id"]
    base_pcts = [
        v["remaining_pool_pct"] for v in board["A"]["next_game_pool_squeeze"][opp_id]["roles"].values()
    ]
    next_pcts = [v["remaining_pool_pct"] for v in preview["next_game_pool_squeeze"][opp_id]["roles"].values()]
    assert sum(next_pcts) < sum(base_pcts)


def test_brief_and_bench(client):
    brief = client.get("/api/teams/t1/brief?vs=t2").json()
    assert brief["game1_target_bans_for_team"]["kind"] == "ban"
    assert brief["opponent_macro"]["games"] > 0
    assert client.get("/api/bench").json()["acceptance"]["all_passed"] is True


@pytest.fixture(scope="module")
def home_client(aggregates_dir, bench_file, tmp_path_factory):
    dist = tmp_path_factory.mktemp("dist")
    (dist / "assets").mkdir()
    (dist / "index.html").write_text("<!doctype html><title>FearlessRoom</title>")
    (dist / "assets" / "app.js").write_text("console.log(1)")
    return TestClient(create_app(aggregates_dir, bench_file, dist, home_team="t1"))


def test_preset_seeds_a_real_series_mid_way(home_client):
    preset = home_client.get("/api/preset/default").json()
    seed = preset["seed"]
    assert preset["team"]["id"] == "t1" and seed["games_played"] == 2 and seed["games_in_series"] == 3
    r = home_client.post(
        "/api/draft/session",
        json={
            "team_a": "t1",
            "team_b": preset["opponent"]["id"],
            "seed_series_id": seed["series_id"],
            "seed_games": seed["games_played"],
        },
    ).json()
    state = r["state"]
    real = home_client.get(f"/api/series/{seed['series_id']}").json()
    real_picks = {c for g in real["games"][:2] for side in ("blue", "red") for c in g[side]["picks"]}
    assert set(state["fearless_locked"]) == real_picks and len(real_picks) == 20
    assert [g["game_number"] for g in state["games"]] == [1, 2, 3]
    assert state["games"][2]["blue_team"] == real["games"][2]["blue"]["team_id"]
    assert state["games"][2]["first_pick_side"] == "blue"
    assert state["next_slot"] == {"step": 1, "kind": "ban", "side": "blue"}
    assert isinstance(seed["opening_bans"], list)
    locked = home_client.post(
        "/api/draft/action", json={"session_id": r["session_id"], "champion": state["fearless_locked"][0]}
    )
    assert locked.status_code == 422 and locked.json()["detail"]["code"] == "fearless_locked"


def test_preset_vs_team_and_unknown_series(home_client):
    assert home_client.get("/api/preset/default?vs=t3").json()["opponent"]["name"] == "Team East"
    assert home_client.get("/api/series/nope").status_code == 404
    bad = home_client.post(
        "/api/draft/session", json={"team_a": "t1", "team_b": "t2", "seed_series_id": "nope"}
    )
    assert bad.status_code == 404
    meta = home_client.get("/api/meta").json()
    assert set(meta["champion_roles"].values()) <= {"TOP", "JNG", "MID", "BOT", "SUP"}


def test_web_app_is_served_next_to_the_api(home_client):
    assert "FearlessRoom" in home_client.get("/").text
    assert "FearlessRoom" in home_client.get("/some/deep/link").text
    assert home_client.get("/assets/app.js").status_code == 200
    assert home_client.get("/api/nope").status_code == 404
    assert home_client.get("/api/health").json()["status"] == "ok"


def test_cache_headers(home_client):
    assert home_client.get("/assets/app.js").headers["cache-control"] == "public, max-age=31536000, immutable"
    assert home_client.get("/").headers["cache-control"] == "no-cache"
    assert home_client.get("/api/health").headers["cache-control"] == "no-cache"


def test_series_receipt_from_public_summary(home_client):
    sid = home_client.get("/api/preset/default").json()["seed"]["series_id"]
    s = home_client.get(f"/api/series/{sid}").json()
    g = s["games"][0]
    assert len(s["date"]) == 10 and s["format"].startswith("best-of-")
    assert len(g["draft"]) == 20 and g["draft"][0][0] == 1
    assert {"team_id", "name", "won", "picks", "bans", "players"} <= g["blue"].keys()
    assert "game_id" not in g and "duration_s" not in g


def _cold(aggregates_dir, bench_file):
    """A fresh process with no sessions in memory: a new serverless instance."""
    return TestClient(create_app(aggregates_dir, bench_file, home_team="t1"))


def test_snapshot_hydrates_action_branch_recommend_compare_on_cold_instances(
    aggregates_dir, bench_file, home_client
):
    preset = home_client.get("/api/preset/default").json()
    warm = _cold(aggregates_dir, bench_file)
    out = warm.post(
        "/api/draft/session",
        json={
            "team_a": "t1",
            "team_b": preset["opponent"]["id"],
            "best_of": preset["best_of"],
            "seed_series_id": preset["seed"]["series_id"],
            "seed_games": preset["seed"]["games_played"],
        },
    ).json()
    sid, snap = out["session_id"], out["session_snapshot"]
    assert snap["v"] == 1 and len(snap["branches"]["A"]) == 3
    locked = out["state"]["fearless_locked"]

    # Without a snapshot a cold instance still answers 404, exactly as before.
    assert (
        _cold(aggregates_dir, bench_file).post("/api/draft/action", json={"session_id": sid}).status_code
        == 404
    )

    # Fearless guard holds on a replayed session.
    guard = _cold(aggregates_dir, bench_file).post(
        "/api/draft/action", json={"session_id": sid, "session_snapshot": snap, "champion": locked[0]}
    )
    assert guard.status_code == 422 and guard.json()["detail"]["code"] == "fearless_locked"

    rec = _cold(aggregates_dir, bench_file).post(
        "/api/draft/recommend", json={"session_id": sid, "session_snapshot": snap}
    )
    warm_rec = warm.post("/api/draft/recommend", json={"session_id": sid}).json()
    assert rec.status_code == 200 and rec.json()["recommendations"] == warm_rec["recommendations"]

    first = warm_rec["recommendations"][0]["champion"]
    cold_act = (
        _cold(aggregates_dir, bench_file)
        .post("/api/draft/action", json={"session_id": sid, "session_snapshot": snap, "champion": first})
        .json()
    )
    warm_act = warm.post("/api/draft/action", json={"session_id": sid, "champion": first}).json()
    assert cold_act["state"] == warm_act["state"]
    assert cold_act["session_snapshot"] == warm_act["session_snapshot"]
    snap = cold_act["session_snapshot"]

    fork = (
        _cold(aggregates_dir, bench_file)
        .post("/api/draft/branch", json={"session_id": sid, "session_snapshot": snap, "new_branch": "B"})
        .json()
    )
    assert set(fork["session_snapshot"]["branches"]) == {"A", "B"}
    snap = fork["session_snapshot"]

    undo = (
        _cold(aggregates_dir, bench_file)
        .post(
            "/api/draft/action",
            json={"session_id": sid, "session_snapshot": snap, "branch": "B", "undo": True},
        )
        .json()
    )
    board = (
        _cold(aggregates_dir, bench_file)
        .post("/api/draft/compare", json={"session_id": sid, "session_snapshot": undo["session_snapshot"]})
        .json()
    )
    assert len(board["A"]["state"]["games"][2]["actions"]) == 1
    assert len(board["B"]["state"]["games"][2]["actions"]) == 0
    assert board["A"]["state"]["fearless_locked"] == locked


def test_stale_instance_prefers_the_client_snapshot(aggregates_dir, bench_file):
    stale = _cold(aggregates_dir, bench_file)
    out = stale.post("/api/draft/session", json={"team_a": "t1", "team_b": "t2", "best_of": 3}).json()
    sid = out["session_id"]
    champ = stale.post("/api/draft/recommend", json={"session_id": sid}).json()["recommendations"][0]
    # Another instance moved the session on; this instance still holds the old copy.
    moved = (
        _cold(aggregates_dir, bench_file)
        .post(
            "/api/draft/action",
            json={
                "session_id": sid,
                "session_snapshot": out["session_snapshot"],
                "champion": champ["champion"],
            },
        )
        .json()
    )
    board = stale.post(
        "/api/draft/compare", json={"session_id": sid, "session_snapshot": moved["session_snapshot"]}
    ).json()
    assert len(board["A"]["state"]["games"][0]["actions"]) == 1


def test_snapshot_cannot_smuggle_an_illegal_draft(aggregates_dir, bench_file):
    app = _cold(aggregates_dir, bench_file)
    out = app.post("/api/draft/session", json={"team_a": "t1", "team_b": "t2", "best_of": 3}).json()
    snap = out["session_snapshot"]
    champ = app.post("/api/draft/recommend", json={"session_id": out["session_id"]}).json()
    name = champ["recommendations"][0]["champion"]
    snap["branches"]["A"][0]["champions"] = [name, name]  # same champion banned twice
    bad = _cold(aggregates_dir, bench_file).post(
        "/api/draft/compare", json={"session_id": out["session_id"], "session_snapshot": snap}
    )
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "bad_snapshot"
    junk = _cold(aggregates_dir, bench_file).post(
        "/api/draft/recommend", json={"session_id": "x", "session_snapshot": {"v": 1}}
    )
    assert junk.status_code == 422 and junk.json()["detail"]["code"] == "bad_snapshot"
