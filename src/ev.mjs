// Expected value of every blackjack move, in units of the original bet, from the unseen cards.
//
// A composition is an array c[1..10]: how many cards of each value are unseen (fractions allowed). What a Hi-Lo
// counter knows is not the exact composition but the running count, how many cards are left and the cards on the
// table, so unseenFor() builds the average composition that fits those. The solver then plays every hand out:
//   - player cards are drawn without replacement, with every later decision played at its best;
//   - the dealer's exact final totals are found without replacement for the cards as they stand, and adjusted for
//     each further card the player draws by a fast with-replacement pass (a control variate);
//   - when the dealer shows an ace or ten, everything is conditional on the dealer having already checked for
//     blackjack, as at a real table.
import { hiloTag, handTotal, isPair, val } from './cards.mjs';

export function fullShoe(decks) {
  const c = new Array(11).fill(4 * decks);
  c[0] = 0;
  c[10] = 16 * decks;
  return c;
}

export const countOf = (c) => c.reduce((a, b) => a + b, 0);

// The average unseen composition given the running count, the number of unseen cards and the visible cards' values.
export function unseenFor({ decks, rc, unseen, visible = [] }) {
  const c = fullShoe(decks);
  let rcOther = rc;
  for (const v of visible) {
    c[v]--;
    rcOther -= hiloTag(v);
  }
  const others = countOf(c) - unseen; // cards seen earlier in the shoe and gone from the table
  if (others <= 0) return c;
  const low = c[2] + c[3] + c[4] + c[5] + c[6];
  const mid = c[7] + c[8] + c[9];
  const high = c[1] + c[10];
  const total = low + mid + high;
  const goneMid = (others * mid) / total;
  const goneLowHigh = others - goneMid;
  const goneLow = Math.min(low, Math.max(0, (goneLowHigh + rcOther) / 2));
  const goneHigh = Math.min(high, Math.max(0, goneLowHigh - goneLow));
  for (let v = 1; v <= 10; v++) {
    const [gone, all] = v >= 7 && v <= 9 ? [goneMid, mid] : hiloTag(v) > 0 ? [goneLow, low] : [goneHigh, high];
    if (all > 0) c[v] *= 1 - gone / all;
  }
  return c;
}

const holeBar = (up) => (up === 1 ? 10 : up === 10 ? 1 : 0); // the hole card the dealer has already ruled out

// Dealer's final totals as [17, 18, 19, 20, 21, bust], drawing with replacement. Very fast.
function dealerFast(c, n, up, h17, out) {
  const p = SCRATCH;
  p.fill(0);
  out.fill(0);
  const bar = holeBar(up);
  const n1 = bar ? n - c[bar] : n;
  for (let r = 1; r <= 10; r++) {
    if (r === bar) continue;
    p[(up + r) * 2 + (up === 1 || r === 1 ? 1 : 0)] += c[r] / n1;
  }
  for (let h = 3; h <= 16; h++) {
    for (let a = 0; a < 2; a++) {
      const q = p[h * 2 + a];
      if (!q) continue;
      const t = a && h <= 11 ? h + 10 : h;
      if (t >= 17 && !(h17 && t === 17 && a && h <= 11)) {
        out[t - 17] += q;
        continue;
      }
      for (let r = 1; r <= 10; r++) p[(h + r) * 2 + (a || r === 1 ? 1 : 0)] += (q * c[r]) / n;
    }
  }
  for (let h = 17; h <= 26; h++) out[h > 21 ? 5 : h - 17] += p[h * 2] + p[h * 2 + 1];
  return out;
}
const SCRATCH = new Float64Array(60);

// The same, exactly, without replacement. c is restored before returning.
function dealerExact(c, n, up, h17) {
  const out = new Float64Array(6);
  const go = (h, ace, m, q) => {
    const softNow = ace && h <= 11;
    const t = softNow ? h + 10 : h;
    if (t > 21) {
      out[5] += q;
      return;
    }
    if (t >= 17 && !(h17 && t === 17 && softNow)) {
      out[t - 17] += q;
      return;
    }
    for (let r = 1; r <= 10; r++) {
      const k = c[r];
      if (k <= 0) continue;
      c[r] = Math.max(0, k - 1);
      go(h + r, ace || r === 1, m - 1, (q * k) / m);
      c[r] = k;
    }
  };
  const bar = holeBar(up);
  const n1 = bar ? n - c[bar] : n;
  for (let r = 1; r <= 10; r++) {
    const k = c[r];
    if (r === bar || k <= 0) continue;
    c[r] = Math.max(0, k - 1);
    go(up + r, up === 1 || r === 1, n - 1, k / n1);
    c[r] = k;
  }
  return out;
}

export function dealerOdds(c, up, h17) {
  return dealerExact(c.slice(), countOf(c), up, h17);
}

