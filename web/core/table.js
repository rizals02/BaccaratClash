// One table and its rounds: bet, lock, deal, result, and again. It holds no timers and talks to
// nobody. The server and the in-browser practice table both drive it by calling tick().
import { betsHashOf, drawHand, seedHashOf } from './baccarat.js';
import { poolsOf, settle } from './money.js';

/** Practice SOL, counted in lamports like the real thing. It has no value and never touches the chain. */
export const SOL = 1_000_000_000;
export const START = 20 * SOL;
export const MIN_BET = SOL / 10;
export const MAX_BET = 10 * SOL;
/** Below this you can take a new START balance, free. */
export const REFILL_BELOW = MIN_BET;
export const TIMES = { bet: 15_000, lock: 2_500, card: 850, third: 1_700, settleGap: 700, result: 6_500, drawTimeout: 20_000 };

/** When each card turns over, in ms after the deal starts. Order: P, B, P, B, then thirds. */
export function dealTimes(hand, t = TIMES) {
  const times = { player: [0, 2], banker: [1, 3] };
  for (const side of ['player', 'banker']) times[side] = times[side].map((n) => 350 + n * t.card);
  let at = 350 + 3 * t.card;
  for (const side of ['player', 'banker']) if (hand[side][2]) times[side].push((at += t.third));
  return { ...times, end: at + t.settleGap };
}

export class RuleError extends Error {}

/**
 * accounts: { get(id) -> { id, name, balance, bot } | null, move(id, cents, round, why) }
 * entropy(round, announce): a promise of { text, label } that must not be knowable before it is
 * called. announce(text) tells everyone where it will come from, before it exists.
 * newSeed(): 64 hex characters nobody can guess.
 */
export class Table {
  constructor({ accounts, entropy, newSeed, run = null, now = Date.now, times = TIMES, round = 1, pot = 0, history = [], onChange = () => {}, onRound = () => {}, onDrawError = () => {} }) {
    Object.assign(this, { accounts, entropy, newSeed, run, now, times, pot, onChange, onRound, onDrawError });
    this.history = history;
    this.open(round);
  }

  open(no) {
    const seed = this.newSeed();
    this.no = no;
    this.phase = 'bet';
    this.seed = seed;
    this.seedHash = seedHashOf(seed);
    this.bets = new Map();
    this.betsHash = this.draw = this.target = this.hand = this.outcome = null;
    this.startedAt = this.now();
    this.endsAt = this.startedAt + this.times.bet;
    this.onChange('open');
  }

  /** Adds to a bet. One side per round, and a bet cannot be taken back. */
  bet(id, side, amount) {
    if (this.phase !== 'bet' || this.now() >= this.endsAt) throw new RuleError('Betting is closed. Wait for the next hand.');
    if (side !== 'player' && side !== 'banker') throw new RuleError('Pick Player or Banker.');
    if (!Number.isSafeInteger(amount) || amount < MIN_BET) throw new RuleError('The smallest bet is 0.1 SOL.');
    const account = this.accounts.get(id);
    if (!account) throw new RuleError('Sit down at the table first.');
    const mine = this.bets.get(id);
    if (mine && mine.side !== side) throw new RuleError('You already picked the other side for this hand.');
    if ((mine?.amount ?? 0) + amount > MAX_BET) throw new RuleError(`The most you can bet on one hand is ${MAX_BET / SOL} SOL.`);
    if (account.balance < amount) throw new RuleError('You don’t have that much practice SOL.');
    this.accounts.move(id, -amount, this.no, 'bet');
    this.bets.set(id, { id, side, amount: (mine?.amount ?? 0) + amount, name: account.name, bot: Boolean(account.bot) });
    this.onChange('bet');
  }

  list() { return [...this.bets.values()]; }

  tick() {
    const now = this.now();
    if (now < this.endsAt) return;
    if (this.phase === 'bet') return this.lock(now);
    if (this.phase === 'lock') {
      if (this.draw) return this.deal(now);
      if (this.drawFailed || now > this.endsAt + this.times.drawTimeout) return this.cancel(now);
      return;
    }
    if (this.phase === 'deal') return this.finish(now);
    return this.open(this.no + 1);
  }

  lock(now) {
    this.phase = 'lock';
    this.betsHash = betsHashOf(this.list());
    this.startedAt = now;
    this.endsAt = now + this.times.lock;
    this.drawFailed = false;
    const no = this.no;
    // Asked for only now, when the bets can no longer change.
    Promise.resolve().then(() => this.entropy(no, (target) => {
      if (this.no === no && this.phase === 'lock') { this.target = target; this.onChange('target'); }
    })).then(
      (draw) => { if (this.no === no && this.phase === 'lock') this.draw = draw; },
      (error) => { if (this.no === no) this.drawFailed = true; this.onDrawError(error, no); },
    );
    this.onChange('lock');
  }

  deal(now) {
    this.phase = 'deal';
    this.hand = drawHand({ round: this.no, seed: this.seed, entropy: this.draw.text, betsHash: this.betsHash });
    this.startedAt = now;
    this.endsAt = now + dealTimes(this.hand, this.times).end;
    this.onChange('deal');
  }

