import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { sha256 } from '../web/core/sha256.js';
import { bankerDraws, drawHand, pairOf, playHand, handTotal, seedHashOf } from '../web/core/baccarat.js';
import { multiplier, poolsOf, settle } from '../web/core/money.js';
import { checkRound, dealTimes, SOL, RuleError, Table, TIMES } from '../web/core/table.js';
import { Bots } from '../web/core/bots.js';

test('sha256 matches node for every padding length', () => {
  for (let n = 0; n < 200; n++) {
    const s = 'é'.repeat(n % 7) + 'x'.repeat(n);
    assert.equal(sha256(s), createHash('sha256').update(s).digest('hex'));
  }
});

const cards = (...values) => { const l = values.map((v) => ({ rank: v === 0 ? 12 : v - 1, suit: 0 })); return () => l.shift(); };

test('third-card rules', () => {
  // The whole banker table, written out by hand: which player third cards make the banker draw.
  const table = { 0: '0123456789', 1: '0123456789', 2: '0123456789', 3: '012345679', 4: '234567', 5: '4567', 6: '67', 7: '' };
  for (const [total, list] of Object.entries(table)) for (let c = 0; c < 10; c++) assert.equal(bankerDraws(+total, c), list.includes(c), `${total} against ${c}`);
  let h = playHand(cards(4, 3, 4, 2)); // natural 8 stops everything
  assert.deepEqual([h.player.length, h.banker.length, h.natural, h.winner], [2, 2, true, 'player']);
  h = playHand(cards(3, 2, 3, 3, 4)); // player stands on 6, banker has 5 and draws
  assert.deepEqual([h.player.length, h.banker.length, h.winner], [2, 3, 'banker']);
  h = playHand(cards(2, 3, 3, 4, 1)); // player 5 draws an ace, banker 7 stands
  assert.deepEqual([h.playerTotal, h.bankerTotal, h.winner], [6, 7, 'banker']);
  h = playHand(cards(3, 3, 4, 4)); assert.equal(h.winner, 'tie');
});

test('the deal follows a real table', () => {
  const shapes = new Set();
  for (let i = 0; i < 400; i++) {
    const h = drawHand({ round: i, seed: 'deal', entropy: 'e', betsHash: 'b' }), { cards: list, end } = dealTimes(h);
    shapes.add(`${h.player.length}${h.banker.length}`);
    assert.deepEqual(list.map((c) => c.side[0] + c.i), ['p0', 'b0', 'p1', 'b1', ...(h.player[2] ? ['p2'] : []), ...(h.banker[2] ? ['b2'] : [])], 'they leave the shoe in turn');
    const at = (side, n) => list.find((c) => c.side === side && c.i === n);
    for (const [n, c] of list.entries()) {
      assert.ok(n === 0 || c.in > list[n - 1].in);
      assert.ok(c.open >= c.in + TIMES.slide, 'no card opens before it lies on the table');
      if (c.i === 0) assert.equal(c.peel, null); else assert.ok(c.peel >= c.in + TIMES.slide && c.open - c.peel === TIMES.squeeze, 'the second and third card are squeezed');
    }
    assert.ok(at('player', 0).open < at('player', 1).peel && at('player', 1).open < at('banker', 0).open && at('banker', 0).open < at('banker', 1).peel, 'Ram first, then Bull');
    const pairsDone = at('banker', 1).open, third = [at('player', 2), at('banker', 2)].filter(Boolean);
    for (const c of third) assert.ok(c.in > pairsDone, 'a third card comes only when both pairs are open');
    if (third.length === 2) assert.ok(third[1].in > third[0].open, 'Bull waits for Ram’s third card');
    assert.equal(end, Math.max(...list.map((c) => c.open)) + TIMES.settleGap);
    assert.ok(end >= 6000 && end <= 11_500, `${end} ms`);
  }
  assert.deepEqual([...shapes].sort(), ['22', '23', '32', '33']);
});

test('pairs on the scoreboard', () => {
  const hand = (p, b) => ({ player: p.map((rank) => ({ rank, suit: 0 })), banker: b.map((rank) => ({ rank, suit: 1 })) });
  assert.equal(pairOf(hand([4, 4], [1, 2])), 1);
  assert.equal(pairOf(hand([4, 5], [12, 12, 3])), 2);
  assert.equal(pairOf(hand([0, 0], [9, 9])), 3);
  assert.equal(pairOf(hand([10, 11], [3, 7, 7])), 0, 'two pictures are no pair, and a third card does not count');
});

