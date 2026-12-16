"""Streaming parser edge cases, on SYNTHETIC GRID-shaped envelopes (no licensed data)."""

from synthetic import champ, env, ev, full_state, game_state, partial, team

from fearlessroom.etl.parser import parse_feed
from fearlessroom.etl.records import build_series
from fearlessroom.etl.state import merge_state

ROW = {"series_id": "1", "event": "Synthetic", "stage": "S", "scheduled_start": "2025-01-01T00:00:00Z"}


def draft_actions(names):
    return [
        {
            "sequenceNumber": i + 1,
            "type": "pick",
            "drafter": {"id": "A" if i % 2 == 0 else "B"},
            "draftable": {"name": n},
        }
        for i, n in enumerate(names)
    ]


def test_merge_keeps_known_values_when_partial_sends_none():
    base = {"teams": [{"id": "A", "name": "Alpha", "netWorth": 10}]}
    merge_state(base, {"teams": [{"id": "A", "name": None, "netWorth": 20}, {"id": "B", "name": "Bravo"}]})
    assert base["teams"][0] == {"id": "A", "name": "Alpha", "netWorth": 20}
    assert base["teams"][1]["name"] == "Bravo"


def test_pick_rollback_removes_the_latest_matching_pick():
    feed = [
        env(
            1,
            ev("grid-started-feed", {}, {}),
            ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True),
        ),
        env(2, ev("team-picked-character", team("A"), champ("Ahri"), partial("g1", 0))),
        env(3, ev("team-!picked-character", team("A"), champ("Ahri"), partial("g1", 0))),
        env(4, ev("team-picked-character", team("A"), champ("Zed"), partial("g1", 0))),
    ]
    (session,) = parse_feed(feed)
    assert [e.target_name for e in session.games["g1"].draft()] == ["Zed"]
    assert session.rollbacks["team-!picked-character"] == 1
    assert not session.unmatched_rollbacks


def test_rollback_matches_across_game_ids_newest_first():
    feed = [
        env(1, ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True)),
        env(2, ev("team-banned-character", team("A"), champ("Yone"), partial("g1", 0))),
        env(3, ev("team-banned-character", team("A"), champ("Yone"), partial("g2", 0))),
        # the partial state names g1, but the ban being undone is the newer one in g2
        env(4, ev("team-!banned-character", team("A"), champ("Yone"), partial("g1", 0))),
    ]
    (session,) = parse_feed(feed)
    assert [e.target_name for e in session.games["g1"].draft()] == ["Yone"]
    assert session.games["g2"].draft() == []


def test_started_game_rollback_keeps_draft_but_drops_in_game_events():
    buy = {"type": "player", "id": "p1", "state": {"id": "p1", "teamId": "A"}}
    item = {"type": "item", "id": "i1", "state": {"name": "World Atlas"}}
    feed = [
        env(1, ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True)),
        env(2, ev("team-picked-character", team("A"), champ("Ahri"), partial("g1", 0))),
        env(3, ev("player-purchased-item", buy, item, partial("g1", 5))),
        env(4, ev("series-!started-game", {}, {"type": "game", "id": "g1"}, partial("g1", 5))),
    ]
    (session,) = parse_feed(feed)
    assert [e.target_name for e in session.games["g1"].draft()] == ["Ahri"]
    assert session.games["g1"].early_items() == {}
    assert session.rolled_back_games == ["g1"]


def test_purchase_rollback_hides_the_item():
    buy = {"type": "player", "id": "p1", "state": {"id": "p1", "teamId": "A"}}
    item = {"type": "item", "id": "i1", "state": {"name": "World Atlas"}}
    feed = [
        env(1, ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True)),
        env(2, ev("player-purchased-item", buy, item, partial("g1", 5))),
        env(3, ev("player-!purchased-item", buy, item, partial("g1", 6))),
    ]
    (session,) = parse_feed(feed)
    assert session.games["g1"].early_items() == {}


def test_networth_snapshot_at_15_uses_networth_not_money():
    feed = [env(1, ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True))]
    seq = 2
    for clock in range(60, 901, 60):
        teams = [
            {"id": "A", "netWorth": clock * 10, "money": 5},
            {"id": "B", "netWorth": clock * 9, "money": 7},
        ]
        feed.append(env(seq, ev("game-set-gameClock", {}, {}, partial("g1", clock, teams))))
        seq += 1
    feed.append(env(seq, ev("game-set-gameClock", {}, {}, partial("g1", 960))))
    (session,) = parse_feed(feed)
    assert session.games["g1"].snapshot15 == {"A": 9000, "B": 8100}


def test_feed_gap_before_14_minutes_skips_snapshot():
    feed = [
        env(1, ev("series-started-game", {}, {}, full_state([game_state("g1", 0)]), True)),
        env(2, ev("game-set-gameClock", {}, {}, partial("g1", 300))),
        env(3, ev("game-set-gameClock", {}, {}, partial("g1", 1200))),
    ]
    (session,) = parse_feed(feed)
    assert session.games["g1"].snapshot15 == {}


def test_dual_session_file_keeps_the_valid_session_only():
    done = game_state("g1", 1800, finished=True, draft=draft_actions(["Ahri", "Zed"]))
    feed = [
        env(1, ev("grid-started-feed", {}, {})),
        env(2, ev("series-ended-game", {}, {}, full_state([done], valid=True), True)),
        env(3, ev("grid-ended-feed", {}, {})),
        # second session: sequence restarts, empty games, ends invalid
        env(1, ev("grid-started-feed", {}, {})),
        env(2, ev("series-ended-game", {}, {}, full_state([], valid=False), True)),
        env(3, ev("grid-ended-feed", {}, {})),
    ]
    sessions = parse_feed(feed)
    assert [s.valid for s in sessions] == [True, False]
    out = build_series(ROW, sessions)
    series = out["series"]
    assert series["valid"] and series["session_used"] == 1
    assert series["dropped_sessions"] == [{"session": 2, "valid": False}]
    assert [g["game_number"] for g in series["games"]] == [1]
    assert series["games"][0]["teams"]["blue"]["picks"] == ["Ahri"]


def test_invalid_series_is_excluded_and_counted():
    done = game_state("g1", 1800, finished=True)
    feed = [env(1, ev("series-ended-game", {}, {}, full_state([done], valid=False), True))]
    out = build_series(ROW, parse_feed(feed))
    assert not out["series"]["valid"]
    assert out["stats"]["invalid_games"] == 1
