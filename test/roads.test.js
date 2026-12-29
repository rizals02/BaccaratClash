import test from 'node:test';
import assert from 'node:assert/strict';
import { bigRoad, derived, skip } from '../web/roads.js';
import { callFor, dealCalls, resultText } from '../web/calls.js';
import { drawHand, handTotal, playHand } from '../web/core/baccarat.js';
import { settle } from '../web/core/money.js';
import { TIMES, dealTimes } from '../web/core/table.js';

/* --- roads --------------------------------------------------------------------------- */
const WHO = { R: 'player', B: 'banker', T: 'tie' };
const shoe = (s) => [...s].map((c, i) => ({ no: i + 1, winner: WHO[c], p: 7, b: c === 'T' ? 7 : 2, pair: 0 }));
/** Six lines of text, the way the grid looks. */
const print = (marks, letter) => {
  const rows = Array.from({ length: 6 }, () => []);
  for (const m of marks) { assert.equal(rows[m.y][m.x], undefined, `two marks at ${m.x},${m.y}`); rows[m.y][m.x] = letter(m); }
  return rows.map((r) => Array.from(r, (c) => c ?? '.').join(''));
};
const big = (s) => print(bigRoad(shoe(s)), (m) => ({ player: 'R', banker: 'B', tie: 'T' })[m.winner]);
const small = (marks) => print(marks, (m) => (m.red ? 'r' : 'b'));
const colours = (marks) => marks.map((m) => (m.red ? 'r' : 'b')).join('');

test('big road: the same winner goes down, a new one starts a column', () => {
  assert.deepEqual(big(''), ['', '', '', '', '', '']);
  assert.deepEqual(big('RRBRBBB'), ['RBRB', 'R..B', '...B', '', '', '']);
});

test('big road: a long run turns right at the bottom', () => {
  assert.deepEqual(big('RRRRRRRRR'), ['R', 'R', 'R', 'R', 'R', 'RRRR']);
  // The next column starts beside the start of the run, not after its tail.
  assert.deepEqual(big('RRRRRRRRRBB'), ['RB', 'RB', 'R', 'R', 'R', 'RRRR']);
});

test('big road: a run that meets an older tail turns above it, and stays in that row', () => {
  assert.deepEqual(big('RRRRRRRR' + 'BBBBBBB'), ['RB', 'RB', 'RB', 'RB', 'RBBB', 'RRR']);
  // The third run could go down again after its turn, past the end of the tails. It must not.
  assert.deepEqual(big('RRRRRRRR' + 'BBBBBBB' + 'RRRRRRRR'), ['RBR', 'RBR', 'RBR', 'RBRRRRR', 'RBBB', 'RRR']);
});

test('big road: tails that climb to the top row push the next column to the right', () => {
  const s = ['R', 'B', 'R', 'B', 'R', 'B'].map((c) => c.repeat(9)).join('');
  const cells = bigRoad(shoe(s + 'R'));
  assert.equal(cells.length, 55);
  print(cells, () => 'x'); // no two marks in one place
  // Column 6 is run six: its second row is taken, so it runs along the top from 5 to 13.
  assert.deepEqual(cells.slice(45, 54).map((c) => [c.x, c.y]), Array.from({ length: 9 }, (_, i) => [5 + i, 0]));
  assert.deepEqual([cells.at(-1).x, cells.at(-1).y], [14, 0]);
});

test('big road: ties sit on the hand before them, and early ones wait for the first win', () => {
  const ties = (s) => bigRoad(shoe(s)).map((c) => `${c.winner[0]}${c.x}${c.y}:${c.ties}`);
  assert.deepEqual(ties('RTTRTB'), ['p00:2', 'p01:1', 'b10:0']);
  assert.deepEqual(ties('TTBB'), ['b00:2', 'b01:0']);
  assert.deepEqual(ties('TT'), ['t00:2']);
  // A tie does not break a run.
  assert.deepEqual(big('RTR'), ['R', 'R', '', '', '', '']);
});

