"""Filesystem locations. GRID data always lives outside the repo (license requirement)."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
AGGREGATES_DIR = REPO_ROOT / "data" / "aggregates"
CACHE_DIR = REPO_ROOT / "data" / "cache"  # gitignored: per-game GRID telemetry, local build artifact only
BENCH_GAMES = CACHE_DIR / "bench_games.json"  # written by `make etl`, read by `make bench`
BENCH_RESULTS = REPO_ROOT / "bench" / "results.json"
WEB_DIST = REPO_ROOT / "web" / "dist"  # built by `make build-web`, served by `make serve`

CLOUD9_TEAM_ID = "47351"  # "Cloud9 Kia" in the GRID LoL corpus


def data_dir() -> Path:
    return Path(
        os.environ.get("STL_DATA_DIR", REPO_ROOT.parent / "stl-hackathon-2026-grid-starter")
    ).resolve()
