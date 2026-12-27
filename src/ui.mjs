// The page: draws the table, deals events out one at a time, and shows the coach. All rules live in the other modules.
import { CONFIG, rulesKey } from './config.mjs';
import { RANK_TEXT, SUIT_NAME, SUIT_TEXT, handTotal } from './cards.mjs';
import { UPS, HARD, SOFT, PAIRS } from './strategy.mjs';
import { TABLES } from './tables.data.mjs';
import { SETTINGS, option, parseSettings, rulesFrom } from './settings.mjs';
import { act, allowed, canBet, countNow, deal, freshShoe, insure, newGame, shoeDone } from './game.mjs';
import { MOVE_NAME, gradeBet, gradeInsurance, gradeMove, headline, money, reason, signed, studyMove } from './coach.mjs';
import { newRecord, percent, record } from './report.mjs';

const $ = (id) => document.getElementById(id);
const BANK_KEY = 'blackjack.bankroll.v1';
const KEYS = { h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender' };
const UP_TEXT = (v) => (v === 1 ? 'A' : String(v));
const RESULT = { win: 'Win', lose: 'Lose', push: 'Push', bust: 'Bust', blackjack: 'Blackjack', surrender: 'Surrendered' };

// Text only ever goes in as text, never as markup.
function el(tag, props = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') n.textContent = v;
    else if (k === 'on') n.addEventListener('click', v);
    else if (k === 'cls') n.className = v;
    else if (v !== false && v !== undefined) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

function load(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key, v) {
  try { localStorage.setItem(key, v); } catch { /* private window: play on without saving */ }
}
function cryptoRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
}

let settings = parseSettings(load(SETTINGS.key));
const savedBank = Number(load(BANK_KEY));
const game = newGame(rulesFrom(settings), cryptoRandom, Number.isFinite(savedBank) && savedBank >= CONFIG.minBet ? savedBank : CONFIG.bankroll);

// What is on screen. It trails `game` while cards are being dealt.
const view = { dealer: [], hands: [], active: -1, count: countNow(game), pos: 0, bankroll: game.bankroll, busy: false, peek: false, bet: CONFIG.minBet, grade: null, study: null, reported: false };
let rec = newRecord();
let sheetClose = null;

// ---- Drawing ----

function cardEl(c, state = '') {
  if (c.hidden) return el('div', { cls: `card back ${state}`, role: 'img', 'aria-label': 'Face-down card' });
  const red = c.s % 2 === 1;
  return el('div', { cls: `card ${red ? 'red' : ''} ${state}`, role: 'img', 'aria-label': `${RANK_TEXT[c.r]} of ${SUIT_NAME[c.s]}` }, [
    el('b', { text: RANK_TEXT[c.r] }), el('s', { text: `${SUIT_TEXT[c.s]}\uFE0E` }), el('em', { text: `${SUIT_TEXT[c.s]}\uFE0E` }),
  ]);
}

function cardsEl(cards) {
  const row = el('div', { cls: `cards ${cards.length > 4 ? 'long' : ''} ${cards.length > 6 ? 'longer' : ''}` });
  for (const c of cards) {
    row.append(cardEl(c, c.fresh ? 'in' : c.turned ? 'turned' : ''));
    c.fresh = c.turned = false;
  }
  return row;
}

function totalText(cards) {
  const up = cards.filter((c) => !c.hidden);
  if (!up.length) return '';
  if (up.length === 1 && up[0].r === 1) return 'A';
  const { total, soft } = handTotal(up);
  return soft && total < 21 && up.length > 1 ? `soft ${total}` : String(total);
}

function drawStage() {
  const stage = $('stage');
  if (!view.dealer.length && !view.hands.length) {
    const group = (tag, ranks) => el('div', {}, [el('div', { cls: 'cards' }, ranks.map(([r, s]) => cardEl({ r, s }))), el('span', { text: tag })]);
    stage.replaceChildren(el('div', { cls: 'intro' }, [
      el('h2', { text: 'Keep the count' }),
      el('div', { cls: 'primer' }, [group('+1', [[2, 1], [6, 0]]), group('0', [[7, 2], [9, 3]]), group('−1', [[10, 1], [1, 0]])]),
      el('p', { text: 'Add these up as cards are dealt. Divide by the decks left. When the number is high, bet more.' }),
    ]));
    return;
  }
  const many = view.hands.length > 1;
  const hands = view.hands.map((h, i) => {
    const tone = !h.result ? '' : h.net > 0 ? 'good' : h.net < 0 ? 'bad' : '';
    return el('div', { cls: `hand ${i === view.active ? 'active' : ''} ${h.result ? 'over' : ''}` }, [
      cardsEl(h.cards),
      el('div', { cls: 'tags' }, [
        el('span', { cls: 'tag', text: totalText(h.cards) }),
        h.result ? el('span', { cls: `tag ${tone}`, text: `${many && h.net ? '' : RESULT[h.result]}${h.net ? ` ${h.net > 0 ? '+' : ''}${money(h.net)}` : ''}`.trim() }) : el('span', { cls: 'bet', text: `Bet ${money(h.bet)}` }),
      ]),
    ]);
  });
  stage.replaceChildren(el('div', { cls: 'table' }, [
    el('div', { cls: 'hand' }, [el('div', { cls: 'tags' }, [el('span', { cls: 'bet', text: 'Dealer' }), view.dealer.length ? el('span', { cls: 'tag', text: totalText(view.dealer) }) : null]), cardsEl(view.dealer)]),
    el('div', { cls: `hands ${many ? 'many' : ''}` }, hands),
  ]));
  for (const row of stage.querySelectorAll('.hands, .hand > .cards')) fitRow(row, stage.clientWidth - 12);
}

// Long hands and four-way splits shrink their cards until the row fits.
function fitRow(row, room) {
  const kids = [...row.children];
  const wide = row.matches('.hands') ? kids.reduce((a, k) => a + k.offsetWidth + 8, -8) : row.offsetWidth;
  const card = row.querySelector('.card');
  if (card && wide > room) row.style.setProperty('--ch', `${(card.offsetHeight * room) / wide}px`);
}

function drawStats() {
  $('bankroll').textContent = money(view.bankroll);
  const size = game.shoe.length;
  $('tray-fill').style.width = `${(100 * view.pos) / size}%`;
  $('tray-cut').style.left = `${(100 * game.cut) / size}%`;
  $('tray').setAttribute('aria-label', `Discard tray, ${game.rules.decks} deck shoe. The red line is the cut card.`);
  $('tray-label').textContent = view.peek ? `${view.count.decksLeft.toFixed(1)} left` : 'Discards';
  $('count').setAttribute('aria-pressed', String(view.peek));
  $('count-label').textContent = view.peek ? `True ${signed(view.count.tc)}` : 'Count';
  $('count-text').textContent = view.peek ? signed(view.count.rc, 0) : 'Tap to peek';
}

function drawCoach() {
  const box = $('coach');
  box.hidden = !settings.teach;
  if (!settings.teach) return;
  const r = view.grade;
  if (!r) {
    box.replaceChildren(
      el('div', { cls: 'coach-head' }, [el('b', { text: 'Coach' })]),
      el('p', { cls: 'muted', text: 'Choose first. After each bet and move, the best play for the count shows up here, with the odds behind it.' }),
      el('p', { cls: 'muted', text: 'Want to test yourself? Turn Teaching off and get your grades at the end of the shoe.' }),
    );
    return;
  }
  const where = r.kind === 'bet' ? 'Your bet' : r.kind === 'insurance' ? 'Insurance' : `Last move: ${r.hand} vs ${UP_TEXT(r.up)}`;
  const tone = r.right ? 'good' : 'bad';
  const options = r.options?.map((o) => el('div', { cls: o.move === r.best ? 'best' : o.move === r.chosen && !r.right ? 'miss' : '' }, [
    document.createTextNode(MOVE_NAME[o.move]), el('b', { text: money(Math.round(o.ev * r.bet * 100) / 100) }),
  ]));
  box.replaceChildren(...[
    el('div', { cls: 'coach-head' }, [el('b', { cls: tone, text: `${r.right ? '✓' : '✗'} ${headline(r)}` }), el('span', { text: where })]),
    options && el('div', { cls: 'evs', role: 'group', 'aria-label': 'Average result of each move' }, options),
    el('p', { text: reason(r) }),
    el('p', { cls: 'count' }, [el('span', { text: `Count ${signed(r.count.rc, 0)} ÷ ${r.count.decksLeft.toFixed(1)} decks left = true ${signed(r.count.tc)}` }), options ? el('span', { text: '$ on average' }) : null]),
  ].filter(Boolean));
}

function drawControls() {
  const box = $('controls');
  const btn = (cls, text, on, disabled = false) => el('button', { type: 'button', cls, text, on, disabled });
  const off = view.busy;
  let kids;
  if (game.phase === 'play' || (view.busy && view.hands.length && !view.settled)) {
    const can = off ? {} : allowed(game);
    const move = (m, cls) => { const b = btn(cls, MOVE_NAME[m], () => doMove(m), !can[m]); b.dataset.move = m; return b; };
    kids = [move('hit', 'w3 solid'), move('stand', 'w3 solid'), move('double', 'w2'), move('split', 'w2'), move('surrender', 'w2')];
  }
  if (game.phase === 'insurance' && !off) {
    const cost = game.hands[0].bet / 2;
    kids = [el('div', { cls: 'ask', text: `Insurance for ${money(cost)}?` }), btn('w3', 'No', () => doInsurance(false)), btn('w3', 'Take it', () => doInsurance(true))];
  }
  if (!kids && view.bankroll < CONFIG.minBet) {
    kids = [el('div', { cls: 'ask', text: 'You are out of chips.' }), btn('w6 solid', `Buy in for ${money(CONFIG.bankroll)}`, buyIn)];
  }
  if (!kids && (shoeDone(game) || view.newRules)) {
    kids = [el('div', { cls: 'ask', text: view.newRules ? 'New rules, new shoe.' : 'Cut card is out. Time to shuffle.' }), btn('w6 solid', 'See shoe report', showReport, off)];
  }
  if (!kids) {
    const top = Math.min(CONFIG.maxBet, view.bankroll);
    const chips = CONFIG.chips.map((c) => { const b = btn('chip', String(c), () => setBet(view.bet + c), off || view.bet >= top); b.setAttribute('aria-label', `Add ${money(c)}`); return b; });
    kids = [
      el('div', { cls: 'betline' }, [...chips, btn('chip-clear', 'Clear', () => setBet(0), off || !view.bet)]),
      btn('w6 solid', view.bet >= CONFIG.minBet ? `Deal for ${money(view.bet)}` : `Bet ${money(CONFIG.minBet)} or more`, doDeal, off || !canBet(game, view.bet)),
    ];
    kids[1].id = 'deal';
  }
  const kept = document.activeElement?.dataset?.move;
  box.replaceChildren(...kids);
  if (kept) box.querySelector(`[data-move=${kept}]`)?.focus();
}

function drawFoot() {
  $('score').textContent = settings.teach
    ? rec.moves ? `This shoe: ${rec.movesRight} of ${rec.moves} moves right` : `Bets ${money(CONFIG.minBet)} to ${money(CONFIG.maxBet)}`
    : 'Grades come at the end of the shoe';
  $('keys').textContent = game.phase === 'play' ? 'H hit · S stand · D double · P split · R surrender' : 'Space deal · C count';
  $('teach').setAttribute('aria-checked', String(settings.teach));
}

function paint() {
  drawStage();
  drawStats();
  drawCoach();
  drawControls();
  drawFoot();
}

// ---- Playing ----

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function playOut(events) {
  view.busy = true;
  const step = option('pace', settings.pace).value;
  for (const e of events) {
    let wait = step;
    if (e.count) view.count = e.count;
    if (e.type === 'card') view.hands[e.to].cards.push({ ...e.card, fresh: true });
    if (e.type === 'dealer') view.dealer.push({ ...e.card, hidden: Boolean(e.hidden), fresh: true });
    if (e.type === 'bet') [view.hands[e.to].bet, wait] = [e.bet, 0];
    if (e.type === 'split') {
      const h = view.hands[e.to];
      view.hands.splice(e.to + 1, 0, { cards: [h.cards.pop()], bet: h.bet });
    }
    if (e.type === 'peek' && !e.blackjack) wait = 0;
    if (e.type === 'turn') [view.active, wait] = [e.to, 0];
    if (e.type === 'reveal') {
      view.active = -1;
      Object.assign(view.dealer[1], { hidden: false, turned: true });
    }
    if (e.type === 'settle') {
      game.hands.forEach((h, i) => Object.assign(view.hands[i], { result: h.result, net: h.net, bet: h.bet }));
      view.settled = true;
      wait = 0;
    }
    if (e.type === 'card' || e.type === 'dealer') view.pos++;
    if (e.type === 'card' && view.hands.length > 1) view.active = e.to;
    if (wait) {
      paint();
      await pause(wait);
    }
  }
  view.busy = false;
  view.pos = game.pos;
  view.bankroll = game.bankroll;
  view.count = countNow(game);
  if (view.settled) endRound();
  paint();
  if (game.phase === 'play') setTimeout(() => { if (game.phase === 'play' && !view.busy) view.study ??= studyMove(game); }, 30);
}

function endRound() {
  rec.rounds++;
  rec.net += game.net;
  save(BANK_KEY, String(game.bankroll));
  if (view.bet > game.bankroll) view.bet = Math.floor(game.bankroll / 5) * 5;
  const results = view.hands.map((h) => RESULT[h.result]).join(', ');
  $('say').textContent = `Dealer ${totalText(view.dealer)}. ${results}. ${game.net < 0 ? 'Down' : 'Up'} ${money(Math.abs(game.net))}.`;
  const over = () => shoeDone(game) || view.newRules;
  if (over()) setTimeout(() => { if (!view.reported && !sheetClose && over()) showReport(); }, 1600);
}

function took(grade) {
  record(rec, grade);
  view.grade = grade;
}

function setBet(x) {
  view.bet = Math.min(x, CONFIG.maxBet, Math.floor(view.bankroll / 5) * 5);
  drawControls();
}

function doDeal() {
  if (view.busy || !canBet(game, view.bet) || shoeDone(game) || view.newRules) return;
  took(gradeBet(game, view.bet));
  view.dealer = [];
  view.hands = [{ cards: [], bet: view.bet }];
  view.settled = view.peek = false;
  view.active = 0;
  const events = deal(game, view.bet);
  view.bankroll = game.bankroll;
  playOut(events);
}

function doInsurance(take) {
  if (view.busy || game.phase !== 'insurance') return;
  took(gradeInsurance(game, take));
  const events = insure(game, take);
  view.bankroll = game.phase === 'bet' ? view.bankroll : game.bankroll;
  playOut(events);
}

function doMove(m) {
  if (view.busy || !allowed(game)[m]) return;
  took(gradeMove(game, m, view.study ?? undefined));
  view.study = null;
  playOut(act(game, m));
}

function buyIn() {
  game.bankroll = view.bankroll = CONFIG.bankroll;
  view.bet = CONFIG.minBet;
  save(BANK_KEY, String(game.bankroll));
  paint();
}

function startShoe() {
  view.newRules = false;
  game.rules = rulesFrom(settings);
  freshShoe(game);
  rec = newRecord();
  Object.assign(view, { dealer: [], hands: [], active: -1, pos: 0, count: countNow(game), peek: false, grade: null, study: null, settled: false, reported: false });
  paint();
}

function peek() {
  view.peek = !view.peek;
  if (view.peek) rec.peeks++;
  drawStats();
}

// ---- Sheets ----

function openSheet(title, doneText, body, onClose) {
  const back = document.activeElement;
  $('sheet-title').textContent = title;
  $('sheet-done').textContent = doneText;
  $('sheet-body').replaceChildren(...body);
  $('scrim').hidden = false;
  $('app').inert = true;
  $('sheet-done').focus();
  sheetClose = () => {
    sheetClose = null;
    $('scrim').hidden = true;
    $('app').inert = false;
    if (back?.isConnected) back.focus();
    onClose?.();
  };
}

function showReport() {
  view.reported = true;
  const tile = (label, value) => el('div', {}, [el('span', { text: label }), el('b', { text: value })]);
  const leaks = rec.leaks.slice(0, 4).map((r) => {
    const spot = r.kind === 'insurance' ? 'Insurance' : `${r.hand[0].toUpperCase()}${r.hand.slice(1)} vs ${UP_TEXT(r.up)}`;
    return el('li', { text: `${spot} at true ${signed(r.count.tc)}: you chose ${MOVE_NAME[r.chosen].toLowerCase()}, ${MOVE_NAME[r.best].toLowerCase()} was better by ${money(Math.round(r.cost * 100) / 100)}.` });
  });
  openSheet('Shoe report', 'New shoe', [
    el('div', { cls: 'tiles' }, [
      tile('Moves right', percent(rec.movesRight, rec.moves)), tile('Bets right', percent(rec.betsRight, rec.bets)),
      tile('Cost of mistakes', money(Math.round(rec.cost * 100) / 100)), tile(`Result over ${rec.rounds} ${rec.rounds === 1 ? 'round' : 'rounds'}`, `${rec.net > 0 ? '+' : ''}${money(rec.net)}`),
    ]),
    leaks.length ? el('div', {}, [el('p', { cls: 'set-label', text: 'Costliest moves' }), el('ul', { cls: 'leaks' }, leaks)]) : el('p', { text: rec.moves ? 'No costly moves this shoe.' : 'No moves to grade this shoe.' }),
    el('p', { cls: 'set-blurb', text: `You peeked at the count ${rec.peeks} ${rec.peeks === 1 ? 'time' : 'times'}. One shoe's result is mostly luck; the grades are the skill.` }),
  ], startShoe);
}

function chartEl(rules) {
  const t = TABLES[rulesKey(rules)];
  const look = { S: 'S', H: 'H', P: 'P', D: 'D', T: 'D', R: 'R', Q: 'R', V: 'R' };
  const row = (name, cells) => el('tr', {}, [el('th', { scope: 'row', text: name }), ...[...cells].map((c) => el('td', { cls: `c-${look[c]}`, text: look[c] }))]);
  const pairName = (v) => (v === 1 ? 'A,A' : `${v},${v}`);
  return el('table', { cls: 'chart' }, [
    el('thead', {}, [el('tr', {}, [el('th', { text: '' }), ...UPS.map((u) => el('th', { scope: 'col', text: UP_TEXT(u) }))])]),
    el('tbody', {}, [
      ...HARD.map((h, i) => (h >= 8 && h <= 17 ? row(String(h), t.hard[i]) : null)),
      ...SOFT.map((s, i) => row(`A,${s - 11}`, t.soft[i])),
      ...PAIRS.map((v, i) => row(pairName(v), t.pairs[i])),
    ].filter(Boolean)),
  ]);
}

function showSettings() {
  const rows = [];
  for (const [key, c] of Object.entries(SETTINGS.choices)) {
    const note = el('p', { cls: 'set-blurb', text: option(key, settings[key]).note });
    const seg = el('div', { cls: 'seg', role: 'group', 'aria-label': c.heading });
    for (const o of c.options) {
      seg.append(el('button', { type: 'button', text: o.label, 'aria-pressed': String(o.id === settings[key]), on: (e) => {
        settings[key] = o.id;
        note.textContent = o.note;
        for (const b of seg.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        drawChart();
        save(SETTINGS.key, JSON.stringify(settings));
      } }));
    }
    rows.push(el('div', { cls: 'set-row' }, [el('p', { cls: 'set-label', text: c.heading }), seg, note]));
  }
  for (const [key, s] of Object.entries(SETTINGS.sliders)) {
    const value = el('span', { cls: 'set-value', text: `${settings[key]}${s.unit}` });
    const range = el('input', { type: 'range', cls: 'set-range', min: s.min, max: s.max, step: s.step, 'aria-label': s.heading });
    range.value = settings[key];
    range.addEventListener('input', () => {
      settings[key] = Number(range.value);
      value.textContent = `${settings[key]}${s.unit}`;
      save(SETTINGS.key, JSON.stringify(settings));
    });
    rows.push(el('div', { cls: 'set-row' }, [el('div', { cls: 'set-head' }, [el('p', { cls: 'set-label', text: s.heading }), value]), range, el('p', { cls: 'set-blurb', text: s.note })]));
  }
  const chartBox = el('div');
  const drawChart = () => chartBox.replaceChildren(
    el('p', { text: 'Your hand down the side, the dealer\'s card across the top. This is the best play when you aren\'t counting.' }), chartEl(rulesFrom(settings)),
    el('p', { cls: 'set-blurb', text: 'H hit, S stand, D double, P split, R surrender. If you can\'t double, hit, but stand on soft 18 and 19. If you can\'t surrender, hit, but stand on 17 and split 8s.' }),
  );
  drawChart();
  const how = [
    'Count: 2 to 6 are +1, 7 to 9 are 0, tens and aces are −1. The running count divided by the decks left is the true count.',
    'Moves: the coach works out the average result of every move from the cards a counter would expect to be left, given the running count, the decks left and the cards on the table. It plays out the possible draws. Moves within 0.2% of a bet of each other both count as right.',
    'Bets: your edge at each true count comes from the same maths, about half a percent per count. The suggested bet is half of the Kelly bet for your bankroll, and anything from half to double that is graded as right.',
    'Table: blackjack pays 3 to 2, double any two cards, double after a split, up to four hands, split aces get one card, and the dealer checks for blackjack first.',
    'It is an average, so good moves often lose. Play money only.',
  ].map((t) => el('p', { text: t }));
  openSheet('Settings', 'Done', [
    ...rows, el('p', { cls: 'set-blurb', text: 'Changing decks, rules or shoe depth starts a new shoe after this hand.' }),
    el('details', {}, [el('summary', { text: 'Basic strategy chart' }), chartBox]),
    el('details', {}, [el('summary', { text: 'How the coach works' }), el('div', {}, how)]),
  ], () => {
    // Rules never change under a hand, a bet or an unread report: finish the hand, show the grades, then shuffle.
    view.newRules = JSON.stringify(rulesFrom(settings)) !== JSON.stringify(game.rules);
    if (view.newRules && game.phase === 'bet' && !view.busy) (rec.rounds ? showReport : startShoe)();
  });
}

// ---- Wiring ----

$('gear').addEventListener('click', showSettings);
$('count').addEventListener('click', peek);
$('teach').addEventListener('click', () => {
  settings.teach = !settings.teach;
  save(SETTINGS.key, JSON.stringify(settings));
  paint();
});
$('sheet-done').addEventListener('click', () => sheetClose?.());
$('scrim').addEventListener('click', (e) => { if (e.target === $('scrim')) sheetClose?.(); });
document.addEventListener('keydown', (e) => {
  if (sheetClose) {
    if (e.key === 'Escape') sheetClose();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'c') peek();
  else if (KEYS[k]) doMove(KEYS[k]);
  else if (k === ' ' && !(document.activeElement instanceof HTMLButtonElement)) {
    e.preventDefault();
    doDeal();
  }
});

paint();