  finish(now) {
    const bets = this.list();
    const outcome = settle(bets, this.hand.winner, this.pot);
    this.close(now, { ...outcome, winner: this.hand.winner });
  }

  /** No random number arrived, so there is no hand and every bet goes back. */
  cancel(now) {
    this.close(now, { kind: 'cancelled', winner: null, payouts: this.list().map((b) => ({ id: b.id, amount: b.amount })), potAfter: this.pot, potPaid: 0, table: 0 });
  }

  close(now, outcome) {
    const bets = this.list();
    this.outcome = outcome;
    const record = {
      potBefore: this.pot, target: this.target, run: this.run,
      no: this.no, at: now, winner: outcome.winner, kind: outcome.kind, hand: this.hand, pools: poolsOf(bets),
      bets: bets.map(({ id, side, amount }) => ({ id, side, amount })), payouts: outcome.payouts, pot: outcome.potAfter,
      seed: this.seed, seedHash: this.seedHash, betsHash: this.betsHash, entropy: this.draw?.text ?? null, source: this.draw?.label ?? null,
    };
    // One call, so the server can save the round and every payout together or not at all.
    this.onRound(record);
    this.pot = outcome.potAfter;
    if (this.hand) {
      this.history = [...this.history, { no: this.no, winner: this.hand.winner, p: this.hand.playerTotal, b: this.hand.bankerTotal }];
      // Six at a time, a whole column, so the scorecard does not shift with every hand.
      if (this.history.length > 126) this.history = this.history.slice(6);
    }
    this.phase = 'result';
    this.startedAt = now;
    this.endsAt = now + this.times.result;
    this.onChange('result');
  }

  /** Everything everyone may see. The seed stays out of it until the hand is over. */
  view() {
    const over = this.phase === 'result', all = this.list();
    const counts = { player: 0, banker: 0 };
    for (const b of all) counts[b.side]++;
    return {
      now: this.now(), no: this.no, phase: this.phase, target: this.target, startedAt: this.startedAt, endsAt: this.endsAt,
      seedHash: this.seedHash, betsHash: this.betsHash, source: this.draw?.label ?? this.target,
      pools: poolsOf(all), counts, bets: all.sort((a, b) => b.amount - a.amount).slice(0, 60), pot: this.pot, hand: this.phase === 'deal' || over ? this.hand : null,
      outcome: over ? { kind: this.outcome.kind, winner: this.outcome.winner, potPaid: this.outcome.potPaid } : null, history: this.history,
    };
  }
}

/**
 * Works a finished round out again from its public record. `seen` is what a player's own page
 * noted while the hand was being played: { seedHash, betsHash, bet, pot, target, source, hand },
 * where anything it missed is null, and betOpen means that the bet could still have grown. Without it nobody can tell whether the record was changed
 * afterwards, so seenOk is then null.
 */
export function checkRound(r, seen = null) {
  const sorted = (list, f) => list.map(f).sort().join();
  const pay = (p) => `${p.id}:${p.amount}`;
  const pools = poolsOf(r.bets);
  const seedOk = seedHashOf(r.seed) === r.seedHash;
  const betsOk = betsHashOf(r.bets) === r.betsHash && pools.player === r.pools.player && pools.banker === r.pools.banker;
  const seenOk = seen && seen.seedHash === r.seedHash && (!seen.betsHash || seen.betsHash === r.betsHash)
    && (!seen.bet || r.bets.some((b) => b.id === seen.bet.id && b.side === seen.bet.side && (b.amount === seen.bet.amount || (seen.betOpen && b.amount > seen.bet.amount))))
    && ((seen.pot ?? null) === null || seen.pot === r.potBefore)
    && (!seen.target || seen.target === r.target) && (!seen.source || seen.source === r.source)
    && (!seen.hand || JSON.stringify(seen.hand) === JSON.stringify(r.hand));
  if (!r.hand) {
    const back = r.kind === 'cancelled' && r.winner === null && r.pot === r.potBefore && sorted(r.bets, pay) === sorted(r.payouts, pay);
    return { seedOk, betsOk, seenOk, handOk: null, payOk: back, ok: seedOk && betsOk && back && seenOk !== false };
  }
  const hand = drawHand({ round: r.no, seed: r.seed, entropy: r.entropy, betsHash: r.betsHash });
  // A Solana draw must name the block it says it used, and not one before the announced slot.
  const slot = /^solana:(\d+):/.exec(r.entropy)?.[1];
  const drawOk = !slot || (r.source === `Solana block ${slot}` && Number(slot) >= Number(/^Solana slot (\d+)$/.exec(r.target)?.[1] ?? Infinity));
  const handOk = drawOk && JSON.stringify(hand) === JSON.stringify(r.hand) && r.winner === hand.winner;
  const due = settle(r.bets, hand.winner, r.potBefore);
  const payOk = due.kind === r.kind && due.potAfter === r.pot && sorted(due.payouts, pay) === sorted(r.payouts, pay);
  return { seedOk, betsOk, seenOk, handOk, payOk, ok: seedOk && betsOk && handOk && payOk && seenOk !== false };
}
