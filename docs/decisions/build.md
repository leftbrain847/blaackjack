# Build and design

- **What J asked for (2026-12-26).** A card counting blackjack game with a teaching toggle that shows the correct move, from the count and optimal play, only *after* the player chooses. Poker Coach sets the bar for intent and quality; Block Drop sets the style. Name: "Blackjack".
- **J's calls (2026-12-26).** Default table is 6 decks, dealer hits soft 17, late surrender. With teaching off there are no quizzes: the count is hidden and a tap shows it. Grades then wait for the shoe report.
- **One self-contained page, no dependencies.** Like Block Drop: `scripts/build.mjs` inlines `src/`. All modules share one scope in the page, so the build fails if two of them use the same top-level name.
- **The coach knows what a counter knows, not the real shoe.** It works from the running count, the cards left and the cards on the table, never from the actual order or the hole card. A move that is right for the count is graded right even if the next card makes it lose.
- **Solver.** Player draws are without replacement. The dealer's odds are exact for the cards as they stand and adjusted by a fast with-replacement pass as the player draws. Resplits are allowed once per split hand, which reaches the four-hand limit.
- **Near ties count as right.** Moves within 0.2% of a bet of each other (`CONFIG.coach.closeCall`).
- **Bets are graded loosely.** Half Kelly is the suggestion; half to double it is right. The minimum is right whenever the house is ahead.
- **Tables are generated.** Change a rule or the solver, then run `tools/gen_tables.mjs`. A test compares one rule set with a fresh run.
