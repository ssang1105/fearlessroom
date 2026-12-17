# FearlessRoom

A draft war room for League of Legends coaches preparing Bo3 and Bo5 series under the Fearless rule. In Fearless, every champion either team picks is locked out for the rest of the series. FearlessRoom tracks those locks, measures how far each opposing player's comfort pool has shrunk, and ranks picks and bans for the current slot. Every number it shows links back to GRID series ids.

**Live demo:** [https://fearlessroom.vercel.app](https://fearlessroom.vercel.app) (no login, opens on a real Cloud9 Kia vs LYON Bo5) · **Demo video:** [https://youtu.be/Vbc65iOTpZ0](https://youtu.be/Vbc65iOTpZ0) (2:25, narrated walkthrough) · **Code:** [https://github.com/ssang1105/fearlessroom](https://github.com/ssang1105/fearlessroom) · **API:** [`/api/health`](https://fearlessroom.vercel.app/api/health), [`/api/bench`](https://fearlessroom.vercel.app/api/bench)

> **Stage 3 status.** The streaming ETL, draft engine, backtest, REST API, CLI and the war room web UI (desktop and 390 px phone) are built, tested and measured on the official GRID corpus, and the war room is deployed on Vercel (static UI on the CDN, FastAPI as a Python function). Every number on screen is read from the API, `data/aggregates/` or `bench/results.json`. The 2:25 narrated demo video is live at [https://youtu.be/Vbc65iOTpZ0](https://youtu.be/Vbc65iOTpZ0) (145.0s, 1080p 30fps CFR, English narration + ambient BGM, Unlisted; see [Scope & Limitations](#scope--limitations)).

## Judging criteria evidence

<!-- BENCH:MATRIX:START -->
| Official criterion | Where to look | Measured (bench/results.json) |
|---|---|---|
| Technological Implementation | Streaming ETL with session split, `!` rollbacks and partial-state merge [`src/fearlessroom/etl/parser.py:87`](src/fearlessroom/etl/parser.py#L87), 3-signal role inference [`src/fearlessroom/etl/roles.py:100`](src/fearlessroom/etl/roles.py#L100), walk-forward backtest [`src/fearlessroom/backtest.py:158`](src/fearlessroom/backtest.py#L158) | 745 feeds streamed in 12.39 s; 728 valid series, 17 invalid series and 18 invalid sessions dropped; role coverage 1.0, spotcheck 0.996 |
| Design | Bo1/Bo3/Bo5 Fearless state machine [`src/fearlessroom/engine/state_machine.py:77`](src/fearlessroom/engine/state_machine.py#L77), Plan A / Plan B board [`src/fearlessroom/api/server.py:480`](src/fearlessroom/api/server.py#L480) rendered in [`web/src/components/BranchView.tsx:29`](web/src/components/BranchView.tsx#L29), Fearless guard banner [`web/src/App.tsx:229`](web/src/App.tsx#L229), API contract [`docs/api-contract.md`](docs/api-contract.md) | illegal Fearless suggestions 0.0; draft step recompute p95 1.01 ms |
| Potential Impact | Cloud9 Kia roster-era Series Pool Stress Matrix [`src/fearlessroom/etl/aggregate.py:324`](src/fearlessroom/etl/aggregate.py#L324) and Draft-to-14m Macro Receipt [`src/fearlessroom/etl/aggregate.py:403`](src/fearlessroom/etl/aggregate.py#L403), on screen in [`web/src/components/StressMatrix.tsx:18`](web/src/components/StressMatrix.tsx#L18) and [`web/src/components/MacroDrawer.tsx:20`](web/src/components/MacroDrawer.tsx#L20) | Cloud9 Kia: 53 series, 142 games, eras of 64 / 46 / 32 games; cross-era bleed 0 |
| Quality of the Idea | Pool Squeeze + Pinch-Pick asymmetric attrition [`src/fearlessroom/engine/pool_squeeze.py:54`](src/fearlessroom/engine/pool_squeeze.py#L54), Fearless-aware recommender [`src/fearlessroom/engine/recommender.py:197`](src/fearlessroom/engine/recommender.py#L197), Pinch-Pick rail [`web/src/components/PinchRail.tsx:16`](web/src/components/PinchRail.tsx#L16) | Top-5 pick recall in Games 3-5 (413 games): 43.85% vs 7.36% (B0) and 6.63% (B1) |
| Presentation | War room web UI [`web/src/App.tsx:86`](web/src/App.tsx#L86), 390 px prep sheet [`web/src/components/MobilePrep.tsx:24`](web/src/components/MobilePrep.tsx#L24), 1-page brief [`web/src/components/PrepBrief.tsx:21`](web/src/components/PrepBrief.tsx#L21), Playwright checks at 1440 and 390 [`web/scripts/verify_ui.mjs`](web/scripts/verify_ui.mjs), live at [fearlessroom.vercel.app](https://fearlessroom.vercel.app), demo video (2:25) at [youtu.be/Vbc65iOTpZ0](https://youtu.be/Vbc65iOTpZ0) | win probability Brier 0.224 vs side baseline 0.2501, ECE 0.0285 |
| Bonus: AI-Powered Workflow | [`AI_SHOWCASE.md`](AI_SHOWCASE.md), [`.air/workflow-log.md`](.air/workflow-log.md), [`.junie/guidelines.md`](.junie/guidelines.md), shared `.idea/` run configurations | 307 Game 3s, 76 Game 4s, 30 Game 5s parsed after the traps documented there |

Acceptance gate in `bench/results.json`: 11 checks, all passed.
<!-- BENCH:MATRIX:END -->

**Open the war room in one command** (needs Python 3.14 via `uv` and Node 22; the tracked `data/aggregates/` is all the app needs, so a fresh clone without GRID data or `data/cache/` serves the full UI):

```bash
make setup serve    # .venv + web/node_modules, builds web/dist, then serves API + UI at http://127.0.0.1:8000/
```

The app opens on a real series: Cloud9 Kia vs LYON, LCS Split 3 2026 Playoffs (GRID series `3000378`), replayed to the start of Game 3 with the 20 champions picked in Games 1 and 2 locked.

**Verify offline** (no GRID data, no network, no API keys):

```bash
make test           # pytest on synthetic fixtures (sockets blocked) + TypeScript type-check of web/
make verify-ui      # Playwright at 1440x900 and 390x844 against the local app; screenshots in web/shots/
# the same checks against the hosted build:
#   FR_URL=https://fearlessroom.vercel.app SHOTS_DIR=/tmp/shots node web/scripts/verify_ui.mjs
make submit-check   # license, hygiene (web/src included) and README <-> bench/results.json parity gate
```

**Reproduce the measurements** (needs the GRID starter repo cloned next to this one):

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../stl-hackathon-2026-grid-starter
git -C ../stl-hackathon-2026-grid-starter sparse-checkout set lol meta
make etl            # streams every lol/*.jsonl.zst -> data/aggregates/*.json (tracked) + data/cache/bench_games.json (gitignored)
make bench          # walk-forward backtest on data/cache/ -> bench/results.json, model_weights.json, README tables
```

## What a coach gets

1. **Series Pool Stress Matrix.** For each roster era of a team (a run of games with the same five starters), every player's Game 1-2 vs Game 3-5 win rate with Empirical Bayes shrinkage, a 95% interval and `n` on every cell, lane netWorth difference at 15:00, pool depth and top comfort champions. Cells with `n < 5` carry a `low_sample` flag.
2. **Pinch-Pick calculator and Plan A / Plan B board.** Taking a champion now removes it from both teams for every later game. Pinch-Pick scores the share of the opponent's role pool it removes minus the share it removes from yours, times the games still possible. Branch a live series and compare both plans side by side: Fearless locks and the pool left in each role for both teams. The API (`/api/draft/compare`) also returns each branch's calibrated `blue_win_prob`; the web UI does not show it (see below).
3. **Draft-to-14m Macro Receipt.** Per team and era: first blood rate and region, early skirmish side bias from 2:30 to 4:30, Void Grubs vs first Dragon priority, turret plates and objectives by 14:00, netWorth difference at 15:00, and average jungler positions from 1:00 to 4:00 for SVG rendering. Each block lists the series ids behind it.
4. **Recommendations with receipts.** Top-5 picks or bans for the active slot. Each comes with model share, Pinch-Pick numbers and evidence: games, player sample, series ids, events, date range and a low-sample warning. No chatbot, no free-text generation.

**API fields vs what the web UI shows.** Win probability is an API and bench output, not a UI element. `POST /api/draft/recommend` returns `blue_win_prob`, `blue_win_prob_if_picked` and `win_prob_delta_for_acting_side_pp`; every draft `state` carries `blue_win_prob`; `bench/results.json` scores it (Brier, log loss, ECE). Following the coach UX spec, the war room, Plan A vs Plan B, the brief and the phone view render no generic Blue/Red win-rate bar or percentage, and `web/scripts/verify_ui.mjs` fails if one appears. Coaches see pool squeeze, Pinch-Pick attrition (both sides in `%p`), Pool Cliff evidence and macro receipts instead.

### On screen

- **War Room** (`web/src/App.tsx`): top bar with matchup, Bo5 game tabs, roster-era switcher and the 1-Page Match Prep Brief; the Series Pool Stress Matrix for the opponent or your own roster; the Fearless lockout ribbon (lock icon, struck-through champion, gold `G1`/`G2` pill); the 20-step board with champion search, Undo and Finish Game; the Pinch-Pick rail (top 5 from `/api/draft/recommend` with squeeze and `n=`); and the Macro Receipt drawer with an SVG jungle-path minimap, 14:00 tiles, GRID series receipts and the Game 3 counter queue.
- **Fearless guard**: trying a locked champion gets `422 fearless_locked` from the API; the UI shows it as an inline `FEARLESS RULE GUARD · BLOCKED` banner and the board never changes.
- **Disclaimer on every surface**: a 28 px footer docked to the bottom of the desktop viewport (GRID attribution with the corpus counts, and non-endorsement by Riot Games, Cloud9 and JetBrains; the full Riot notice opens from Legal), one line under the phone's sticky brief button, and a pinned line at the bottom of the brief that also prints.
- **First screen at 1440x900**: matrix, board, Pinch-Pick rail, role filter bar and the Game 3 counter queue fit above the footer without scrolling; the Plan A vs Plan B view fits both plans, the per-role diff, the jungle minimap and the first proof receipts. `make verify-ui` measures this.
- **Plan A vs Plan B** (`web/src/components/BranchView.tsx`): branch the live game, draft both plans, compare pools left per role and the asymmetric squeeze on each side.
- **Bench Proof** (`web/src/components/BenchView.tsx`): the tables below, read from `/api/bench`, with an inline error and Retry if the file is missing.
- **1-Page Prep Brief** (`web/src/components/PrepBrief.tsx`): print stylesheet, and Copy Snapshot URL, which encodes the matchup, era, series seed and every draft action in the URL hash so the same board can be restored on another machine.
- **Phone** (`web/src/components/MobilePrep.tsx`): the same data as a stage-side prep sheet at 390 px, with no horizontal scroll and 44 px touch targets.

Champion visuals are geometric crests and role icons drawn in SVG from the champion name; the app loads no Riot art and no external URLs. Fonts (Space Grotesk, Plus Jakarta Sans, JetBrains Mono) are bundled.

## Results

<!-- BENCH:RESULTS:START -->
**Primary: walk-forward, all Game 3-5 (413 games, 4130 pick slots, 4125 ban slots).**

| System | Top-5 pick recall | Top-5 ban recall | Illegal Fearless suggestions |
|---|---|---|---|
| B0 global pick rate | 7.36% | 19.59% | 65.65% |
| B1 single-game team frequency | 6.63% | 27.95% | 67.26% |
| B0 + Fearless filter (ablation) | 26.95% | 35.15% | 0.00% |
| FearlessRoom engine | 43.85% | 52.92% | 0.00% |

All games, same protocol: Top-5 pick recall in Games 1-2 is 43.27% for the engine vs 21.49% for B0, so the gain is not only the Fearless filter.

**Secondary: 2026 holdout (weights fit on 2025 only; 444 test games, 106 in Games 3-5).**

| System | Top-5 pick recall G3-5 | Top-5 ban recall G3-5 |
|---|---|---|
| B0 global pick rate | 8.02% | 19.06% |
| B1 single-game team frequency | 8.58% | 27.55% |
| B0 + Fearless filter (ablation) | 26.51% | 34.72% |
| FearlessRoom engine | 41.98% | 49.91% |

**Win probability at the end of the draft (1697 games walk-forward; 444 games 2026 holdout).**

| Model | Brier | Log loss | Accuracy | ECE | Holdout Brier | Holdout ECE |
|---|---|---|---|---|---|---|
| Side prior (B2) | 0.2501 | 0.6935 | 52.68% | 0.0093 | 0.2485 | 0.0276 |
| Team form (B1) | 0.2232 | 0.6376 | 63.64% | 0.0355 | 0.2263 | 0.0515 |
| FearlessRoom engine | 0.224 | 0.64 | 63.94% | 0.0285 | 0.2249 | 0.0715 |

External falsification check from the idea memo: Game 3-5 recall gain 36.49 pp (needs 3.0) and Brier 0.224 vs side baseline 0.2501: passed.
<!-- BENCH:RESULTS:END -->

How to read this honestly:

- Most of the gap to B0 and B1 in Games 3-5 comes from their blindness to Fearless locks: they keep suggesting champions that can no longer be picked. The ablation row (B0 with the same Fearless filter) isolates what the engine adds beyond legality.
- The win probability gain over the side prior comes almost entirely from team strength (Elo, form, netWorth@15 form). Draft composition features get small weights, and the end-of-draft Brier is not better than the same model before the draft. On the full walk-forward set the engine is marginally behind team form alone (it is ahead on the 2026 holdout). A coach should read the live win probability as a strength prior, not as a verdict on the draft.
- Calibration is within the gate on the full walk-forward set, but ECE is higher on the smaller Game 3-5 and 2026 holdout subsets (see `bench/results.json`).

## How it works

```
../stl-hackathon-2026-grid-starter/lol/*.jsonl.zst   (licensed, never in this repo)
        | etl/parser.py    stream envelopes, split feed sessions, merge partial states, apply ! rollbacks
        | etl/roles.py     roles from starting items + 2:00-6:00 lane positions + player prior
        | etl/records.py   per-game draft, netWorth@15, objectives, first blood, jungle path
        v
data/cache/       bench_games.json   per-game netWorth@15, game ids, start times (gitignored, make bench only)
data/aggregates/  draft_series.json (public picks/bans)  player_pool_cliffs.json  team_macro_profiles.json
                  etl_manifest.json  model_weights.json   (tracked; all the server needs)
        | engine/history.py        walk-forward, recency-weighted counts (no look-ahead)
        | engine/state_machine.py  20-step Fearless draft, Bo1/Bo3/Bo5, first-pick side, branches
        | engine/features.py       comfort under Pool Squeeze, role fit, denial, synergy, counter, macro fit
        | engine/recommender.py    conditional logit ranker + evidence + Pinch-Pick + win impact
        v
api/server.py (FastAPI)   cli.py (scout / simulate / serve)   backtest.py -> bench/results.json
```

GRID feed traps handled (details in [`AI_SHOWCASE.md`](AI_SHOWCASE.md)):

- `players[]` is not in role order and there is no role field, so roles are inferred from three signals.
- Early 2025 games often open with a lane swap (the AD carry and support in top lane, the top laner in bot), so BOT is the laner who stays closest to the support from 2:00 to 6:00, not whoever stands in bot lane.
- Partial states send `name: None` and display names can carry trailing spaces; joins use ids only.
- `money` is unspent gold, so 15-minute gold uses `netWorth`.
- Draft actions are rolled back with `team-!picked-character` / `team-!banned-character`, sometimes under a different game id.
- One file holds two feed sessions (series `2885343`); some files have no `grid-started-feed` at all.
- Since 2026 the red side can hold first pick, so the state machine takes first-pick side as a parameter.

## API and CLI

`make serve` builds the web app if needed and starts the API and UI at `http://127.0.0.1:8000` (OpenAPI UI at `/docs`). Endpoints: `/api/health`, `/api/meta`, `/api/teams`, `/api/teams/{id}/scouting`, `/api/teams/{id}/macro`, `/api/teams/{id}/brief`, `/api/series/{series_id}`, `/api/preset/default`, `/api/draft/session` (optionally seeded from a real series), `/api/draft/action`, `/api/draft/branch`, `/api/draft/recommend`, `/api/draft/compare`, `/api/bench`. Request and response shapes are in [`docs/api-contract.md`](docs/api-contract.md). Team arguments accept an id or a name.

```bash
make scout      # Cloud9 Kia, latest roster era: Pool Stress Matrix + macro receipt
make simulate   # engine self-play over a Fearless Bo5 vs Team Liquid, showing pools shrink game by game
```

## Scope & Limitations

- **Hosted demo and narrated walkthrough.** The war room runs at [fearlessroom.vercel.app](https://fearlessroom.vercel.app) and locally with `make serve`, and the 2:25 narrated demo video (145.0s, 1080p 30fps CFR, English narration + ambient BGM, Unlisted) is live at [https://youtu.be/Vbc65iOTpZ0](https://youtu.be/Vbc65iOTpZ0). A separate JetBrains Air session recording is not published yet. The UI has no mock data: if an endpoint fails it shows the error instead of placeholder numbers.
- **Draft sessions are stateless-safe.** A server process keeps sessions in memory, and every draft response also returns a compact `session_snapshot` (under a kilobyte for a Game 3 board) that the web client sends back. A cold serverless instance or a restarted server replays it through the state machine in well under a millisecond, so the Fearless guard still applies and no call fails with session not found. A Snapshot URL rebuilds a shared board the same way. API responses and `index.html` are sent `no-cache`; hashed `/assets/*` are cached as immutable.
- **Vercel bundle.** `vercel.json` builds `web/dist` for the CDN and routes `/api/*` to [`api/index.py`](api/index.py), which bundles only `src/fearlessroom/`, `data/aggregates/` and `bench/results.json`; `.vercelignore` keeps `data/cache/` and every GRID file out of the upload.
- **Small samples.** A roster era can be a few dozen games, and Game 4 and Game 5 samples are small. Rates are shrunk toward 0.5 with 5 pseudo-games and flagged when `n < 5`; treat cell-level differences as leads to check in VODs.
- **Season shift.** 2025 covers LCK, LEC and LTA on patch 15; 2026 covers LEC and LCS on patch 16. Recency weighting and the walk-forward refit help, but a new patch still starts with thin data.
- **Roles are inferred.** Role labels come from items, positions (including support proximity, which handles lane swaps) and a corpus-wide player prior. The prior uses later games too, which is equivalent to knowing announced positions before a match; the 50-game spotcheck is computed without it.
- **Win probability is mostly team strength**, as explained under Results.
- **Macro context is aggregate.** Per-game positions, objective timelines and team netWorth@15 stay in the gitignored `data/cache/`; only team and era aggregates are published. The live engine reads early-game form (fitted on netWorth@15 by `make bench`) from `model_weights.json`, so it ranks exactly as it does with the cache present.

## Data, license and disclaimers

Source code: MIT ([`LICENSE`](LICENSE)). Match data: GRID Esports GmbH, licensed only for this hackathon and never committed here; see [`docs/DATA_LICENSE_AND_ATTRIBUTION.md`](docs/DATA_LICENSE_AND_ATTRIBUTION.md). The tracked `data/aggregates/` holds a public pick/ban summary (series, event, stage, day, patch, best-of, teams, sides, winner, bans and picks in draft order, player names and roles; no GRID game ids, timestamps or per-game telemetry) and aggregate statistics only, as allowed in the organizers' forum answer (topic 45930). `make submit-check` audits every blob in git history for this.

FearlessRoom is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc. FearlessRoom is an independent hackathon project and is not affiliated with or endorsed by Cloud9 Esports, Inc., GRID Esports GmbH or JetBrains s.r.o.