test('every real person who plays sends one bot home', () => {
  const ids = Array.from({ length: 10 }, (_, i) => `bot${i}`), bets = (...who) => who.map((id) => ({ id })), placed = [];
  const table = { phase: 'bet', no: 0, startedAt: 0, times: TIMES, now: () => 15_000, bet: (id) => placed.push(id) };
  const bots = new Bots(table, ids, () => 0.1), hand = () => { placed.length = 0; table.no++; bots.tick(); return placed.length; };
  assert.equal(hand(), 10);
  bots.saw(bets('bot1', 'a', 'b', 'c')); assert.equal(hand(), 7);
  bots.saw(bets('bot1', 'a', 'd')); assert.equal(hand(), 6, 'someone who sits one hand out still counts');
  bots.saw(bets()); bots.saw(bets()); assert.equal(hand(), 8);
  bots.saw(bets()); assert.equal(hand(), 10, 'they come back when people leave');
  bots.saw(bets(...Array.from({ length: 30 }, (_, i) => `p${i}`))); assert.equal(hand(), 0);
});

test('win rates match the known baccarat odds', () => {
  const n = 60_000, count = { player: 0, banker: 0, tie: 0 };
  for (let i = 0; i < n; i++) {
    const h = drawHand({ round: i, seed: 'odds', entropy: 'e', betsHash: 'b' });
    assert.equal(h.playerTotal, handTotal(h.player));
    count[h.winner]++;
  }
  // Known values for eight decks: 45.86% banker, 44.62% player, 9.52% tie. 0.8 points is about 4 sigma.
  assert.ok(Math.abs(count.banker / n - 0.4586) < 0.008, `banker ${count.banker / n}`);
  assert.ok(Math.abs(count.player / n - 0.4462) < 0.008, `player ${count.player / n}`);
  assert.ok(Math.abs(count.tie / n - 0.0952) < 0.005, `tie ${count.tie / n}`);
});

test('no chip appears or disappears', () => {
  for (let i = 0; i < 5000; i++) {
    const bets = Array.from({ length: 1 + Math.floor(Math.random() * 12) }, (_, id) => ({ id: `p${id}`, side: Math.random() < 0.5 ? 'player' : 'banker', amount: 1e8 + Math.floor(Math.random() * 9.9e9) }));
    const pot = Math.floor(Math.random() * 1e12), pools = poolsOf(bets);
    for (const w of ['player', 'banker', 'tie']) {
      const r = settle(bets, w, pot);
      const out = r.payouts.reduce((s, p) => s + p.amount, 0);
      assert.equal(out + r.potAfter + r.table, pools.player + pools.banker + pot);
      assert.ok(r.potAfter >= 0 && r.table >= 0);
      for (const p of r.payouts) assert.ok(p.amount >= bets.find((b) => b.id === p.id).amount, 'a paid player never gets less than the stake');
    }
  }
});

test('payouts for a simple hand', () => {
  const bets = [{ id: 'a', side: 'player', amount: 10_000 }, { id: 'b', side: 'banker', amount: 20_000 }];
  const r = settle(bets, 'player', 0);
  assert.deepEqual(r.payouts, [{ id: 'a', amount: 29_000 }]);
  assert.deepEqual([r.potAfter, r.table], [600, 400]);
  assert.equal(multiplier({ player: 10_000, banker: 20_000 }, 'player'), 2.9);
  assert.equal(settle([bets[0]], 'banker', 500).kind, 'noclash');
  const tie = settle(bets, 'tie', 3000);
  assert.deepEqual([tie.payouts, tie.potAfter], [[{ id: 'a', amount: 10_500 }, { id: 'b', amount: 21_000 }], 1500]);
});

export function rig({ entropy = async () => ({ text: randomBytes(8).toString('hex'), label: 'test' }) } = {}) {
  const clock = { t: 1000 }, book = new Map(['a', 'b', 'c'].map((id) => [id, { id, name: id, balance: 20 * SOL }])), rounds = [];
  const accounts = { get: (id) => book.get(id) ?? null, move: (id, c) => { book.get(id).balance += c; } };
  const table = new Table({ accounts, entropy, newSeed: () => randomBytes(32).toString('hex'), now: () => clock.t, onRound: (r) => { rounds.push(r); for (const p of r.payouts) accounts.move(p.id, p.amount); } });
  const step = async (ms) => { clock.t += ms; table.tick(); await new Promise((r) => setImmediate(r)); };
  return { clock, book, table, rounds, step };
}

