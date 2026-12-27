// The table: dealing, payouts, splits, the count, and the coach's grades on real table states.
import { test } from 'node:test';
import assert from 'node:assert';
import { handTotal, hiloTag, seeded, val } from '../src/cards.mjs';
import { edgeAt, gradeBet, gradeInsurance, gradeMove, headline, money, reason, signed, suggestBet } from '../src/coach.mjs';
import { CONFIG, DEFAULT_RULES } from '../src/config.mjs';
import { act, allowed, canBet, countNow, deal, freshShoe, insure, newGame, shoeDone, visibleValues } from '../src/game.mjs';
import { newRecord, percent, record } from '../src/report.mjs';
import { SETTINGS, defaults, parseSettings, rulesFrom } from '../src/settings.mjs';

const RULES = { ...DEFAULT_RULES, depth: 0.75 };
// Order: player, dealer up, player, dealer hole, then draws.
function rig(ranks, rules = RULES) {
  const g = newGame(rules, seeded(1));
  ranks.forEach((r, i) => { g.shoe[i] = { r, s: 0 }; });
  return g;
}

test('payouts: blackjack 3 to 2, push, dealer blackjack, surrender, double', () => {
  let g = rig([1, 9, 13, 9]);
  deal(g, 100);
  assert.equal(g.net, 150);
  g = rig([1, 13, 13, 1]);
  deal(g, 100);
  assert.equal(g.net, 0);
  g = rig([10, 13, 9, 1]);
  deal(g, 100);
  assert.equal(g.net, -100);
  assert.equal(g.phase, 'bet', 'dealer checks first, so no moves are offered');
  g = rig([10, 10, 6, 10]);
  deal(g, 25);
  act(g, 'surrender');
  assert.equal(g.net, -12.5);
  g = rig([5, 6, 6, 10, 10, 10]);
  deal(g, 100);
  act(g, 'double');
  assert.equal(g.net, 200);
  assert.equal(g.bankroll, CONFIG.bankroll + 200);
});

test('insurance pays 2 to 1 only when the dealer has blackjack', () => {
  let g = rig([10, 1, 9, 13]);
  deal(g, 100);
  assert.equal(g.phase, 'insurance');
  insure(g, true);
  assert.equal(g.net, 0);
  g = rig([10, 1, 9, 9]);
  deal(g, 100);
  insure(g, true);
  assert.equal(g.phase, 'play');
  act(g, 'stand');
  assert.equal(g.net, -150);
});

test('dealer hits soft 17 or stands, by the rules', () => {
  for (const [h17, cards] of [[true, 3], [false, 2]]) {
    const g = rig([10, 6, 10, 1, 4], { ...RULES, h17 });
    deal(g, 10);
    act(g, 'stand');
    assert.equal(g.dealer.cards.length, cards);
  }
});

test('splits: up to four hands, a 21 is not a blackjack, aces get one card each', () => {
  const g = rig([8, 6, 8, 10, 8, 8, 2, 2, 3, 3]);
  deal(g, 10);
  act(g, 'split');
  act(g, 'split');
  act(g, 'split');
  assert.equal(g.hands.length, 4);
  assert.equal(allowed(g).split, false);
  assert.equal(allowed(g).surrender, false);
  const a = rig([1, 6, 1, 10, 13, 5, 10]);
  deal(a, 10);
  act(a, 'split');
  assert.equal(a.phase, 'bet');
  assert.deepEqual(a.hands.map((h) => h.cards.length), [2, 2]);
  assert.deepEqual(a.hands.map((h) => h.net), [10, 10], 'dealer busts; the split 21 pays even money');
});

test('moves need the chips to back them', () => {
  const g = rig([8, 6, 8, 10]);
  g.bankroll = 15;
  assert.equal(canBet(g, 20), false);
  deal(g, 10);
  assert.deepEqual(allowed(g), { stand: true, hit: true, double: false, split: false, surrender: true });
  assert.throws(() => act(g, 'double'));
});

test('the count never includes the hidden card, and money and cards always balance', () => {
  const g = newGame({ ...RULES, decks: 2 }, seeded(42));
  const rand = seeded(7);
  for (let i = 0; i < 4000; i++) {
    if (shoeDone(g)) freshShoe(g);
    g.bankroll = 5000;
    const events = deal(g, 10);
    const check = () => {
      const seen = g.shoe.slice(0, g.pos).filter((c) => !(g.dealer.hidden && c === g.dealer.cards[1]));
      assert.equal(g.rc, seen.reduce((a, c) => a + hiloTag(val(c)), 0));
      assert.equal(countNow(g).unseen, g.shoe.length - seen.length);
      assert.ok(visibleValues(g).length <= seen.length);
    };
    if (g.phase === 'insurance') {
      check();
      events.push(...insure(g, rand() < 0.5));
    }
    while (g.phase === 'play') {
      check();
      const open = Object.entries(allowed(g)).filter(([, ok]) => ok).map(([m]) => m);
      events.push(...act(g, open[Math.floor(rand() * open.length)]));
    }
    check();
    assert.equal(g.bankroll, 5000 + g.net);
    assert.equal(events.at(-1).type, 'settle');
    const cards = g.hands.reduce((a, h) => a + h.cards.length, 0) + g.dealer.cards.length;
    assert.equal(events.filter((e) => e.type === 'card' || e.type === 'dealer').length, cards, 'the page is told about every card');
  }
});

