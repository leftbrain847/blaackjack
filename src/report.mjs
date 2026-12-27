// The shoe's record: every graded choice, kept whether or not teaching mode shows it. Pure.

export function newRecord() {
  return { rounds: 0, net: 0, moves: 0, movesRight: 0, bets: 0, betsRight: 0, cost: 0, peeks: 0, leaks: [] };
}

export function record(rec, r) {
  if (r.kind === 'bet') {
    rec.bets++;
    if (r.right) rec.betsRight++;
    return;
  }
  rec.moves++;
  if (r.right) rec.movesRight++;
  else {
    rec.cost += r.cost;
    rec.leaks.push(r);
    rec.leaks.sort((a, b) => b.cost - a.cost);
  }
}

export const percent = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
