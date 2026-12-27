// The solver and coach against published blackjack facts and against real play on the table engine.
import { test } from 'node:test';
import assert from 'node:assert';
import { basicMove, edgeAt } from '../src/coach.mjs';
import { CONFIG, DEFAULT_RULES } from '../src/config.mjs';
import { bestMove, countOf, dealerOdds, fullShoe, insuranceEV, moveEVs, roundEdge, solver, unseenFor } from '../src/ev.mjs';
import { EDGE_TCS, makeChart } from '../src/strategy.mjs';
import { TABLES } from '../src/tables.data.mjs';
import { simulate } from '../tools/simulate.mjs';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ''} ${a} should be within ${tol} of ${b}`);

test('unseen cards fit what the counter knows', () => {
  const c = unseenFor({ decks: 6, rc: 9, unseen: 150, visible: [10, 6, 10] });
  near(countOf(c), 150, 1e-9);
  const tags = c[1] + c[10] - (c[2] + c[3] + c[4] + c[5] + c[6]);
  near(tags, 9, 1e-9, 'extra high cards left = running count');
  assert.deepEqual(unseenFor({ decks: 2, rc: 0, unseen: 104 }), fullShoe(2));
});

test('dealer totals add up, and match a brute-force deal', () => {
  const c = fullShoe(1);
  c[6]--;
  const d = dealerOdds(c, 6, true);
  near(d.reduce((a, b) => a + b), 1, 1e-12);
  const brute = new Array(6).fill(0);
  const go = (cards, left, n, p) => {
    const hard = cards.reduce((a, b) => a + b);
    const soft = cards.includes(1) && hard <= 11;
    const t = soft ? hard + 10 : hard;
    if (t > 17 || (t === 17 && !soft)) return void (brute[t > 21 ? 5 : t - 17] += p);
    for (let r = 1; r <= 10; r++) if (left[r]) { const l = left.slice(); l[r]--; go([...cards, r], l, n - 1, (p * left[r]) / n); }
  };
  go([6], c, 51, 1);
  brute.forEach((b, i) => near(d[i], b, 1e-12));
});

test('basic strategy is the published 6-deck, dealer hits 17, late surrender chart', () => {
  const t = TABLES['6HR'];
  assert.deepEqual(t.hard, [
    'HHHHHHHHHH', 'HHHHHHHHHH', 'HHHHHHHHHH', 'HHHHHHHHHH', 'HDDDDHHHHH', 'DDDDDDDDHH', 'DDDDDDDDDD', 'HHSSSHHHHH',
    'SSSSSHHHHH', 'SSSSSHHHHH', 'SSSSSHHHRR', 'SSSSSHHRRR', 'SSSSSSSSSQ', 'SSSSSSSSSS', 'SSSSSSSSSS']);
  assert.deepEqual(t.soft, ['HHHDDHHHHH', 'HHHDDHHHHH', 'HHDDDHHHHH', 'HHDDDHHHHH', 'HDDDDHHHHH', 'TTTTTSSHHH', 'SSSSTSSSSS', 'SSSSSSSSSS']);
  assert.deepEqual(t.pairs, ['PPPPPPHHHH', 'PPPPPPHHHH', 'HHHPPHHHHH', 'DDDDDDDDHH', 'PPPPPHHHHH', 'PPPPPPHHHH', 'PPPPPPPPPV', 'PPPPPSPPSS', 'SSSSSSSSSS', 'PPPPPPPPPP']);
});

test('the saved tables are what the solver gives today', () => {
  const { hard, soft, pairs } = makeChart({ decks: 2, h17: false, surrender: false });
  assert.deepEqual({ hard, soft, pairs }, { hard: TABLES['2SN'].hard, soft: TABLES['2SN'].soft, pairs: TABLES['2SN'].pairs });
});

// Hi-Lo index numbers published for multi-deck games (the "Illustrious 18"), dealer stands on 17.
test('moves change at the published true counts', () => {
  const rules = { decks: 6, h17: false, surrender: false };
  const flip = (hands, up, from, to) => {
    for (let tc = -8; tc <= 9; tc += 0.25) {
      let d = 0;
      for (const cards of hands) {
        const unseen = unseenFor({ decks: 6, rc: tc * 3, unseen: 156, visible: [...cards, up] });
        const evs = moveEVs({ cards: cards.map((r) => ({ r })), up, unseen, rules, can: { double: true, split: true } });
        d += evs[to] - evs[from];
      }
      if (d > 0) return tc;
    }
    return NaN;
  };
  const all = (t) => { const o = []; for (let a = 2; a <= 10; a++) if (t - a > a && t - a <= 10) o.push([a, t - a]); return o; };
  const known = [
    [all(16), 10, 'hit', 'stand', 0], [all(15), 10, 'hit', 'stand', 4], [all(16), 9, 'hit', 'stand', 5],
    [all(12), 2, 'hit', 'stand', 3], [all(12), 3, 'hit', 'stand', 2], [all(12), 4, 'hit', 'stand', 0], [all(12), 5, 'hit', 'stand', -2],
    [all(13), 2, 'hit', 'stand', -1], [all(13), 3, 'hit', 'stand', -2],
    [all(9), 2, 'hit', 'double', 1], [all(9), 7, 'hit', 'double', 3], [all(10), 10, 'hit', 'double', 4], [all(10), 1, 'hit', 'double', 4], [all(11), 1, 'hit', 'double', 1],
    [[[10, 10]], 5, 'stand', 'split', 5], [[[10, 10]], 6, 'stand', 'split', 4],
  ];
  for (const [hands, up, from, to, tc] of known) near(flip(hands, up, from, to), tc, 1.25, `${hands[0]} vs ${up} ${from} to ${to}`);
});

test('insurance turns good near true +3', () => {
  const at = (tc) => insuranceEV(unseenFor({ decks: 6, rc: tc * 3, unseen: 156, visible: [1] }));
  assert.ok(at(2.4) < 0 && at(3.6) > 0);
});

test('every hand: hitting equals the average of what the next card brings', () => {
  // Independent recomputation of one hit from the solver's own child states.
  const rules = DEFAULT_RULES;
  const c = unseenFor({ decks: 6, rc: 0, unseen: 309, visible: [10, 6, 7] });
  const n = countOf(c);
  let sum = 0;
  for (let r = 1; r <= 10; r++) {
    const k = c.slice();
    k[r]--;
    const s = solver(k, 7, rules);
    sum += (c[r] / n) * (16 + r > 21 ? -1 : Math.max(s.stand(16 + r, r === 1), s.hit(16 + r, r === 1)));
  }
  near(solver(c, 7, rules).hit(16, false), sum, 5e-4);
});

test('house edge: solver and a million real rounds agree', () => {
  const edge = roundEdge(fullShoe(6), DEFAULT_RULES, CONFIG.blackjackPays);
  near(edge, -0.0053, 0.0003, 'published figure is about 0.5%');
  const r = simulate({ rounds: 1e6, seed: 77 });
  near(r.sum / r.rounds, edge, 0.0045, 'simulated (about 4 standard errors)');
  near(r.sq / r.rounds, CONFIG.coach.variance, 0.03, 'variance');
});

test('edge rises about half a percent per true count', () => {
  near((edgeAt(DEFAULT_RULES, 5) - edgeAt(DEFAULT_RULES, 0)) / 5, 0.006, 0.0015);
  assert.ok(edgeAt(DEFAULT_RULES, 0) < 0 && edgeAt(DEFAULT_RULES, 2) > 0);
  assert.equal(edgeAt(DEFAULT_RULES, 99), TABLES['6HR'].edge.at(-1));
});

test('basic strategy falls back when a move is closed', () => {
  const hand = (...r) => r.map((x) => ({ r: x, s: 0 }));
  const only = { stand: true, hit: true };
  const open = { ...only, double: true, split: true, surrender: true };
  const b = (cards, up, can) => basicMove(DEFAULT_RULES, cards, up, can);
  assert.equal(b(hand(10, 6), 10, open), 'surrender');
  assert.equal(b(hand(10, 6), 10, only), 'hit');
  assert.equal(b(hand(10, 7), 1, only), 'stand');
  assert.equal(b(hand(8, 8), 1, { ...open, surrender: false }), 'split');
  assert.equal(b(hand(8, 8), 6, only), 'stand');
  assert.equal(b(hand(1, 7), 6, only), 'stand');
  assert.equal(b(hand(1, 6), 6, only), 'hit');
  assert.equal(b(hand(1, 1), 5, only), 'hit');
  assert.equal(b(hand(2, 2), 9, only), 'hit');
  assert.equal(b(hand(1, 13), 9, only), 'stand');
  assert.equal(bestMove({ a: 1, b: 2 }), 'b');
});

test('for every rule set, the edge at true 0 is the solver\'s house edge for a fresh shoe', () => {
  for (const [key, t] of Object.entries(TABLES)) {
    const rules = { decks: Number(key[0]), h17: key[1] === 'H', surrender: key[2] === 'R' };
    near(t.edge[EDGE_TCS.indexOf(0)], roundEdge(fullShoe(rules.decks), rules, CONFIG.blackjackPays), 1e-5, key);
    assert.ok(t.edge[EDGE_TCS.indexOf(0)] < 0, `${key}: the house is ahead off the top`);
    for (let i = 1; i < t.edge.length; i++) assert.ok(t.edge[i] > t.edge[i - 1], `${key} edge rises with the count`);
  }
});