test('running out of cards mid-round shuffles the discards and keeps the count honest', () => {
  const g = rig([2, 5, 2, 10], { ...RULES, decks: 2 });
  deal(g, 10);
  g.pos = g.shoe.length;
  act(g, 'hit');
  assert.equal(g.pos, 5);
  assert.equal(g.rc, visibleValues(g).reduce((a, v) => a + hiloTag(v), 0));
  assert.equal(new Set(g.shoe).size, 104);
});

test('coach: 16 against 10 is a hit in a low count and a stand in a high one', () => {
  const at = (rc, move) => {
    const g = rig([10, 10, 6, 9], { ...RULES, surrender: false });
    deal(g, 100);
    g.pos = 156; // half the shoe gone
    g.rc = rc;
    return gradeMove(g, move);
  };
  const low = at(-9, 'stand');
  assert.equal(low.best, 'hit');
  assert.equal(low.right, false);
  assert.ok(low.cost > 0);
  assert.match(headline(low), /^Better: hit$/);
  assert.ok(low.flip.above && low.flip.tc > -1.5 && low.flip.tc < 1.5);
  const high = at(12, 'stand');
  assert.equal(high.best, 'stand');
  assert.equal(high.right, true);
  assert.equal(high.cost, 0);
  assert.match(reason(high), /Basic strategy says hit\. At true count \+4\.0, stand is better\. It becomes hit below/);
});

test('coach: grading never changes the table', () => {
  const g = rig([8, 10, 8, 9]);
  deal(g, 10);
  const before = JSON.stringify(g);
  gradeMove(g, 'hit');
  gradeBet(g, 10);
  assert.equal(JSON.stringify(g), before);
});

test('coach: insurance follows the count', () => {
  const at = (rc, take) => {
    const g = rig([10, 1, 9, 9]);
    deal(g, 100);
    g.pos = 156;
    g.rc = rc;
    return gradeInsurance(g, take);
  };
  assert.equal(at(0, false).right, true);
  assert.equal(at(0, true).right, false);
  assert.equal(at(18, true).right, true);
  assert.equal(at(18, false).best, 'insure');
});

test('coach: bets', () => {
  const g = newGame(RULES, seeded(3));
  assert.equal(gradeBet(g, 10).verdict, 'right');
  assert.equal(gradeBet(g, 100).verdict, 'big');
  g.pos = 156;
  g.rc = 12;
  const s = suggestBet(RULES, 4, g.bankroll);
  assert.ok(s.bet >= 50 && s.bet <= 125, `half Kelly on ${edgeAt(RULES, 4)} is ${s.bet}`);
  assert.equal(gradeBet(g, s.bet).verdict, 'right');
  assert.equal(gradeBet(g, 10).verdict, 'small');
  assert.equal(gradeBet(g, 1000).verdict, 'big');
  assert.equal(suggestBet(RULES, 10, 40).bet <= 40, true);
});

test('record keeps every grade and ranks the leaks', () => {
  const rec = newRecord();
  record(rec, { kind: 'bet', right: true });
  record(rec, { kind: 'play', right: true, cost: 0 });
  record(rec, { kind: 'play', right: false, cost: 2 });
  record(rec, { kind: 'play', right: false, cost: 5 });
  assert.deepEqual([rec.moves, rec.movesRight, rec.cost, rec.leaks[0].cost], [3, 1, 7, 5]);
  assert.equal(percent(1, 3), '33%');
  assert.equal(percent(0, 0), '–');
});

test('settings survive bad storage', () => {
  assert.deepEqual(parseSettings('{nope'), defaults());
  assert.equal(parseSettings('{"depth":999}').depth, SETTINGS.sliders.depth.max);
  assert.equal(parseSettings('{"teach":false}').teach, false);
  assert.deepEqual(rulesFrom(defaults()), { ...DEFAULT_RULES, depth: 0.75 });
});

test('words and totals', () => {
  assert.equal(signed(-0.04), '0.0');
  assert.equal(signed(2, 0), '+2');
  assert.equal(money(-12.5), '−$12.50');
  assert.deepEqual(handTotal([{ r: 1 }, { r: 1 }, { r: 9 }]), { total: 21, soft: true, hard: 11 });
});

test('coach: says when the cards, not the count, beat basic strategy', () => {
  const g = rig([5, 10, 8, 9, 3]);
  deal(g, 10);
  act(g, 'hit');
  g.rc = 0;
  const r = gradeMove(g, 'hit');
  assert.equal(r.basic, 'hit');
  assert.equal(r.best, 'stand');
  assert.match(reason(r), /cards on the table|just as good/);
  const edge = { ...r, flip: { tc: r.count.tc + 0.01, to: 'hit', above: false }, basic: 'stand' };
  assert.match(reason(edge), /right on the edge of hit/);
});