test('big road: pairs and naturals stay with their hand, and old records without them work', () => {
  const [a, b] = bigRoad([{ no: 1, winner: 'player', p: 9, b: 1, pair: 3, natural: true }, { no: 2, winner: 'banker', p: 1, b: 4 }]);
  assert.deepEqual(a, { x: 0, y: 0, winner: 'player', ties: 0, pair: 3, natural: true });
  assert.deepEqual(b, { x: 1, y: 0, winner: 'banker', ties: 0, pair: 0, natural: false });
});

test('derived roads: where each one starts', () => {
  const count = (s) => Object.values(derived(shoe(s))).map((r) => r.length);
  assert.deepEqual(count(''), [0, 0, 0]);
  assert.deepEqual(count('RRRRRRRR'), [0, 0, 0]);
  // Second mark of columns 2, 3 and 4, or else the first mark of columns 3, 4 and 5.
  assert.deepEqual(count('RB'), [0, 0, 0]); assert.deepEqual(count('RBB'), [1, 0, 0]); assert.deepEqual(count('RBR'), [1, 0, 0]);
  assert.deepEqual(count('RBRR'), [2, 1, 0]); assert.deepEqual(count('RBRB'), [2, 1, 0]);
  assert.deepEqual(count('RBRBB'), [3, 2, 1]); assert.deepEqual(count('RBRBR'), [3, 2, 1]);
});

test('derived roads: an example worked out by hand', () => {
  // Columns: 2, 3, 1, 4, 2.  R R | B B B | R | B B B B | R R
  const d = derived(shoe('RRBBBRBBBBRR'));
  // Big eye boy, one column back. (2,2): 2 long, has a row 2: red. (2,3): row 3 is the first gap: blue.
  // (3,1): columns 2 and 1 are 3 and 2: blue. (4,1): 1 and 3: blue. (4,2): column 3 is 1 long: blue.
  // (4,3) and (4,4): well below its end: red, red. (5,1): 4 and 1: blue. (5,2): column 4 has a row 2: red.
  assert.equal(colours(d.eye), 'rbbbbrrbr');
  assert.deepEqual(small(d.eye), ['rbrbr', '.br', '.b', '.b', '', '']);
  // Small road, two back. (4,1): columns 3 and 1 are 1 and 2: blue. (4,2) and (4,3): column 2 is 3 long: red, red.
  // (4,4): the first gap: blue. (5,1): 4 and 3: blue. (5,2): column 3 is 1 long: blue.
  assert.equal(colours(d.small), 'brrbbb');
  assert.deepEqual(small(d.small), ['brb', '.rb', '..b', '', '', '']);
  // Cockroach pig, three back. (4,2): column 1 is 2 long: red. (4,3): blue. (4,4): red. (5,1): columns 4 and 1 are 4 and 2: blue. (5,2): column 2: red.
  assert.equal(colours(d.pig), 'rbrbr');
  assert.deepEqual(small(d.pig), ['rbrbr', '', '', '', '', '']);
});

test('derived roads: a regular shoe is all red, ties change nothing, and right turns don’t count', () => {
  for (const s of ['RB'.repeat(12), 'RRBB'.repeat(6)]) for (const road of Object.values(derived(shoe(s)))) { assert.ok(road.length > 5); assert.ok(road.every((m) => m.red)); }
  assert.deepEqual(derived(shoe('TRTTRBTBBRTBBBTBRR')), derived(shoe('RRBBBRBBBBRR')));
  // Runs of 8 and 8: the second one is drawn with a turn at another row, but both are 8 long.
  assert.equal(colours(derived(shoe('RRRRRRRR' + 'BBBBBBBB' + 'R')).eye), 'rrrrrrrr');
  assert.equal(colours(derived(shoe('RRRRRRRR' + 'BBBBBBBBB' + 'R')).eye), 'rrrrrrrbb');
});

