// Cards, hand totals and the Hi-Lo count. A card is {r: 1..13, s: 0..3}; its value v is 1 (ace) to 10.

export const RANK_TEXT = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_TEXT = ['♠', '♥', '♣', '♦'];
export const SUIT_NAME = ['spades', 'hearts', 'clubs', 'diamonds'];

export const val = (c) => Math.min(c.r, 10);

// Hi-Lo: 2-6 count +1, 7-9 count 0, tens and aces count -1.
export const hiloTag = (v) => (v >= 2 && v <= 6 ? 1 : v === 1 || v === 10 ? -1 : 0);

export function handTotal(cards) {
  let hard = 0;
  let ace = false;
  for (const c of cards) {
    const v = val(c);
    hard += v;
    if (v === 1) ace = true;
  }
  const soft = ace && hard + 10 <= 21;
  return { total: soft ? hard + 10 : hard, soft, hard };
}

export const isPair = (cards) => cards.length === 2 && val(cards[0]) === val(cards[1]);
export const isNatural = (cards) => cards.length === 2 && handTotal(cards).total === 21;

export function newShoe(decks, rng) {
  const out = [];
  for (let d = 0; d < decks; d++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) out.push({ r, s });
  return shuffle(out, rng);
}

export function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Small seeded generator, for tests and tools. The game itself uses the browser's crypto (ui.mjs).
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
