// What the dealers say, worked out from the clock alone, so that a page that was hidden says the right thing at once.
import { RANKS, cardValue, handTotal } from './core/baccarat.js';
import { TIMES, dealTimes } from './core/table.js';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const FACES = { A: 'an ace', 10: 'a ten', J: 'a jack', Q: 'a queen', K: 'a king' };
const SIDES = { player: 'Ram', banker: 'Bull' };
const LAST_BETS = 5_000;
/** The shortest time a call stays. A later one waits for it, which can make a call late but never early. */
const HOLD = 700;

const shown = (card) => FACES[RANKS[card.rank]] ?? WORDS[cardValue(card)];

/** Every call of a deal: [{ at, text, who }], in the order they are made. */
export function dealCalls(hand, NAMES = SIDES, times = TIMES) {
  const { cards } = dealTimes(hand, times), calls = [], open = { player: [], banker: [] };
  const say = (at, who, text) => calls.push({ at: Math.max(at, calls.length ? calls.at(-1).at + HOLD : 0), text, who });
  const draws = (side) => hand[side].length > 2;
  for (const c of [...cards].sort((a, b) => a.open - b.open)) {
    const name = NAMES[c.side], seen = open[c.side];
    // Bull's third card can only be spoken of once Ram's is open: it depends on it.
    if (c.i === 2) say(c.in, c.side, c.side === 'banker' && !draws('player') ? `${NAMES.player} stands, card for ${name}` : `Card for ${name}`);
    seen.push(hand[c.side][c.i]);
    const total = handTotal(seen);
    if (c.i === 0) { say(c.open, c.side, `${name} shows ${shown(seen[0])}`); continue; }
    if (c.i === 1 && total >= 8) { say(c.open, c.side, `Natural ${WORDS[total]}`); continue; }
    let text = `${name} has ${WORDS[total]}`;
    // There is no time for a call of its own before the result, so standing is said in the same breath.
    if (c.side === 'player' && c.i === 2 && !draws('banker')) text += `, ${NAMES.banker} stands`;
    if (c.side === 'banker' && c.i === 1 && !hand.natural && !draws('player') && !draws('banker')) text += ', both stand';
    say(c.open, c.side, text);
  }
  return calls;
}

/** The result in a few words, or '' while the hand is not over. */
export function resultText(t, NAMES = SIDES) {
  if (t.phase !== 'result' || !t.outcome) return '';
  if (t.outcome.kind === 'cancelled' || !t.hand) return 'Hand cancelled, bets go back';
  // Without a single bet there is nothing to give back, so the cards are the news.
  if (t.outcome.kind === 'noclash' && (!t.pools || t.pools.player + t.pools.banker > 0)) return 'Nobody on the other side, bets go back';
  const { winner, natural, playerTotal: p, bankerTotal: b } = t.hand;
  if (winner === 'tie') return `Tie at ${WORDS[p]}`;
  return `${NAMES[winner]} wins, ${natural ? 'natural ' : ''}${WORDS[Math.max(p, b)]} over ${WORDS[Math.min(p, b)]}`;
}

/** t: the table view. ms: the clock minus t.startedAt. { text, who }, where who is the dealer who speaks: 'player', 'banker' or null for the house. */
export function callFor(t, ms, NAMES = SIDES) {
  const house = (text) => ({ text, who: null });
  if (t.phase === 'bet') {
    const left = t.endsAt - t.startedAt - ms;
    return house(left > LAST_BETS ? 'Place your bets' : left > 0 ? 'Last bets' : 'No more bets');
  }
  if (t.phase === 'deal' && t.hand) {
    const call = dealCalls(t.hand, NAMES, t.times).findLast((c) => c.at <= ms);
    if (call) return { text: call.text, who: call.who };
  }
  if (t.phase === 'result') {
    const text = resultText(t, NAMES);
    return { text, who: text.includes(' wins, ') ? t.hand.winner : null };
  }
  return house('No more bets');
}
