# Data provenance, license and attribution

Scope of the MIT [`LICENSE`](../LICENSE): it covers the original source code, tests and documentation in this repository. It does not cover the GRID match data used to build `data/aggregates/`; that data is proprietary to GRID Esports GmbH, licensed only for the Sky's The Limit 2026 hackathon, and is not included in this repository.

## Source

- **Provider:** GRID Esports GmbH (https://grid.gg), official esports data platform.
- **Dataset:** "Sky's The Limit 2026: Cloud9 x JetBrains Hackathon, GRID Data Starter" (`cloud9esports/stl-hackathon-2026-grid-starter`), folders `lol/` and `meta/`.
- **Game:** League of Legends, a game by Riot Games, Inc. Competitions covered: LCK, LEC, LTA North/South (2025) and LEC, LCS (2026).
- **Hackathon host:** Cloud9 Esports, Inc. with JetBrains s.r.o.

## How the data is used

1. The starter repository is cloned **outside** this repository, next to it (`STL_DATA_DIR`, default `../stl-hackathon-2026-grid-starter`).
2. `make etl` streams each `lol/events_*_grid.jsonl.zst` file line by line. Nothing is decompressed to disk.
3. Per-game working detail (positions, objective timelines, GRID game ids, start timestamps, team netWorth at 15:00) is written only to `data/cache/`, which is gitignored. `make bench` reads `data/cache/bench_games.json`; the server and tests do not need it.
4. Only these files are committed, in `data/aggregates/`:
   - `draft_series.json`: a compact public pick/ban summary: series id, event, stage, day (`YYYY-MM-DD`), best-of, and per game the patch, teams, sides, winner, first-pick side, bans and picks in draft order, and player names and roles. No GRID game ids, timestamps, durations or gold telemetry.
   - `player_pool_cliffs.json`, `team_macro_profiles.json`: aggregate statistics per player, team and roster era.
   - `etl_manifest.json`, `model_weights.json`: counts and fitted model coefficients.
5. Never committed: `.zst`, `.jsonl`, `meta/*.csv`, `series.csv`, `.parquet`, `.sqlite`, `.duckdb` or any other raw or reconstructable extract. `.gitignore` blocks them and `make submit-check` scans both the index and every blob in git history (forbidden paths including `data/cache/`, any `data/aggregates/` blob over 1.5 MB, and `networth15` or `game_id` keys in any version of `draft_series.json`).

## Permission basis

- The GRID starter `LICENSE.md` grants use for building a hackathon project during the hackathon and allows aggregate results, charts and statistics in a project.
- Devpost forum topic 45930 (public answers by the organizers): hosted demos may show aggregate statistics and visualizations, and League of Legends draft pick/ban records are public information that may be shown for all series in a public demo.
- The data is not used to train any model that outlives the hackathon. The fitted coefficients in `model_weights.json` are a handful of numbers tied to this project.
- When AI coding tools were used on this project, raw GRID files were not uploaded to them; agents read schema samples locally and worked on code.

## Required attribution

> Match data provided by GRID Esports GmbH under the Sky's The Limit 2026 hackathon data license. Data is proprietary and was used only to build this hackathon project.

## Riot Games disclaimer

FearlessRoom is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

## Non-affiliation

FearlessRoom is an independent hackathon entry. It is not affiliated with, sponsored by or endorsed by Cloud9 Esports, Inc., GRID Esports GmbH or JetBrains s.r.o. Team and player names appear only as recorded in the public match data. The project shows coaching statistics only and uses no Riot artwork or assets.
