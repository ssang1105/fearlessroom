# Guidelines for JetBrains Junie / Air agents working on FearlessRoom

## What this project is
A Fearless Draft war room for League of Legends coaches (Cloud9 x JetBrains hackathon, Category 2). Python 3.14, numpy, FastAPI; web UI in React + TypeScript + Vite. Source in `src/fearlessroom/` and `web/src/`, tests in `tests/` and `web/scripts/verify_ui.mjs`.

## Hard rules
1. **GRID data never enters this repository.** The licensed corpus lives next to the repo (`STL_DATA_DIR`, default `../stl-hackathon-2026-grid-starter`). Never commit `.zst`, `.jsonl`, `meta/*.csv`, `series.csv`, `.parquet`, `.sqlite`, `.duckdb`, or anything in `data/cache/`. Do not paste raw feed lines into prompts; inspect schema with the first and last envelope of one file only.
2. Only `data/aggregates/*.json` (draft records, aggregate statistics, fitted weights) and `bench/results.json` may be committed.
3. No numbers in README.md by hand. Metrics are rendered from `bench/results.json` by `make bench`; `make submit-check` fails on any README number it cannot find there.
4. Text hygiene: plain hyphens only (no long or medium dashes), no absolute home paths, no personal handles, no secrets, no terms restricted by the Riot Developer Policy (list in `scripts/submit_check.py`).
5. Joins use string ids (`team_id`, `player_id`), never display names. Strip display names. Gold at 15:00 is `netWorth`, never `money`.
6. Anything scored in the backtest may only use games that started before it (`History.ingest` order). Never fit on 2026 when reporting the 2026 holdout.

## Commands
| Task | Command |
|---|---|
| set up | `make setup` |
| offline tests (no data, no network) | `make test` |
| lint | `make lint` |
| rebuild aggregates from GRID feeds | `make etl` |
| backtest, weights, README tables | `make bench` |
| submission gate | `make submit-check` |
| API + web UI | `make serve` |
| build the web app | `make build-web` |
| browser checks at 1440 and 390 | `make verify-ui` |

## Conventions
- Type hints everywhere, dataclasses for domain state, immutable `SeriesState`.
- Tests assert behaviour visible to users of a module (API responses, draft legality, aggregate fields), built on `tests/synthetic.py` fixtures that contain no GRID data.
- Keep functions small and comments rare; explain a domain rule where it is not obvious from the code.
