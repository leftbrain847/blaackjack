// Basic strategy charts and the edge by true count, both worked out by the solver in ev.mjs (nothing typed in by hand).
// tools/gen_tables.mjs runs this once per rule set and saves the results in tables.data.mjs.
import { hiloTag } from './cards.mjs';
import { CONFIG } from './config.mjs';
import { bestMove, countOf, fullShoe, moveEVs, roundEdge } from './ev.mjs';

export const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 1]; // chart columns
export const HARD = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
export const SOFT = [13, 14, 15, 16, 17, 18, 19, 20];
export const PAIRS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 1];
export const EDGE_TCS = Array.from({ length: 25 }, (_, i) => i - 10); // -10 to +14

// Chart cells: S stand, H hit, P split; D/T double, else hit/stand; R/Q/V surrender, else hit/stand/split.
function cellCode(evs) {
  const plain = evs.stand > evs.hit ? 'stand' : 'hit';
  const best = bestMove(evs);
  if (best === 'double') return plain === 'hit' ? 'D' : 'T';
  if (best === 'split') return 'P';
  if (best === 'surrender') return evs.split > Math.max(evs.stand, evs.hit) ? 'V' : plain === 'hit' ? 'R' : 'Q';
  return best === 'stand' ? 'S' : 'H';
}

export function makeChart(rules) {
  const full = fullShoe(rules.decks);
  const evFor = (a, b, up) => {
    const c = full.slice();
    let w = 1;
    for (const v of [up, a, b]) {
      w *= c[v] / countOf(c);
      c[v]--;
    }
    const can = { double: true, split: a === b, surrender: rules.surrender };
    return { w: a === b ? w : 2 * w, evs: moveEVs({ cards: [{ r: a }, { r: b }], up, unseen: c, rules, can }) };
  };
  // Hard totals average over the two-card hands that make them (pairs have their own rows).
  const hard = HARD.map((t) =>
    UPS.map((up) => {
      const sum = {};
      let all = 0;
      for (let a = 2; a <= 10; a++) {
        const b = t - a;
        if (b <= a || b > 10) continue;
        const { w, evs } = evFor(a, b, up);
        all += w;
        for (const k in evs) sum[k] = (sum[k] ?? 0) + w * evs[k];
      }
      for (const k in sum) sum[k] /= all;
      return cellCode(sum);
    }).join(''),
  );
  const soft = SOFT.map((t) => UPS.map((up) => cellCode(evFor(1, t - 11, up).evs)).join(''));
  const pairs = PAIRS.map((v) => UPS.map((up) => cellCode(evFor(v, v, up).evs)).join(''));
  return { hard, soft, pairs };
}

// A full-size shoe whose mix of cards has the given true count. Keeping the size means true 0 is the real house edge
// off the top; a half-dealt shoe here would hand a 2-deck player single-deck odds.
export function tilted(decks, tc) {
  return fullShoe(decks).map((n, v) => n * (1 - (hiloTag(v) * tc) / 40));
}

export function makeEdges(rules) {
  return EDGE_TCS.map((tc) => +roundEdge(tilted(rules.decks, tc), rules, CONFIG.blackjackPays).toFixed(5));
}

