// The coach: grades a bet, an insurance choice or a playing move against the best one for the count.
// Always asked about the table as it stood when the player chose, and shown only after they chose.
import { CONFIG, rulesKey } from './config.mjs';
import { handTotal, isPair, val } from './cards.mjs';
import { bestMove, insuranceEV, moveEVs, unseenFor } from './ev.mjs';
import { allowed, countNow, visibleValues } from './game.mjs';
import { EDGE_TCS, HARD, PAIRS, SOFT, UPS } from './strategy.mjs';
import { TABLES } from './tables.data.mjs';

const FALLBACK = { S: ['stand'], H: ['hit'], P: ['split'], D: ['double', 'hit'], T: ['double', 'stand'], R: ['surrender', 'hit'], Q: ['surrender', 'stand'], V: ['surrender', 'split'] };

// What basic strategy (no counting) does here, given the moves that are open.
export function basicMove(rules, cards, up, can) {
  const t = TABLES[rulesKey(rules)];
  const col = UPS.indexOf(up);
  const { total, soft } = handTotal(cards);
  const rows = [];
  if (isPair(cards)) rows.push(t.pairs[PAIRS.indexOf(val(cards[0]))]);
  if (soft && total <= 20) rows.push(t.soft[Math.max(0, total - SOFT[0])]);
  else if (total >= HARD[0] && total <= 19) rows.push(t.hard[total - HARD[0]]);
  for (const row of rows) for (const m of FALLBACK[row[col]]) if (can[m]) return m;
  return total >= 17 ? 'stand' : 'hit';
}

export function edgeAt(rules, tc) {
  const e = TABLES[rulesKey(rules)].edge;
  const x = Math.min(EDGE_TCS.length - 1, Math.max(0, tc - EDGE_TCS[0]));
  const i = Math.min(EDGE_TCS.length - 2, Math.floor(x));
  return e[i] + (x - i) * (e[i + 1] - e[i]);
}

export function suggestBet(rules, tc, bankroll) {
  const { kelly, variance } = CONFIG.coach;
  const edge = edgeAt(rules, tc);
  const top = Math.min(CONFIG.maxBet, bankroll);
  const raw = edge > 0 ? (kelly * edge * bankroll) / variance : 0;
  const step = raw < 100 ? 5 : 25;
  return { edge, bet: Math.max(CONFIG.minBet, Math.min(top, Math.round(raw / step) * step)) };
}

export function gradeBet(g, amount) {
  const count = countNow(g);
  const { edge, bet } = suggestBet(g.rules, count.tc, g.bankroll);
  const low = edge > 0 ? Math.max(CONFIG.minBet, bet * CONFIG.coach.betLow) : CONFIG.minBet;
  const high = Math.max(CONFIG.minBet, bet * (edge > 0 ? CONFIG.coach.betHigh : 1));
  const verdict = amount < low ? 'small' : amount > high ? 'big' : 'right';
  return { kind: 'bet', count, edge, suggested: bet, amount, verdict, right: verdict === 'right' };
}

export function gradeInsurance(g, take) {
  const count = countNow(g);
  const unseen = unseenFor({ decks: g.rules.decks, rc: count.rc, unseen: count.unseen, visible: visibleValues(g) });
  const ev = insuranceEV(unseen);
  return grade({
    kind: 'insurance', count, chosen: take ? 'insure' : 'decline', evs: { insure: ev, decline: 0 }, basic: 'decline',
    bet: g.hands[0].bet, tens: unseen[10] / count.unseen,
  });
}

function spotOf(g) {
  const h = g.hands[g.active];
  return {
    cards: h.cards, up: val(g.dealer.cards[0]), can: allowed(g), moreSplits: CONFIG.maxHands - g.hands.length - 1,
    rules: g.rules, visible: visibleValues(g), count: countNow(g), bet: h.bet,
  };
}

function evsAt(s, rc) {
  const unseen = unseenFor({ decks: s.rules.decks, rc, unseen: s.count.unseen, visible: s.visible });
  return moveEVs({ cards: s.cards, up: s.up, unseen, rules: s.rules, can: s.can, moreSplits: s.moreSplits });
}

// The slow part of grading, which doesn't depend on what the player picks: worked out while they think.
export function studyMove(g) {
  const s = spotOf(g);
  const evs = evsAt(s, s.count.rc);
  return { s, evs, flip: flipPoint(s, bestMove(evs)), neutral: bestMove(evsAt(s, 0)) };
}

export function gradeMove(g, chosen, study = studyMove(g)) {
  const { s, evs, flip, neutral } = study;
  const out = grade({ kind: 'play', count: s.count, chosen, evs, basic: basicMove(s.rules, s.cards, s.up, s.can), bet: s.bet });
  return { ...out, hand: describe(s.cards), up: s.up, flip, neutral };
}