/** The rules again in the words of the casinos, straight from the columns, to hold against the code. */
function byTheBook(history, k) {
  const cols = [], out = [];
  for (const { winner } of history) {
    if (winner === 'tie') continue;
    if (cols.at(-1)?.[0] === winner) cols.at(-1).push(winner); else cols.push([winner]);
    const c = cols.length - 1, r = cols[c].length - 1;
    if (r === 0) { if (cols[c - 1 - k]) out.push(cols[c - 1].length === cols[c - 1 - k].length); }
    else if (cols[c - k]) out.push(Boolean(cols[c - k][r]) === Boolean(cols[c - k][r - 1])); // both filled or both empty
  }
  return out;
}
test('derived roads and grids hold for many random shoes', () => {
  let x = 1;
  const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) {
    const stay = next();
    let s = 'R';
    while (s.length < 126) s += next() < 0.095 ? 'T' : next() < stay ? s.replaceAll('T', '').at(-1) : 'RB'[Number(next() < 0.5)];
    const history = shoe(s), d = derived(history);
    Object.values(d).forEach((road, j) => assert.deepEqual(road.map((m) => m.red), byTheBook(history, j + 1)));
    for (const road of [bigRoad(history), ...Object.values(d)]) {
      print(road, () => 'x');
      assert.ok(road.every((m) => m.y >= 0 && m.y < 6));
      if (road.length) for (const cols of [8, 19, 26]) { const at = road.at(-1).x - skip(road, cols); assert.ok(at >= 0 && at < cols, 'the newest mark shows'); }
    }
  }
});

/* --- calls --------------------------------------------------------------------------- */
const NAMES = { player: 'Ram', banker: 'Bull' }, WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** Cards by value, in the order they leave the shoe. 'K' and the like are the pictures. */
const deal = (...list) => { const l = list.map((v) => ({ rank: { A: 0, 10: 9, J: 10, Q: 11, K: 12 }[v] ?? v - 1, suit: 0 })); return playHand(() => l.shift()); };
const at = (phase, more = {}) => ({ phase, startedAt: 0, endsAt: TIMES[phase] ?? 0, hand: null, outcome: null, pools: { player: 10, banker: 10 }, ...more });
const done = (hand, bets = [{ id: 'a', side: 'player', amount: 100 }, { id: 'b', side: 'banker', amount: 100 }]) =>
  at('result', { hand, outcome: { ...settle(bets, hand.winner, 0), winner: hand.winner }, pools: { player: bets.some((b) => b.side === 'player') ? 100 : 0, banker: bets.some((b) => b.side === 'banker') ? 100 : 0 } });
const texts = (hand) => dealCalls(hand, NAMES).map((c) => c.text);

test('calls: betting and the lock', () => {
  const say = (t, ms) => callFor(t, ms, NAMES);
  assert.deepEqual(say(at('bet'), 0), { text: 'Place your bets', who: null });
  assert.equal(say(at('bet'), 9_999).text, 'Place your bets');
  assert.equal(say(at('bet'), 10_000).text, 'Last bets');
  assert.equal(say(at('bet'), 14_999).text, 'Last bets');
  assert.equal(say(at('bet'), 15_000).text, 'No more bets');
  assert.deepEqual(say(at('lock'), 100), { text: 'No more bets', who: null });
  assert.deepEqual(say(at('deal', { hand: deal(5, 'K', 2, 7) }), 0), { text: 'No more bets', who: null });
  assert.equal(say(at('deal', { hand: deal(5, 'K', 2, 7) }), -300).text, 'No more bets');
});

test('calls: every kind of hand', () => {
  assert.deepEqual(texts(deal(5, 'K', 2, 7)), ['Ram shows five', 'Ram has seven', 'Bull shows a king', 'Bull has seven, both stand']);
  assert.deepEqual(texts(deal('A', 'Q', 5, 5, 3)), ['Ram shows an ace', 'Ram has six', 'Bull shows a queen', 'Bull has five', 'Ram stands, card for Bull', 'Bull has eight']);
  assert.deepEqual(texts(deal('J', 3, 2, 4, 4)), ['Ram shows a jack', 'Ram has two', 'Bull shows three', 'Bull has seven', 'Card for Ram', 'Ram has six, Bull stands']);
  assert.deepEqual(texts(deal(2, 10, 3, 4, 5, 9)), ['Ram shows two', 'Ram has five', 'Bull shows a ten', 'Bull has four', 'Card for Ram', 'Ram has zero', 'Card for Bull', 'Bull has three']);
  assert.deepEqual(texts(deal(4, 3, 5, 'K')), ['Ram shows four', 'Natural nine', 'Bull shows three', 'Bull has three']);
  assert.deepEqual(texts(deal(4, 3, 4, 6)), ['Ram shows four', 'Natural eight', 'Bull shows three', 'Natural nine']);
});

