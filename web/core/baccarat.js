// The cards, the third-card rules and the draw. Pure functions: same input, same hand.
import { sha256 } from './sha256.js';

export const DECKS = 8;
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];

/** Ace is 1, tens and pictures are 0. */
export const cardValue = (card) => (card.rank < 9 ? card.rank + 1 : 0);
export const handTotal = (cards) => cards.reduce((sum, c) => sum + cardValue(c), 0) % 10;

/** What the banker does after the player took a third card worth `third`. */
export function bankerDraws(bankerTotal, third) {
  if (bankerTotal <= 2) return true;
  if (bankerTotal === 3) return third !== 8;
  if (bankerTotal === 4) return third >= 2 && third <= 7;
  if (bankerTotal === 5) return third >= 4 && third <= 7;
  if (bankerTotal === 6) return third === 6 || third === 7;
  return false;
}

/** Plays one hand by the standard rules. `next` gives the next card. */
export function playHand(next) {
  const player = [], banker = [];
  player.push(next()); banker.push(next()); player.push(next()); banker.push(next());
  const natural = handTotal(player) >= 8 || handTotal(banker) >= 8;
  if (!natural) {
    if (handTotal(player) <= 5) {
      const third = next();
      const draws = bankerDraws(handTotal(banker), cardValue(third));
      player.push(third);
      if (draws) banker.push(next());
    } else if (handTotal(banker) <= 5) banker.push(next());
  }
  const p = handTotal(player), b = handTotal(banker);
  return { player, banker, playerTotal: p, bankerTotal: b, natural, winner: p === b ? 'tie' : p > b ? 'player' : 'banker' };
}

/** Whose first two cards have the same rank: 0 nobody, 1 Ram, 2 Bull, 3 both. */
export const pairOf = ({ player, banker }) => (player[0].rank === player[1].rank ? 1 : 0) + (banker[0].rank === banker[1].rank ? 2 : 0);

/** One hand on the scoreboard. */
export const scoreOf = (no, hand) => ({ no, winner: hand.winner, p: hand.playerTotal, b: hand.bankerTotal, pair: pairOf(hand) });

export const seedHashOf = (seed) => sha256(`clash-seed:${seed}`);

/** One line per bet, in plain character order, so the list always hashes the same way. */
export const betsHashOf = (bets) => sha256(bets.map((b) => `${b.id}:${b.side}:${b.amount}`).sort().join('\n'));

/**
 * The hand of a round. The seed was fixed before betting opened (its hash is shown), and
 * `entropy` did not exist until betting had closed. Six cards are drawn from a full eight-deck
 * shoe, without putting any back; the rules decide how many are used.
 */
export function drawHand({ round, seed, entropy, betsHash }) {
  const base = sha256(`clash:v1|${round}|${seed}|${entropy}|${betsHash}`);
  const shoe = Array.from({ length: DECKS * 52 }, (_, i) => i);
  let j = 0;
  return playHand(() => {
    const at = Number(BigInt('0x' + sha256(`${base}:card:${j++}`)) % BigInt(shoe.length));
    const [card] = shoe.splice(at, 1);
    return { rank: card % 13, suit: Math.floor(card / 13) % 4 };
  });
}