function grade({ kind, count, chosen, evs, basic, bet, ...rest }) {
  const best = bestMove(evs);
  const gap = evs[best] - evs[chosen];
  const right = gap <= CONFIG.coach.closeCall;
  const options = Object.entries(evs).map(([move, ev]) => ({ move, ev })).sort((a, b) => b.ev - a.ev);
  return { kind, count, chosen, best, basic, options, gap, right, close: right && chosen !== best, cost: right ? 0 : gap * bet, bet, ...rest };
}

// The nearest true count at which the best move changes, and what it changes to. Null if none is near.
function flipPoint(s, best) {
  const perDeck = s.count.unseen / 52;
  const at = (tc) => bestMove(evsAt(s, tc * perDeck));
  const { tc } = s.count;
  for (let d = 1; d <= CONFIG.coach.flipRange; d++) {
    const found = [];
    for (const sign of [-1, 1]) {
      let far = tc + sign * d;
      if (at(far) === best) continue;
      let near = far - sign;
      for (let i = 0; i < 5; i++) {
        const mid = (near + far) / 2;
        if (at(mid) === best) near = mid;
        else far = mid;
      }
      found.push({ tc: far, to: at(far), above: sign > 0 });
    }
    if (found.length) return found.sort((a, b) => Math.abs(a.tc - tc) - Math.abs(b.tc - tc))[0];
  }
  return null;
}

export function describe(cards) {
  const { total, soft } = handTotal(cards);
  if (isPair(cards)) return val(cards[0]) === 1 ? 'pair of aces' : `pair of ${val(cards[0])}s`;
  return soft ? `soft ${total}` : `${total}`;
}

// ---- Words ----

export const MOVE_NAME = { stand: 'Stand', hit: 'Hit', double: 'Double', split: 'Split', surrender: 'Surrender', insure: 'Insurance', decline: 'No insurance' };
const lower = (m) => MOVE_NAME[m].toLowerCase();
export const signed = (x, digits = 1) => {
  const t = Math.abs(x).toFixed(digits);
  return Number(t) === 0 ? t : `${x < 0 ? '−' : '+'}${t}`;
};
export const money = (x) => `${x < 0 ? '−' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 })}`;

export function headline(r) {
  if (r.kind === 'bet') {
    if (r.right) return `Good bet: ${money(r.amount)}`;
    return `${r.verdict === 'big' ? 'Too big' : 'Too small'}: bet about ${money(r.suggested)}`;
  }
  if (r.close) return `Fine: ${lower(r.chosen)} and ${lower(r.best)} are equal here`;
  return r.right ? `Right: ${lower(r.chosen)}` : `Better: ${lower(r.best)}`;
}

export function reason(r) {
  const tc = `true count ${signed(r.count.tc)}`;
  if (r.kind === 'bet') {
    const edge = `${signed(r.edge * 100)}%`;
    if (r.edge <= 0) return `At ${tc} your edge is ${edge}. The house is ahead, so bet the minimum.`;
    return `At ${tc} your edge is ${edge}. ${r.verdict === 'small' ? 'The shoe is in your favor, so bet more.' : r.verdict === 'big' ? 'You are ahead, but this risks too much of your bankroll.' : 'The size fits your edge and bankroll.'}`;
  }
  if (r.kind === 'insurance') {
    const pct = `${(r.tens * 100).toFixed(1)}%`;
    if (pct === '33.3%') return 'About a third of unseen cards are tens, which is where insurance breaks even.';
    return `About ${pct} of unseen cards are tens. Insurance pays off above 33.3%.`;
  }
  if (r.best !== r.basic) {
    // The count moved the play only if basic strategy's move really costs something here.
    const evBasic = r.options.find((o) => o.move === r.basic)?.ev ?? -Infinity;
    if (r.options[0].ev - evBasic <= CONFIG.coach.closeCall) return `Basic strategy says ${lower(r.basic)}. Here ${lower(r.best)} is just as good.`;
    if (r.neutral === r.best) return `Basic strategy says ${lower(r.basic)}. The cards on the table make ${lower(r.best)} better, even at a true count of 0.${flipText(r)}`;
    return `Basic strategy says ${lower(r.basic)}. At ${tc}, ${lower(r.best)} is better.${flipText(r)}`;
  }
  return `${MOVE_NAME[r.best]} is basic strategy, and ${tc} doesn't change it.${flipText(r)}`;
}

function flipText(r) {
  if (!r.flip) return '';
  if (signed(r.flip.tc) === signed(r.count.tc)) return ` It is right on the edge of ${lower(r.flip.to)}.`;
  return ` It becomes ${lower(r.flip.to)} ${r.flip.above ? 'above' : 'below'} ${signed(r.flip.tc)}.`;
}
