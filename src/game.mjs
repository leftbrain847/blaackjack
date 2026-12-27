// The table: shoe, bets, rounds and payouts. Pure state, no DOM. Every step returns the list of things that happened,
// in order, so the page can deal them out one by one.
import { CONFIG } from './config.mjs';
import { handTotal, hiloTag, isNatural, isPair, newShoe, shuffle, val } from './cards.mjs';

export function newGame(rules, rng, bankroll = CONFIG.bankroll) {
  const g = { rules, rng, bankroll, shoes: 0, phase: 'bet', dealer: { cards: [], hidden: false }, hands: [], active: -1, insurance: 0 };
  freshShoe(g);
  return g;
}

export function freshShoe(g) {
  g.shoe = newShoe(g.rules.decks, g.rng);
  g.pos = 0;
  g.rc = 0;
  g.shoes++;
  g.cut = Math.min(Math.round(g.shoe.length * (g.rules.depth ?? 0.75)), g.shoe.length - CONFIG.minUnseen);
}

export const shoeDone = (g) => g.phase === 'bet' && g.pos >= g.cut;

// What a counter at the table knows right now. The dealer's face-down card is still unseen.
export function countNow(g) {
  const unseen = g.shoe.length - g.pos + (g.dealer.hidden ? 1 : 0);
  const decksLeft = unseen / 52;
  return { rc: g.rc, unseen, decksLeft, tc: g.rc / decksLeft };
}

export function visibleValues(g) {
  const out = g.hands.flatMap((h) => h.cards.map(val));
  g.dealer.cards.forEach((c, i) => { if (!(i === 1 && g.dealer.hidden)) out.push(val(c)); });
  return out;
}

function draw(g) {
  if (g.pos >= g.shoe.length) {
    // Out of cards mid-round (only a freak run of tiny cards gets here): shuffle the discards back in.
    const onTable = new Set([...g.dealer.cards, ...g.hands.flatMap((h) => h.cards)]);
    const back = g.shoe.filter((c) => !onTable.has(c));
    const kept = g.shoe.filter((c) => onTable.has(c));
    g.shoe = [...kept, ...shuffle(back, g.rng)];
    g.pos = kept.length;
    g.rc = visibleValues(g).reduce((a, v) => a + hiloTag(v), 0);
  }
  return g.shoe[g.pos++];
}

const see = (g, c) => { g.rc += hiloTag(val(c)); };
const snap = (g) => ({ count: countNow(g) });

function dealTo(g, i, ev, sideways = false) {
  const c = draw(g);
  g.hands[i].cards.push(c);
  see(g, c);
  ev.push({ type: 'card', to: i, card: c, sideways, ...snap(g) });
}

export function canBet(g, amount) {
  return g.phase === 'bet' && Number.isFinite(amount) && amount >= CONFIG.minBet && amount <= CONFIG.maxBet && amount <= g.bankroll;
}

export function deal(g, amount) {
  if (!canBet(g, amount)) throw new Error('bet not allowed');
  if (shoeDone(g)) throw new Error('shuffle first');
  const ev = [];
  g.startBankroll = g.bankroll;
  g.bankroll -= amount;
  g.insurance = 0;
  g.hands = [{ cards: [], bet: amount, done: false, split: false }];
  g.dealer = { cards: [], hidden: false };
  g.active = 0;
  dealTo(g, 0, ev);
  const up = draw(g);
  g.dealer.cards.push(up);
  see(g, up);
  ev.push({ type: 'dealer', card: up, ...snap(g) });
  dealTo(g, 0, ev);
  const hole = draw(g);
  g.dealer.cards.push(hole);
  g.dealer.hidden = true;
  ev.push({ type: 'dealer', card: hole, hidden: true, ...snap(g) });
  if (val(up) === 1 && g.bankroll >= amount / 2) {
    g.phase = 'insurance';
    return ev;
  }
  return afterPeek(g, ev);
}

export function insure(g, take) {
  if (g.phase !== 'insurance') throw new Error('no insurance now');
  if (take) {
    g.insurance = g.hands[0].bet / 2;
    g.bankroll -= g.insurance;
  }
  return afterPeek(g, []);
}