test('calls: nothing is said before its card is open, and all of it can be read', () => {
  for (let i = 0; i < 1500; i++) {
    const hand = drawHand({ round: i, seed: 'calls', entropy: 'e', betsHash: 'b' }), { cards, end } = dealTimes(hand), calls = dealCalls(hand, NAMES);
    calls.forEach((c, j) => assert.ok((calls[j + 1]?.at ?? end) - c.at >= 650, `${c.text} shows for ${(calls[j + 1]?.at ?? end) - c.at} ms`));
    // Another third card in its place makes no difference until it is open.
    for (const c of cards.filter((c) => c.i === 2)) {
      const other = { ...hand, [c.side]: hand[c.side].with(2, { rank: (hand[c.side][2].rank + 1) % 13, suit: 1 }) };
      assert.deepEqual(callFor(at('deal', { hand }), c.open - 1, NAMES), callFor(at('deal', { hand: other }), c.open - 1, NAMES));
    }
    for (let ms = 0; ms < end; ms += 97) {
      const { text, who } = callFor(at('deal', { hand }), ms, NAMES), open = (side) => cards.filter((c) => c.side === side && c.open <= ms).map((c) => hand[side][c.i]);
      const total = /has (\w+)|^Natural (\w+)/.exec(text);
      if (total) { assert.ok(open(who).length >= 2); assert.equal(WORDS[handTotal(open(who))], total[1] ?? total[2]); }
      if (/shows/.test(text)) assert.ok(open(who).length >= 1);
      // Who draws and who stands follows from the first four cards, and for Bull from Ram's third as well.
      if (/Card for Ram|stands,|both stand/.test(text)) assert.ok(open('player').length >= 2 && open('banker').length >= 2);
      if (/, Bull stands|Card for Bull/.test(text)) assert.equal(open('player').length, 3);
      assert.doesNotMatch(text, /wins|Tie/);
    }
  }
});

test('calls: a table with its own clock is followed', () => {
  const hand = deal(5, 'K', 2, 7), times = { ...TIMES, squeeze: 4_000 }, first = dealTimes(hand, times).cards.find((c) => c.side === 'player' && c.i === 1);
  assert.equal(callFor(at('deal', { hand, times }), first.open - 1, NAMES).text, 'Ram shows five');
  assert.equal(callFor(at('deal', { hand, times }), first.open, NAMES).text, 'Ram has seven');
});

test('calls: every result', () => {
  const say = (t) => callFor(t, 0, NAMES);
  assert.deepEqual(say(done(deal(5, 'K', 2, 4, 10))), { text: 'Ram wins, seven over four', who: 'player' });
  assert.deepEqual(say(done(deal(4, 'A', 4, 'K'))), { text: 'Ram wins, natural eight over one', who: 'player' });
  assert.deepEqual(say(done(deal(4, 4, 4, 5))), { text: 'Bull wins, natural nine over eight', who: 'banker' });
  assert.deepEqual(say(done(deal(3, 3, 3, 3))), { text: 'Tie at six', who: null });
  const alone = [{ id: 'a', side: 'player', amount: 100 }];
  assert.deepEqual(say(done(deal(4, 'A', 4, 'K'), alone)), { text: 'Nobody on the other side, bets go back', who: null });
  assert.deepEqual(say(done(deal(4, 'A', 4, 'K'), [])), { text: 'Ram wins, natural eight over one', who: 'player' });
  assert.deepEqual(say(at('result', { outcome: { kind: 'cancelled', winner: null } })), { text: 'Hand cancelled, bets go back', who: null });
  // A three card eight or nine is not a natural.
  assert.equal(resultText(done(deal('K', 'K', 5, 7, 4))), 'Ram wins, nine over seven');
  // Nothing before it is over.
  for (const phase of ['bet', 'lock', 'deal']) assert.equal(resultText(at(phase, { hand: deal(4, 'A', 4, 'K') })), '');
});