test('a full round, start to finish', async () => {
  const { book, table, rounds, step } = rig();
  table.bet('a', 'player', 1 * SOL); table.bet('a', 'player', 0.5 * SOL); table.bet('b', 'banker', 2 * SOL);
  assert.throws(() => table.bet('a', 'banker', SOL), RuleError);
  assert.throws(() => table.bet('c', 'banker', 10.02 * SOL), RuleError);
  assert.throws(() => table.bet('c', 'banker', SOL + 0.5), RuleError);
  assert.throws(() => table.bet('nobody', 'banker', SOL), RuleError);
  assert.throws(() => table.bet('c', '__proto__', SOL), RuleError);
  assert.equal(book.get('a').balance, 18.5 * SOL);
  await step(15_000); assert.equal(table.phase, 'lock');
  assert.throws(() => table.bet('c', 'player', SOL), /closed/);
  assert.equal(table.view().hand, null);
  await step(2_500); assert.equal(table.phase, 'deal');
  assert.ok(!JSON.stringify(table.view()).includes(table.seed), 'the seed stays secret until the end');
  await step(12_000); assert.equal(table.phase, 'result');
  assert.deepEqual(table.history, [{ no: 1, winner: table.hand.winner, p: table.hand.playerTotal, b: table.hand.bankerTotal, pair: pairOf(table.hand) }]);
  const total = [...book.values()].reduce((s, p) => s + p.balance, 0) + table.pot + table.outcome.table;
  assert.equal(total, 60 * SOL);
  const r = rounds[0], seen = { seedHash: r.seedHash, betsHash: r.betsHash, bet: r.bets[0], pot: r.potBefore, target: r.target, source: r.source, hand: r.hand };
  assert.ok(checkRound(r).ok && checkRound(r, seen).ok);
  const other = r.winner === 'player' ? 'banker' : 'player';
  const swapped = { ...r, seed: 'x', seedHash: seedHashOf('x') };
  for (const change of [{ seed: 'x' }, { entropy: 'x' }, { bets: [] }, { winner: other }, { kind: 'tie', payouts: [] }, { kind: 'cancelled', hand: null, payouts: [], winner: null }, { pot: r.pot + 1 }, { pools: { player: 1, banker: 1 } },
    { payouts: r.payouts.map((p) => ({ ...p, amount: p.amount + 1 })) }]) assert.equal(checkRound({ ...r, ...change }).ok, false, JSON.stringify(change).slice(0, 60));
  const h2 = drawHand({ round: r.no, seed: r.seed, entropy: 'other', betsHash: r.betsHash }), s2 = settle(r.bets, h2.winner, r.potBefore);
  const redrawn = { ...r, entropy: 'other', hand: h2, winner: h2.winner, kind: s2.kind, payouts: s2.payouts, pot: s2.potAfter };
  const less = { ...seen, bet: { ...seen.bet, amount: seen.bet.amount - 1 } };
  assert.ok(checkRound(r, { ...less, betOpen: true }).ok && !checkRound(r, less).ok);
  assert.ok(checkRound(redrawn).ok && !checkRound(redrawn, seen).ok, 'another second number is caught by a page that watched');
  assert.equal(checkRound({ ...r, hand: null, winner: null, kind: 'cancelled', payouts: r.bets, pot: r.potBefore }, seen).ok, false, 'a dealt hand cannot be cancelled later');
  assert.equal(checkRound(swapped, seen).seenOk, false, 'a secret swapped later is caught by a page that watched');
  await step(6_500); assert.deepEqual([table.phase, table.no], ['bet', 2]);
});

test('the scoreboard starts again every 78 hands', async () => {
  const { table, step } = rig(), hand = async () => { for (const ms of [15_000, 2_500, 12_000, 5_200]) await step(ms); };
  for (let no = 1; no <= 80; no++) {
    assert.deepEqual([table.no, table.history.length, table.history[0]?.no], [no, (no - 1) % 78, no === 1 || no === 79 ? undefined : no < 79 ? 1 : 79]);
    await hand();
  }
  const again = (round) => new Table({ accounts: {}, newSeed: () => 'x', round, history: table.history.concat({ no: 78 }, { no: 156 }) }).history.map((h) => h.no);
  assert.deepEqual([again(81), again(157)], [[79, 80, 156], []], 'also with the hands a restart brings back');
});

test('if no random number comes, everyone gets their bet back', async () => {
  const { book, table, rounds, step } = rig({ entropy: async () => { throw new Error('down'); } });
  table.bet('a', 'player', 1 * SOL); table.bet('b', 'banker', 1 * SOL);
  await step(15_000); await step(2_500);
  assert.equal(table.outcome.kind, 'cancelled');
  assert.equal(book.get('a').balance + book.get('b').balance, 40 * SOL);
  assert.equal(table.history.length, 0);
  assert.ok(checkRound(rounds[0]).ok && !checkRound({ ...rounds[0], payouts: [] }).ok);
});