function afterPeek(g, ev) {
  const up = val(g.dealer.cards[0]);
  if (up === 1 || up === 10) ev.push({ type: 'peek', blackjack: isNatural(g.dealer.cards) });
  if (isNatural(g.dealer.cards) || isNatural(g.hands[0].cards)) return finish(g, ev);
  g.phase = 'play';
  return ev;
}

// Moves open to the active hand.
export function allowed(g) {
  if (g.phase !== 'play') return {};
  const h = g.hands[g.active];
  const two = h.cards.length === 2;
  const canPay = g.bankroll >= h.bet;
  return {
    stand: true,
    hit: true,
    double: two && canPay,
    split: isPair(h.cards) && canPay && g.hands.length < CONFIG.maxHands,
    surrender: Boolean(g.rules.surrender) && two && !h.split,
  };
}

export function act(g, move) {
  if (!allowed(g)[move]) throw new Error(`${move} is not allowed`);
  const ev = [];
  const i = g.active;
  const h = g.hands[i];
  if (move === 'stand') h.done = true;
  if (move === 'hit') dealTo(g, i, ev);
  if (move === 'double') {
    g.bankroll -= h.bet;
    h.bet *= 2;
    h.doubled = true;
    ev.push({ type: 'bet', to: i, bet: h.bet });
    dealTo(g, i, ev, true);
    h.done = true;
  }
  if (move === 'surrender') {
    h.surrendered = true;
    h.done = true;
  }
  if (move === 'split') {
    g.bankroll -= h.bet;
    const aces = val(h.cards[0]) === 1;
    const other = { cards: [h.cards.pop()], bet: h.bet, done: false, split: true };
    h.split = true;
    g.hands.splice(i + 1, 0, other);
    ev.push({ type: 'split', to: i });
    dealTo(g, i, ev);
    if (aces) {
      dealTo(g, i + 1, ev);
      h.done = other.done = true;
    }
  }
  return advance(g, ev);
}

function advance(g, ev) {
  while (g.active < g.hands.length) {
    const h = g.hands[g.active];
    if (h.cards.length === 1) dealTo(g, g.active, ev); // a split hand gets its second card when its turn comes
    if (handTotal(h.cards).total >= 21) h.done = true;
    if (!h.done) {
      ev.push({ type: 'turn', to: g.active });
      return ev;
    }
    g.active++;
  }
  return finish(g, ev);
}

const isBust = (h) => handTotal(h.cards).total > 21;

function finish(g, ev) {
  g.active = -1;
  const d = g.dealer;
  d.hidden = false;
  see(g, d.cards[1]);
  ev.push({ type: 'reveal', ...snap(g) });
  const dealerBJ = isNatural(d.cards);
  const playerBJ = g.hands.length === 1 && !g.hands[0].split && isNatural(g.hands[0].cards);
  const live = !dealerBJ && !playerBJ && g.hands.some((h) => !isBust(h) && !h.surrendered);
  if (live) {
    for (;;) {
      const { total, soft } = handTotal(d.cards);
      if (total > 17 || (total === 17 && !(soft && g.rules.h17))) break;
      const c = draw(g);
      d.cards.push(c);
      see(g, c);
      ev.push({ type: 'dealer', card: c, ...snap(g) });
    }
  }
  const dt = handTotal(d.cards).total;
  for (const h of g.hands) {
    const t = handTotal(h.cards).total;
    let back = 0;
    if (h.surrendered) [h.result, back] = ['surrender', h.bet / 2];
    else if (t > 21) h.result = 'bust';
    else if (playerBJ && !dealerBJ) [h.result, back] = ['blackjack', h.bet * (1 + CONFIG.blackjackPays)];
    else if (dealerBJ && !playerBJ) h.result = 'lose';
    else if (dt > 21 || t > dt) [h.result, back] = ['win', h.bet * 2];
    else if (t === dt) [h.result, back] = ['push', h.bet];
    else h.result = 'lose';
    h.net = back - h.bet;
    g.bankroll += back;
  }
  if (g.insurance && dealerBJ) g.bankroll += g.insurance * 3;
  g.net = g.bankroll - g.startBankroll;
  g.phase = 'bet';
  ev.push({ type: 'settle', net: g.net, dealerBJ, ...snap(g) });
  return ev;
}
