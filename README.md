# Blackjack

A blackjack game for practising card counting. You keep the Hi-Lo count, size your bets and play the hands. With **Teaching** on, a coach grades each bet and move *after* you make it, using the count and the odds of every move. With it off, the grades wait for the end of the shoe. Tap Count to peek at any time.

One self-contained page, for phone or desktop. Play money only.

**How the coach works**

- `src/ev.mjs` works out the average result of every move by playing out the draws from the cards a counter would expect to be left (running count, decks left, cards on the table).
- Basic strategy and the edge at each true count come from the same solver (`src/tables.data.mjs`, made by `tools/gen_tables.mjs`). Nothing is typed in by hand.
- Bets: half the Kelly bet for your edge and bankroll. Half to double that is graded as right.
- Default table: 6 decks, dealer hits soft 17, late surrender, double after split, blackjack pays 3 to 2. Decks, soft 17, surrender, shoe depth and deal speed are in settings.

**Checked against:** the published 6-deck chart, published Hi-Lo index numbers, and simulated play on the real table engine (`tests/`). A 20-million-round run lost 0.541% (standard error 0.026) with basic strategy plus counted insurance; the solver says 0.533%.

## Run
```
node scripts/build.mjs        # writes dist/blackjack.html; open it in a browser
```
No dependencies (Node 22+). Keys: H hit, S stand, D double, P split, R surrender, Space deal, C count.

| Command | Does |
| --- | --- |
| `node tools/gen_tables.mjs` | rebuild the strategy and edge tables (a minute or two) |
| `node tools/simulate.mjs 5000000 1` | play 5 million rounds on the table engine (rounds, seed) |

## Test
```
node --test
```

## Deployed
- Live: the public sprint site and homepage, after the index refresh
- Day snapshot: `snapshots/2026-12-26 - Blackjack.html` (public; frozen, never edited)
- Living version: `live/Blackjack.html`, once there is a change after the day

## Ship a sprint day
Set `project` in `sprint.config.json`, then freeze the day's page:
```
node scripts/snapshot.mjs <page.html>            # private
node scripts/snapshot.mjs <page.html> --public   # opts in to the public sprint site
```
Commit `snapshots/` and merge the PR to `main` the same day, before midnight ET: the index's nightly refresh reads only `main`, so a snapshot left in an open PR is a lost day. Then prove it landed from an index_engine checkout: `python tools/check_day.py OWNER/REPO --project "Project" --public` must say `OK`. Public pages still have to pass the refresh's UAT and secret scan.

After the day, changes refresh the living version instead (never a new snapshot):
```
node scripts/snapshot.mjs <page.html> --live    # live/<Project>.html; the homepage tile opens it
```
