import json
import sys
from collections import Counter
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))

from synthetic import make_series  # noqa: E402

from fearlessroom.etl.aggregate import write_aggregates  # noqa: E402


@pytest.fixture(scope="session")
def synthetic_series():
    return make_series()


@pytest.fixture(scope="session")
def aggregates_dir(tmp_path_factory, synthetic_series):
    out = tmp_path_factory.mktemp("aggregates")
    stats = {
        "rollbacks": Counter({"team-!picked-character": 1}),
        "unmatched_rollbacks": Counter(),
        "draft_event_vs_state_mismatch": 0,
        "games_missing_gold15": 0,
        "invalid_games": 0,
    }
    roles = {
        "role_inference_coverage": 1.0,
        "role_spotcheck_50_accuracy": 1.0,
        "role_spotcheck_mismatches": [],
    }
    write_aggregates(synthetic_series, stats, roles, 0.5, 0.4, out, out.parent / "cache")
    return out


@pytest.fixture(scope="session")
def cache_dir(aggregates_dir):
    return aggregates_dir.parent / "cache"


@pytest.fixture(scope="session")
def bench_file(tmp_path_factory):
    path = tmp_path_factory.mktemp("bench") / "results.json"
    path.write_text(json.dumps({"headline": {"synthetic": True}, "acceptance": {"all_passed": True}}))
    return path


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """The suite must pass offline: any outbound socket connection fails the test."""
    import socket

    def refuse(*_args, **_kwargs):
        raise RuntimeError("network access attempted during tests")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
