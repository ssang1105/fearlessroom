from fearlessroom.etl.roles import assign_roles, player_signals, region


def test_region_buckets():
    assert region(1000, 9000) == "top"
    assert region(9000, 1000) == "bot"
    assert region(7400, 7500) == "mid"
    assert region(5000, 9500) == "jungle"
    assert region(500, 600) == "base"


def lane(x, y, n=6):
    return [(150 + 20 * i, x, y) for i in range(n)]


def test_three_signals_resolve_shuffled_players():
    # deliberately shuffled order: support, mid, top, jungle, bot
    signals = [
        player_signals(["World Atlas"], lane(11000, 1500), minions=20),
        player_signals(["Doran's Ring"], lane(7400, 7500), minions=150),
        player_signals(["Doran's Blade"], lane(1500, 10000), minions=140),
        player_signals(["Scorchclaw Pup"], lane(4000, 8000), minions=10),
        player_signals(["Doran's Blade"], lane(11500, 1800), minions=160),
    ]
    roles, margin = assign_roles(signals)
    assert roles == ["SUP", "MID", "TOP", "JNG", "BOT"]
    assert margin > 0


def test_player_prior_breaks_ties_without_positions():
    signals = [player_signals([], [], minions=100) for _ in range(5)]
    priors = [{r: 1.0} for r in ("MID", "TOP", "BOT", "SUP", "JNG")]
    roles, _ = assign_roles(signals, priors)
    assert roles == ["MID", "TOP", "BOT", "SUP", "JNG"]


def test_incomplete_team_is_not_assigned():
    assert assign_roles([player_signals([], [], 1)] * 4) == ([], 0.0)


def test_lane_swap_bot_is_the_laner_next_to_the_support():
    # 2025-style lane swap: the duo (AD carry + support) plays top lane, the top laner plays bot
    signals = [
        player_signals(["Doran's Shield"], lane(11000, 1500), minions=150),  # top laner, sent bot
        player_signals(["Doran's Blade"], lane(1500, 11000), minions=160),  # AD carry, in top lane
        player_signals(["World Atlas"], lane(1700, 10600), minions=20),
        player_signals(["Doran's Ring"], lane(7400, 7500), minions=150),
        player_signals(["Scorchclaw Pup"], lane(4000, 8000), minions=10),
    ]
    roles, margin = assign_roles(signals)
    assert roles == ["TOP", "BOT", "SUP", "MID", "JNG"]
    assert margin > 0
