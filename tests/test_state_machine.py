import pytest

from fearlessroom.engine.state_machine import ORDER, STEPS_PER_GAME, DraftError, SeriesState, Workspace

CHAMPS = [f"Champ{i:02d}" for i in range(80)]


def play_game(state: SeriesState, champs: list[str]) -> SeriesState:
    for c in champs[:STEPS_PER_GAME]:
        state = state.apply(c)
    return state


def test_twenty_step_tournament_order_blue_first():
    state = SeriesState.start("A", "B", best_of=3)
    state = play_game(state, CHAMPS)
    labels = [a.label for a in state.current.actions]
    assert labels == [
        "BB1", "RB1", "BB2", "RB2", "BB3", "RB3",
        "BP1", "RP1", "RP2", "BP2", "BP3", "RP3",
        "RB4", "BB4", "RB5", "BB5",
        "RP4", "BP4", "BP5", "RP5",
    ]  # fmt: skip
    assert len(ORDER) == 20
    assert state.current.next_slot() is None


def test_red_side_can_hold_first_pick():
    state = SeriesState.start("A", "B", best_of=3, first_pick_side="red")
    assert state.current.next_slot() == (1, "ban", "red")
    state = play_game(state, CHAMPS)
    assert [a.side for a in state.current.actions if a.kind == "pick"][:3] == ["red", "blue", "blue"]


def test_fearless_lockout_is_symmetric_and_cumulative():
    state = play_game(SeriesState.start("A", "B", best_of=5), CHAMPS)
    g1_picks = set(state.current.picks())
    state = state.finish_game("A")
    assert state.locked() == g1_picks
    # a blue G1 pick is locked for red in G2 and vice versa
    for champ in g1_picks:
        assert state.check(champ) == "fearless_locked"
    state = play_game(state, CHAMPS[20:])
    state = state.finish_game("B")
    assert state.locked() == g1_picks | set(state.games[1].picks())
    assert len(state.locked()) == 20
    # bans are never locked
    assert not (set(state.games[0].bans()) & state.locked())


def test_illegal_actions_are_rejected_with_reason():
    pool = frozenset(CHAMPS)
    state = SeriesState.start("A", "B", champion_pool=pool).apply("Champ00")
    with pytest.raises(DraftError) as e:
        state.apply("Champ00")
    assert e.value.code == "already_banned"
    with pytest.raises(DraftError) as e:
        state.apply("NotAChampion")
    assert e.value.code == "unknown_champion"
    state = play_game(SeriesState.start("A", "B", champion_pool=pool), CHAMPS)
    with pytest.raises(DraftError) as e:
        state.apply("Champ79")
    assert e.value.code == "draft_complete"
    state = SeriesState.start("A", "B")
    for champ in CHAMPS[:7]:  # six bans, then blue's first pick
        state = state.apply(champ)
    with pytest.raises(DraftError) as e:
        state.apply(CHAMPS[6])
    assert e.value.code == "already_picked"


def test_series_ends_and_sides_alternate_to_loser():
    state = play_game(SeriesState.start("A", "B", best_of=3, blue_team="A"), CHAMPS)
    state = state.finish_game("A")
    assert state.current.blue_team == "B"  # loser takes blue by default
    state = play_game(state, CHAMPS[20:]).finish_game("A")
    assert state.finished
    with pytest.raises(DraftError) as e:
        state.apply("Champ70")
    assert e.value.code == "series_over"


def test_finish_requires_complete_draft_and_undo_works():
    state = SeriesState.start("A", "B").apply("Champ01")
    with pytest.raises(DraftError):
        state.finish_game("A")
    assert state.undo().current.actions == ()


def test_branches_are_independent():
    root = play_game(SeriesState.start("A", "B", best_of=5), CHAMPS).finish_game("A")
    ws = Workspace({"A": root})
    ws.fork("A", "B")
    ws.branches["A"] = ws.branches["A"].apply("Champ40")
    ws.branches["B"] = ws.branches["B"].apply("Champ41")
    assert ws.branches["A"].current.bans() == ["Champ40"]
    assert ws.branches["B"].current.bans() == ["Champ41"]
    assert root.current.actions == ()
    with pytest.raises(DraftError):
        ws.fork("A", "B")


def test_bo1_has_no_locks_and_bad_format_rejected():
    state = play_game(SeriesState.start("A", "B", best_of=1), CHAMPS).finish_game("B")
    assert state.finished
    with pytest.raises(DraftError):
        SeriesState.start("A", "B", best_of=4)
