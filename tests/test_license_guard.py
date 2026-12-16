"""GRID license and hygiene guard, run against the real git index (offline)."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("submit_check", ROOT / "scripts" / "submit_check.py")
submit_check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(submit_check)


def test_grid_data_detector():
    for bad in [
        "lol/events_1_grid.jsonl.zst",
        "x/a.jsonl",
        "meta/teams.csv",
        "lol/series.csv",
        "cache.duckdb",
        "a.parquet",
        "data/cache/bench_games.json",
    ]:
        assert submit_check.is_grid_data(bad), bad
    for ok in ["data/aggregates/draft_series.json", "bench/results.json", "src/fearlessroom/etl/parser.py"]:
        assert not submit_check.is_grid_data(ok), ok


def test_no_grid_data_tracked_or_in_history():
    assert submit_check.check_data(submit_check.tracked_files()) == []


def test_gitignore_blocks_grid_data():
    ignore = (ROOT / ".gitignore").read_text()
    for pattern in ["*.zst", "*.jsonl", "*.parquet", "*.duckdb", "meta/", "series.csv", "data/cache/"]:
        assert pattern in ignore


def test_readme_number_extraction_ignores_code_dates_and_paths():
    text = "Recall 43.03% on 413 games (2026-10-03) see `src/x.py:12`\n```\n999.99\n```"
    assert submit_check.readme_numbers(text) == ["43.03", "413"]
    web = "see `web/src/App.tsx:228` at 1440 and 390, guard returns 422, 7.36% recall"
    assert submit_check.readme_numbers(web) == ["7.36"]


def test_numeric_leaves_cover_percent_renderings():
    leaves = submit_check.numeric_leaves({"a": 0.4303, "b": 1697})
    assert {"0.4303", "43.03", "1697"} <= leaves


def test_commit_identity_scan():
    ok = "ssang1105 ssang1105@users.noreply.github.com ssang1105 ssang1105@users.noreply.github.com feat: war room"
    assert submit_check.check_identities([ok]) == []
    handle = "cryp" + "to-mma"
    bad = [
        f"{handle} {handle}@users.noreply.github.com x x@users.noreply.github.com feat",
        "a someone@example.com a someone@example.com fix",
        "a a@users.noreply.github.com a a@users.noreply.github.com add " + "f-" + "lab notes",
    ]
    for line in bad:
        assert submit_check.check_identities([line]), line


def test_history_blob_audit_flags_large_aggregates_and_telemetry(monkeypatch):
    blobs = [
        ("a" * 40, "data/aggregates/player_pool_cliffs.json", 2_000_000),
        ("b" * 40, "bench/results.json", 9_000_000),
    ]
    errors = submit_check.check_history_blobs(blobs)
    assert len(errors) == 1 and "player_pool_cliffs" in errors[0]