// A solver for one dealer card and one set of unseen cards. All hands it is asked about must already be out of `unseen`.
export function solver(unseen, up, rules) {
  const c = unseen.slice();
  let n = countOf(c);
  const bar = holeBar(up);
  const exact = dealerExact(c, n, up, rules.h17);
  const fast0 = dealerFast(c, n, up, rules.h17, new Float64Array(6));
  const dealers = new Map();
  const bests = new Map();
  let key = 0;
  const POW = Array.from({ length: 11 }, (_, r) => (r ? 14 ** (r - 1) : 0));

  // Chance the next card the player sees is r. When the dealer has ruled out a ten or ace in the hole, that rank is
  // slightly likelier to come from the rest.
  const chance = (r) => {
    if (!bar) return c[r] / n;
    if (r === bar) return c[r] / (n - 1);
    return ((c[r] / (n - 1)) * (n - c[bar] - 1)) / (n - c[bar]);
  };
  const eachCard = (fn) => {
    let sum = 0;
    for (let r = 1; r <= 10; r++) {
      const k = c[r];
      if (k <= 0) continue;
      const p = chance(r);
      c[r] = Math.max(0, k - 1);
      n--;
      key += POW[r];
      sum += p * fn(r);
      key -= POW[r];
      n++;
      c[r] = k;
    }
    return sum;
  };
  const dealer = () => {
    let d = dealers.get(key);
    if (!d) {
      d = dealerFast(c, n, up, rules.h17, new Float64Array(6));
      for (let i = 0; i < 6; i++) d[i] += exact[i] - fast0[i];
      dealers.set(key, d);
    }
    return d;
  };
  const best21 = (h, ace) => (ace && h <= 11 ? h + 10 : h);
  const stand = (h, ace) => {
    const t = best21(h, ace);
    const d = dealer();
    let ev = d[5];
    for (let i = 0; i < 5; i++) ev += t > 17 + i ? d[i] : t < 17 + i ? -d[i] : 0;
    return ev;
  };
  const hit = (h, ace) => eachCard((r) => (h + r > 21 ? -1 : play(h + r, ace || r === 1)));
  const play = (h, ace) => {
    const t = best21(h, ace);
    const soft = ace && h <= 11;
    if (soft ? t >= 20 : t >= 18) return stand(h, ace);
    const k = key * 64 + h * 2 + (ace ? 1 : 0);
    let v = bests.get(k);
    if (v === undefined) {
      v = Math.max(stand(h, ace), hit(h, ace));
      bests.set(k, v);
    }
    return v;
  };
  const double = (h, ace) => 2 * eachCard((r) => (h + r > 21 ? -1 : stand(h + r, ace || r === 1)));

  // One hand of a split pair of v's, which may itself split again `deep` more times.
  const splitHand = (v, deep) =>
    eachCard((r) => {
      const ace = v === 1 || r === 1;
      if (v === 1) return stand(v + r, ace); // split aces get one card each
      const best = Math.max(play(v + r, ace), double(v + r, ace));
      return r === v && deep > 0 ? Math.max(best, 2 * splitHand(v, deep - 1)) : best;
    });

  return {
    stand: (hard, ace) => stand(hard, ace),
    hit: (hard, ace) => hit(hard, ace),
    double: (hard, ace) => double(hard, ace),
    split: (v, moreSplits) => 2 * splitHand(v, v === 1 ? 0 : Math.min(1, moreSplits)),
  };
}

// EV of each allowed move for a hand. `can` says which of double, split and surrender are open.
export function moveEVs({ cards, up, unseen, rules, can, moreSplits = 2, solve = null }) {
  const s = solve ?? solver(unseen, up, rules);
  const { hard } = handTotal(cards);
  const ace = cards.some((x) => val(x) === 1);
  const out = { stand: s.stand(hard, ace), hit: s.hit(hard, ace) };
  if (can.double) out.double = s.double(hard, ace);
  if (can.split && isPair(cards)) out.split = s.split(val(cards[0]), moreSplits);
  if (can.surrender) out.surrender = -0.5;
  return out;
}

// EV of the insurance side bet per unit of the original bet (it costs half a bet and pays 2 to 1).
export const insuranceEV = (unseen) => 0.5 * ((3 * unseen[10]) / countOf(unseen) - 1);

export function bestMove(evs) {
  return Object.keys(evs).reduce((a, b) => (evs[b] > evs[a] ? b : a));
}

// The player's edge for a whole round dealt from `c`, playing every hand at its best (insurance included).
export function roundEdge(c, rules, blackjackPays) {
  let edge = 0;
  const n = countOf(c);
  for (let up = 1; up <= 10; up++) {
    const pu = c[up] / n;
    const cu = c.slice();
    cu[up]--;
    for (let a = 1; a <= 10; a++) {
      for (let b = a; b <= 10; b++) {
        const pa = cu[a] / (n - 1);
        const cb = cu.slice();
        cb[a]--;
        const p = pu * pa * (cb[b] / (n - 2)) * (a === b ? 1 : 2);
        cb[b]--;
        const m = n - 3;
        const bar = holeBar(up);
        const dealerBJ = bar ? cb[bar] / m : 0;
        let ev;
        if (a === 1 && b === 10) ev = (1 - dealerBJ) * blackjackPays;
        else {
          const cards = [{ r: a }, { r: b }];
          const evs = moveEVs({ cards, up, unseen: cb, rules, can: { double: true, split: true, surrender: rules.surrender } });
          ev = -dealerBJ + (1 - dealerBJ) * evs[bestMove(evs)];
        }
        if (up === 1) ev += Math.max(0, insuranceEV(cb));
        edge += p * ev;
      }
    }
  }
  return edge;
}
