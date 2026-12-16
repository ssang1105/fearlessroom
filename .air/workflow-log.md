# Workflow log (Stages 1 and 2)

Chronological record of the AI-assisted build. Stages 1 and 2 were implemented by an AI coding agent working in a terminal session on this repository, with the shared `.idea/` project and run configurations prepared for PyCharm and WebStorm. JetBrains Air and Junie sessions, with screenshots, are planned for Stage 3 and will be appended here as they happen.

Each entry: goal, what was found, the change, how it was verified.

## 1. Schema reconnaissance
- Goal: learn the real LoL feed shape before writing a parser.
- Found: envelope -> events with `seriesState` (full or partial). Ten distinct `!` rollback event types across the corpus, including `team-!banned-character` and `team-!picked-character`. `players[]` carries no role and its order is not role order (measured: the most common index per champion matched only about half of picks). Red side picks first in a share of 2026 games ("first selection").
- Verified with a throwaway scan over all 745 files (8 s, 14 processes).

## 2. Streaming parser and sessions
- Change: `etl/parser.py` streams envelopes, merges partial states by id (never letting a `None` overwrite a known value) and starts a new feed session on `grid-started-feed` or a `sequenceNumber` restart.
- Found: some files have no `grid-started-feed` at all, so the restart rule is required. Series `2885343` holds two sessions; only session 1 is valid.
- Verified: `tests/test_parser.py::test_dual_session_file_keeps_the_valid_session_only`; manifest field `dual_session_2885343`.

## 3. Rollbacks
- First version matched a `!` event only inside the game id named by its partial state. Result on the full corpus: 22 ban and 10 pick rollbacks unmatched.
- Root causes: (a) a restarted draft rolls back actions recorded under another game id; (b) `series-!started-game` arrives before the draft rollbacks, and dropping the whole game first removed the actions they target.
- Change: undo the newest matching (type, actor, target) occurrence across the session; a game-start rollback clears in-game events but keeps draft actions.
- Verified: `rollbacks_unmatched` is empty in `data/aggregates/etl_manifest.json`; two regression tests in `tests/test_parser.py`.

## 4. Drafts that start mid-feed
- Found: 4 feeds begin after the first ban, so the event replay has 19 actions while the final state has 20.
- Change: the final full state's `draftActions` is authoritative; disagreements are counted as `draft_feed_gap_recovered_from_state`.

## 5. Roles
- Change: `etl/roles.py` scores all 120 player-to-role assignments from starting items (jungle companion, support quest item), 2:00-6:00 lane positions and minion share, then adds the player's corpus primary role as a prior.
- Verified: coverage and a seeded 50-game spotcheck (per-game signals only vs each player's leave-one-out primary role) are written to the manifest and gated in `bench/results.json`.

## 6. Gold at 15:00
- `money` in GRID is unspent gold. The parser freezes `netWorth` for teams and players from the merged state just before the clock passes 900 s, and skips the snapshot when the feed jumps past 14:00.
- Verified: `tests/test_parser.py::test_networth_snapshot_at_15_uses_networth_not_money`.

## 7. Patch 16 renames
- Found while reading Cloud9 Kia's latest-era macro receipt: turret plates by 14:00 were 0.0 for every 2026 game. Patch 16 feeds name plates `destroyTurretPlateTop1..3` and add a generic `slayDragon` next to the specific drake event.
- Change: plates matched by prefix; the generic dragon event is ignored so dragons are not double counted.

## 8. Backtest
- Walk-forward `History` with recency weighting; conditional logit ranker refit monthly; logistic win probability.
- First full run passed every acceptance gate. The ablation row (global pick rate plus the same Fearless filter) was added so the README separates the gain from legality from the gain from modelling. The win-probability result was checked against the pre-draft prediction, which showed the draft features add no measurable Brier gain; the README says so.

## 9. Gates
- `make test`: synthetic fixtures, sockets blocked.
- `make submit-check`: required files, GRID data in index and history, text hygiene, README parity with `bench/results.json`.

# Stage 2: war room web UI

## 10. Design source and data contract
- Goal: implement the Stitch v3 screens (desktop war room, branch and macro view, 390 px prep sheet) with every number bound to the API.
- Found: the Stitch mocks load CDN Tailwind, web fonts and icon fonts, hardcode minimap vectors and percentages, and include a blue/red win-rate bar and a chat box that the UI spec cuts.
- Change: React + TypeScript + Vite in `web/`. The design tokens became `web/src/styles/tokens.css`; fonts are bundled with `@fontsource`; icons, champion crests and the minimap are inline SVG generated from data. The win-rate bar and the chat box were not built.

## 11. A real series as the opening state
- Goal: open on a real Game 3 with 20 Fearless locks instead of an empty board or invented picks.
- Change: `DraftEngine.replay_series` rebuilds the state from the recorded drafts, winners, next blue team and first-pick side; `GET /api/preset/default` picks the home team's latest long series in its current roster era; `POST /api/draft/session` accepts `seed_series_id` and `seed_games`; `GET /api/series/{series_id}` returns the receipts the drawer shows.
- Verified: `tests/test_api.py::test_preset_seeds_a_real_series_mid_way` checks that the 20 locks equal the real Game 1-2 picks and that a locked champion returns `422 fearless_locked`.

## 12. Serving and gates
- Change: `make build-web` builds `web/dist`; `make serve` serves the API and the built app on one port with a fallback to `index.html`. `make test` adds the TypeScript type-check; `make submit-check` also scans `web/src` and `web/scripts` and fails if `web/dist`, `web/node_modules` or `web/shots` are tracked.

## 13. Playwright loop
- `web/scripts/verify_ui.mjs` drives the built app at 1440x900 and 390x844. It compares what is on screen with what the API returns for the same request (ribbon vs real picks, rail vs `/api/draft/recommend`, Bench Proof vs `/api/bench`, plan columns vs `/api/draft/compare`), checks era switches for zero roster bleed, the Fearless guard banner, Snapshot URL restore in a fresh page, print media, overflow and 44 px touch targets, and fails on console errors.
- Found by the screenshots and fixed: the top bar overflowed and hid the live game tab; the footer read a manifest key that does not exist; locked and banned crests were unreadable; the plan columns repeated crests that carried no names. Each fix was rerun through the full script.

## 14. Lane swaps in role inference
- Found while reviewing the Stage 2 era switcher: Cloud9 Kia's 2025 LTA lineup read Zven TOP and Thanatos BOT. A probe of the raw positions showed lane swaps: the AD carry and support spend 2:00-6:00 in top lane while the top laner farms bot, so "who stands in bot lane" labelled the wrong player BOT.
- Change: `etl/roles.py` scores BOT by the median distance to the support over moments both were sampled (within 10 s); side-lane share only counts as "a side laner", with the specific lane as a weak fallback when the support was never sampled. No player names are involved.
- Verified: `make etl` relabelled 331 of 16970 player slots, all but two of them TOP and BOT swaps, concentrated in LCK Cup 2025, LEC Winter 2025 and LTA Split 1 2025. Cloud9 Kia now reads Thanatos / Blaber / Loki / Zven / Vulcan (2025 LTA), Thanatos / Blaber / APA / Zven / Vulcan (2026 Split 1-2) and Thanatos / Blaber / Loki / Tactical / Vulcan (2026 Split 3). The role spotcheck rose from 0.992 to 0.996 and all 11 acceptance checks still pass after `make bench`.

