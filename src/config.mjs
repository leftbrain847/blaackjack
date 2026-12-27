// Every tunable number in one place. Pure data.

export const CONFIG = {
  bankroll: 10000,
  minBet: 10,
  maxBet: 1000,
  chips: [10, 25, 100, 500],
  blackjackPays: 1.5,
  maxHands: 4, // split up to this many hands
  minUnseen: 30, // never start a round with fewer unseen cards than this
  coach: {
    closeCall: 0.002, // EV gap (in bets) under which two moves count as equally good
    kelly: 0.5, // share of the full Kelly bet the coach suggests
    variance: 1.31, // per-round variance of blackjack, in bets squared (tools/simulate.mjs measured 1.31)
    betLow: 0.5, // a bet from this share of the suggestion...
    betHigh: 2, // ...up to this multiple of it is graded as right
    flipRange: 8, // look for a change of move within this many true counts
  },
};

export const DEFAULT_RULES = { decks: 6, h17: true, surrender: true };

export function rulesKey(r) {
  return `${r.decks}${r.h17 ? 'H' : 'S'}${r.surrender ? 'R' : 'N'}`;
}
