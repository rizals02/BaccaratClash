// Who gets what. All amounts are whole lamports of practice SOL, so nothing is lost to rounding:
// everything that goes in comes out as a payout, the tie pot or the table's cut.

/** Percent of the losing side that does not go to the winners, and the part of it for the tie pot. */
export const FEE_PCT = 5;
export const POT_PCT = 3;
/** Percent of the tie pot that a tie pays out. */
export const TIE_PAYS_PCT = 50;

export const poolsOf = (bets) => bets.reduce((p, b) => ((p[b.side] += b.amount), p), { player: 0, banker: 0 });

/** floor(a * b / c), exact even where a * b is too big for a plain number. */
export const mulDiv = (a, b, c) => Number((BigInt(a) * BigInt(b)) / BigInt(c));

/** What 1 SOL on this side brings back if it wins, stake included. Null while nobody is opposite. */
export function multiplier(pools, side, extra = 0) {
  const own = pools[side] + extra;
  const other = pools[side === 'player' ? 'banker' : 'player'];
  if (!own || !other) return null;
  return 1 + (other - Math.floor((other * FEE_PCT) / 100)) / own;
}

/** Exactly what a winning bet earns on top of its stake. */
export function winOf(pools, side, amount) {
  const other = pools[side === 'player' ? 'banker' : 'player'];
  return pools[side] && other ? mulDiv(other - Math.floor((other * FEE_PCT) / 100), amount, pools[side]) : 0;
}

/**
 * bets: [{ id, side, amount }], one per player.
 * Returns { kind, payouts: [{ id, amount }], potAfter, table }, where kind is
 * 'win', 'tie' or 'noclash' (one side was empty, so every bet goes back).
 */
export function settle(bets, winner, pot) {
  const pools = poolsOf(bets);
  const refund = () => bets.map((b) => ({ id: b.id, amount: b.amount }));
  if (!pools.player || !pools.banker) return { kind: 'noclash', payouts: refund(), potAfter: pot, potPaid: 0, table: 0 };

  if (winner === 'tie') {
    const share = Math.floor((pot * TIE_PAYS_PCT) / 100);
    const all = pools.player + pools.banker;
    let paid = 0;
    const payouts = bets.map((b) => {
      const extra = mulDiv(share, b.amount, all);
      paid += extra;
      return { id: b.id, amount: b.amount + extra };
    });
    return { kind: 'tie', payouts, potAfter: pot - paid, potPaid: paid, table: 0 };
  }

  const lost = pools[winner === 'player' ? 'banker' : 'player'];
  const fee = Math.floor((lost * FEE_PCT) / 100);
  const toPot = Math.floor((lost * POT_PCT) / 100);
  const prize = lost - fee;
  let paid = 0;
  const payouts = bets.filter((b) => b.side === winner).map((b) => {
    const won = winOf(pools, winner, b.amount);
    paid += won;
    return { id: b.id, amount: b.amount + won };
  });
  return { kind: 'win', payouts, potAfter: pot + toPot + (prize - paid), potPaid: 0, table: fee - toPot };
}
