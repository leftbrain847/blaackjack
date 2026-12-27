#!/usr/bin/env node
// Play millions of real rounds on the table engine with basic strategy, and compare with the solver's numbers.
//   node tools/simulate.mjs [rounds per process] [seed]
import { fileURLToPath } from 'node:url';
import { seeded, val } from '../src/cards.mjs';
import { basicMove, edgeAt } from '../src/coach.mjs';
import { CONFIG, DEFAULT_RULES } from '../src/config.mjs';
import { act, allowed, countNow, deal, freshShoe, insure, newGame, shoeDone } from '../src/game.mjs';

export function simulate({ rounds, seed, rules = { ...DEFAULT_RULES, depth: 0.75 } }) {
  const g = newGame(rules, seeded(seed));
  const bet = CONFIG.minBet;
  const byTc = new Map();
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < rounds; i++) {
    if (shoeDone(g)) freshShoe(g);
    g.bankroll = CONFIG.bankroll;
    const tc = Math.round(countNow(g).tc);
    deal(g, bet);
    if (g.phase === 'insurance') insure(g, countNow(g).tc >= 3);
    while (g.phase === 'play') act(g, basicMove(rules, g.hands[g.active].cards, val(g.dealer.cards[0]), allowed(g)));
    const x = g.net / bet;
    sum += x;
    sq += x * x;
    const b = byTc.get(tc) ?? [0, 0];
    byTc.set(tc, [b[0] + 1, b[1] + x]);
  }
  return { rounds, sum, sq, byTc };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = simulate({ rounds: Number(process.argv[2] ?? 1e6), seed: Number(process.argv[3] ?? 1) });
  console.log(JSON.stringify({ rounds: r.rounds, sum: r.sum, sq: r.sq, byTc: [...r.byTc] }));
}
