# AI-Powered Workflow Story (draft for the Bonus Prize)

**Status.** Stage 1 (engine, ETL, backtest, API) and Stage 2 (war room web UI) were written by an AI coding agent in a terminal session, guided by a written spec, a Stitch design and an audit checklist. The repository ships a shared JetBrains project (`.idea/` with test, backtest, serve and web run configurations), agent guidelines for Junie and Air (`.junie/guidelines.md`) and a step-by-step log (`.air/workflow-log.md`). JetBrains Air and Junie sessions and the workflow video are Stage 3. Nothing below claims a tool was used where it was not.

## The loop that worked

1. **Look at the real data before writing code.** The agent read the GRID README and agent guide, then scanned all 745 LoL feeds once with a throwaway script to count event types, sessions and draft order patterns. Every parser rule below comes from that scan or from a later measurement, not from the docs alone.
2. **Write the smallest parser, run it on everything, compare against an independent source.** Each run of `make etl` (about 12 s on 15 processes) printed counts that were checked against the organizers' published facts and an independent audit: valid series, invalid sessions, games by number, Cloud9 Kia games.
3. **Treat every mismatch as a bug until explained.** Unmatched rollbacks, a draft one action short, a statistic that read 0.0: each was traced to a feed behaviour, fixed at the root and locked in with a regression test on synthetic data.
4. **Measure with a protocol that cannot leak, then argue with the result.** The backtest only scores a game with knowledge from earlier games. When the first run cleared every gate, the agent added an ablation and a pre-draft comparison to find out *why*, and wrote the less flattering findings into the README.

## Feed traps found and fixed

| Trap | How it showed up | Fix | Guard |
|---|---|---|---|
| No role field, shuffled `players[]` | The most common array index per champion matched only about half of picks | 3-signal role inference (items, 2:00-6:00 positions, player prior) | coverage + seeded spotcheck in `bench/results.json` |
| `name: None` in partial states, trailing spaces in names | A Cloud9 Kia mid laner's name arrives as `'Loki '`; the schema audit also flagged `name: None` in partial team states | Merge never overwrites with `None`; ids for joins, `.strip()` for display | `tests/test_parser.py::test_merge_keeps_known_values_when_partial_sends_none` |
| `money` is unspent gold | Gold at 15:00 looked too small and noisy | `netWorth` snapshot just before 900 s; skipped on feed gaps | `test_networth_snapshot_at_15_uses_networth_not_money` |
| Draft rollbacks under another game id | 32 rollbacks found no target on the first full run | Undo the newest matching occurrence across the session | `test_rollback_matches_across_game_ids_newest_first` |
| Game-start rollback before draft rollbacks | One series lost its whole redraft | Game-start rollback clears in-game events, keeps draft actions | `test_started_game_rollback_keeps_draft_but_drops_in_game_events` |
| Two sessions in one file (`2885343`), files without a start marker | Session count per file was not always 1 | Split on start marker or sequence restart; keep the valid session | `test_dual_session_file_keeps_the_valid_session_only` |
| Feeds that start mid-draft | 4 games had 19 replayed actions vs 20 in the final state | Final state `draftActions` is authoritative; counted in the manifest | `draft_feed_gap_recovered_from_state` |
| 2025 lane swaps (duo in top lane, top laner in bot) | Cloud9 Kia's 2025 lineup came out with its top laner as BOT and its AD carry as TOP; early-2025 LCK and LEC games showed the same flip | BOT is the laner with the smallest median 2:00-6:00 distance to the support; side-lane share no longer decides TOP vs BOT | `tests/test_roles.py::test_lane_swap_bot_is_the_laner_next_to_the_support` |
| Red side with first pick (2026) | Draft order pattern starting with a red ban | First-pick side is a state machine parameter | `tests/test_state_machine.py::test_red_side_can_hold_first_pick` |
| Patch 16 event renames | Cloud9 Kia's 2026 turret plates by 14:00 read 0.0 | Prefix match for plates; ignore the generic `slayDragon` duplicate | macro receipt values in `team_macro_profiles.json` |

## Measured outcome

All results are in `bench/results.json` and rendered into the README by `make bench`. The README states the two honest caveats the agent found by questioning its own first result: most of the Game 3-5 gain over the baselines comes from respecting Fearless locks (the ablation isolates the rest), and win probability is driven by team strength rather than draft composition.

## Reproduce

```bash
make setup && make test && make submit-check          # offline
make serve                                            # API + war room UI at http://127.0.0.1:8000/
make verify-ui                                        # Playwright at 1440 and 390
make etl && make bench                                # with the GRID starter repo next to this one
```

## Stage 2: from a Stitch design to a UI with no invented numbers

- **Design in, mock data out.** The Stitch screens were the layout and token source; every value they hardcoded (minimap paths, percentages, player names) was replaced by a binding to the API, `data/aggregates/` or `bench/results.json`. When a value did not exist in the data, the element was dropped rather than filled.
- **Open on a real moment.** Instead of an empty board, the app replays a real GRID series to the start of Game 3 (`/api/preset/default`), so the first screen already shows 20 Fearless locks a coach would actually face.
- **The browser as the test oracle.** `web/scripts/verify_ui.mjs` asserts that what the page shows equals what the API returns for the same request, then saves the screenshots. The agent read every screenshot and fixed what it saw (overflowing top bar, a footer bound to a missing key, unreadable locked crests) before rerunning the script.
- **Gates widened, not relaxed.** `make submit-check` now scans the web sources too, and `make test` type-checks them.

## Stage 3 plan for this showcase

- Record JetBrains Air sessions with Junie following `.junie/guidelines.md`.
- Capture before/after diffs and test runs from the IDE for the video.
- Append each session to `.air/workflow-log.md` in the same format.
