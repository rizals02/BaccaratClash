import { RANKS, handTotal } from './core/baccarat.js';
import { mulDiv, multiplier, winOf } from './core/money.js';
import { checkRound, dealTimes, MAX_BET, REFILL_BELOW, SOL } from './core/table.js';
import { liveTable, SHOUTS } from './tables.js';
import { drawCard, drawWall } from './roads.js';
import { callFor, resultText } from './calls.js';
import { Card } from './cards.js';
import { Chips, hueOf } from './chips.js';
import { play, setSound, wake } from './sound.js';
import { signInWith, walletsHere } from './wallet.js';

const $ = (id) => document.getElementById(id);
const source = liveTable();
/** Lamports as SOL, four decimals at most and never rounded up. */
const sol = (n) => (Math.floor(n / (SOL / 10_000)) / 10_000).toLocaleString('en-US', { maximumFractionDigits: 4 });
/** Three decimals on a phone, where there is no room for more. */
const short = (n) => (upright.matches ? sol(n).replace(/(\.\d{3})\d+$/, '$1') : sol(n));
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const SIDES = { player: 'P', banker: 'B' }, NAMES = { player: 'Ram', banker: 'Bull' }, OTHER = { player: 'banker', banker: 'player' };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } } };
const calm = matchMedia('(prefers-reduced-motion: reduce)'), upright = matchMedia('(max-aspect-ratio: 1/1)');

let t = null, me = null, skew = Infinity, lost = false, halted = '', flash = null, shown = '', roads = '';
const SIZES = [0.1, 0.2, 0.5, 1, 5];
let size = SIZES.some((n) => n === Number(store.get('clash.size'))) ? Number(store.get('clash.size')) : 0.1;
const stakeNow = () => Math.round(size * SOL);
/** Your bet on the hand on screen, and never one from an older hand. */
const myBet = () => (me?.bet && t && me.round === t.no ? me.bet : null);
const put = (n, text) => { if (n.textContent !== text) n.textContent = text; };
const clock = () => Date.now() - (skew === Infinity ? 0 : skew);
const clamp = (v) => Math.max(0, Math.min(1, v));

/* --- what never changes ------------------------------------------------------- */
$('tray').append(...SIZES.map((n) => {
  const l = el('label'), i = el('input');
  Object.assign(i, { type: 'radio', name: 'chip', id: `chip${String(n).replace('.', '-')}`, value: n, checked: n === size });
  i.setAttribute('aria-label', `${n} SOL`);
  i.addEventListener('change', () => { size = n; store.set('clash.size', n); measure(); dock(); });
  l.append(i, Object.assign(new Image(), { src: `art/chip-${n}.webp`, alt: '', draggable: false }), el('span', '', n)); return l;
}));
/** A player's picture: always their own colour, and the animal they are betting on. */
const avatar = (id, side) => { const n = el('span', `av${side === 'banker' ? ' bull' : ''}`); n.style.setProperty('--h', hueOf(id)); return n; };
$('shouts').append(...SHOUTS.map((s, i) => { const b = el('button', '', s); b.type = 'button'; b.onclick = () => act('shout', { shout: i }); return b; }));
$('modeNote').textContent = 'Anyone who opens this address plays at the same table. Players marked “bot” are run by the table.';

/* --- who sits where --------------------------------------------------------------
   Eight places on the leather, for the first eight people who bet. A place is free again after
   two hands without a bet. Everyone else stands behind them. No seat 4, as in every casino. */
const PLACES = [[8.6, 36], [4.9, 49], [4.2, 62.5], [8.2, 76]], seats = [...PLACES, ...PLACES.map(([x, y]) => [100 - x, y])].map(([x, y], i) => {
  const li = el('li', x > 50 ? 'right' : '');
  li.style.setProperty('--sx', `${x}%`); li.style.setProperty('--sy', `${y}%`);
  li.append(avatar(`seat${i}`), el('span')); li.hidden = true; $('seats').append(li);
  return { x, y, li, id: null, last: 0 };
});
function sit() {
  for (const s of seats) if (s.id && Math.abs(t.no - s.last) > 2) s.id = null;
  for (const b of t.bets) {
    if (b.id === me?.id) continue;
    let s = seats.find((v) => v.id === b.id);
    // Ram's people like to sit on the left, Bull's on the right, if there is room.
    if (!s && t.phase === 'bet') { const free = seats.filter((v) => !v.id); s = free.find((v) => (v.x < 50) === (b.side === 'player')) ?? free[0]; if (s) s.id = b.id; }
    if (s) { s.last = t.no; s.name = called(b); }
  }
  for (const s of seats) {
    s.li.hidden = !s.id;
    if (!s.id) continue;
    const side = t.bets.find((b) => b.id === s.id)?.side, av = s.li.firstChild;
    s.li.className = `${s.x > 50 ? 'right ' : ''}${side ?? 'out'}`;
    if (side) av.classList.toggle('bull', side === 'banker');
    av.style.setProperty('--h', hueOf(s.id)); put(s.li.children[1], s.name);
  }
}
/** A bot is always called a bot. */
const called = (b) => (b.bot ? `Bot ${b.name}` : b.name);
/** The table's list holds the 60 biggest bets. Yours must be on the felt even when it is not one of them. */
function felt() {
  const bet = myBet(), bets = t.bets.map((b) => ({ ...b, name: called(b) }));
  if (bet && !bets.some((b) => b.id === me.id)) bets.push({ id: me.id, name: me.name, ...bet });
  return { ...t, bets };
}
/** What someone shouts, next to them. */
function bubble(at, text) {
  at.querySelector('.bubble')?.remove();
  const b = el('em', 'bubble', text); at.append(b); setTimeout(() => b.remove(), 2600);
}

/* --- the chips --------------------------------------------------------------------- */
const chips = new Chips($('chips'));
chips.onLand = () => play('chip');
let mouth = [0, 0];
/** Where things are on the table picture, in per cent of it. The picture has two shapes. */
function measure() {
  const box = $('table').getBoundingClientRect(), W = box.width, H = box.height, tall = upright.matches;
  const at = (x, y) => ({ x: x * W / 100, y: y * H / 100 }), area = (x, y, w, h) => ({ ...at(x, y), w: w * W / 100, h: h * H / 100 });
  // Your chips fly from the one you picked in the tray, and come back to it.
  const mine = $('tray').querySelector('label:has(:checked)').getBoundingClientRect(), purse = { x: mine.left - box.left + mine.width / 2, y: mine.top - box.top + mine.height / 2 };
  // Screens differ a lot in height, so the stacks begin under the line that says what a win pays.
  const said = $('paysP').getBoundingClientRect(), foot = said.top - box.top + parseFloat(getComputedStyle($('paysP')).lineHeight), small = tall ? Math.min(W * 0.085, H * 0.05) : Math.min(W * 0.04, H * 0.086), first = Math.max(H * (tall ? 0.605 : 0.583), foot + small * (tall ? 0.75 : 0.1)), room = Math.max(H * (tall ? 0.735 : 0.728) - first, small * 0.6);
  mouth = tall ? [47.9 * W / 100, 22 * H / 100] : [48.9 * W / 100, 31 * H / 100];
  chips.layout(tall ? {
    size: small, zones: { player: { ...area(3.4, 0, 36.4, 0), y: first, h: room }, banker: { ...area(60.2, 0, 36.4, 0), y: first, h: room } }, mine: { player: at(22, 78), banker: at(78, 78) },
    purse, pot: at(50, 60.5), heap: at(50, 53), rack: at(50, 106), from: [at(-4, 40), at(-4, 60), at(-4, 78), at(104, 40), at(104, 60), at(104, 78)], seat: () => null, max: 4,
  } : {
    size: small, zones: { player: { ...area(13.4, 0, 29, 0), y: first, h: room }, banker: { ...area(57.6, 0, 29, 0), y: first, h: room } }, mine: { player: at(26.5, 74.8), banker: at(73.5, 74.8) },
    purse, pot: at(50, 59.5), heap: at(50, 50), rack: at(50, 106), from: [at(12, 92), at(20, 97), at(80, 97), at(88, 92)],
    seat: (id) => { const s = seats.find((v) => v.id === id); return s ? at(s.x, s.y) : null; }, max: 6,
  });
}

/* --- the cards ------------------------------------------------------------------------ */
let deck = [], yours = false; // yours: a card of your side is being squeezed right now
function lay() {
  for (const d of deck) d.slot.remove();
  for (const s of Object.values(SIDES)) { $(`hand${s}`).classList.remove('third'); $(`total${s}`).hidden = true; put($(`total${s}`), ''); }
  deck = t.hand ? dealTimes(t.hand, t.times).cards.map((when) => {
    const slot = el('div', `slot ${when.side} i${when.i}`), c = new Card(t.hand[when.side][when.i], { canPeel: () => t?.phase === 'deal' && (!myBet() || myBet().side === when.side) });
    slot.append(c.el); slot.hidden = true; $(`hand${SIDES[when.side]}`).append(slot);
    return { ...when, slot, c, opened: false, out: false };
  }) : [];
}
const ease = (p) => 1 - (1 - p) ** 3;

/** Every card from the clock alone, so a page that slept wakes up with the right picture. */
function deal(now) {
  const key = `${t.run}:${t.no}:${t.hand ? 1 : 0}`;
  if (shown !== key) { shown = key; lay(); }
  if (!deck.length) return;
  const over = t.phase === 'result', ms = over ? Infinity : now - t.startedAt, slide = t.times.slide;
  // When the hand is paid, the cards go away before the next one opens.
  const away = over ? clamp((now - t.startedAt - (t.times.result - 1100)) / 500) : 0;
  if (away) for (const s of Object.values(SIDES)) $(`total${s}`).hidden = true;
  let live = false;
  for (const d of deck) {
    if (d.slot.hidden !== ms < d.in) {
      d.slot.hidden = ms < d.in;
      if (!d.slot.hidden) { if (d.i === 2) $(`hand${SIDES[d.side]}`).classList.add('third'); if (ms - d.in < 400) { play('slide'); leans(d.side, 'deal', 450); } }
    }
    if (d.slot.hidden) continue;
    const p = calm.matches ? 1 : ease(clamp((ms - d.in) / slide)), turn = d.i === 2 ? 90 : 0;
    let move = turn ? `rotate(${turn}deg)` : 'none';
    if (p < 1) { const s = d.slot; move = `translate(${(mouth[0] - s.offsetLeft - s.offsetWidth / 2) * (1 - p)}px, ${(mouth[1] - s.offsetTop - s.offsetHeight / 2) * (1 - p)}px) rotate(${turn * p + (1 - p) * -12}deg) scale(${0.55 + 0.45 * p})`; }
    if (away) move = `translate(0, ${-60 * ease(away)}px) ${move === 'none' ? '' : move}`;
    if (d.move !== move) d.slot.style.transform = d.move = move;
    d.slot.style.opacity = away ? 1 - away : '';
    // It comes closer just before its squeeze, so that it is at its full size when the squeeze begins.
    const near = d.peel !== null && ms >= d.peel - 170 && ms < d.open;
    if (d.near !== near) { d.near = near; d.slot.classList.toggle('peels', near); d.slot.classList.toggle('yours', near && myBet()?.side === d.side); }
    if (near && myBet()?.side === d.side && !d.c.shown) live = true;
    const late = ms - d.open > 500;
    if (ms >= d.open) {
      if (!d.opened) {
        d.opened = true;
        if (d.peel === null) { if (!d.c.isOpen) d.c.turn(late); } else d.c.snap(late);
        if (!late) play('flip');
        tally(d.side, late);
      }
    } else if (d.peel === null) { if (ms >= d.open - t.times.flip && !d.c.isOpen) d.c.turn(false); }
    else if (ms >= d.peel) {
      if (!d.began) { d.began = true; play('peel'); leans(d.side, 'tense', t.times.squeeze); }
      d.c.squeeze(clamp((ms - d.peel) / t.times.squeeze));
    }
  }
  // Peeked already? Then the total on the table is behind what you know, until everyone sees the card.
  for (const [side, n] of Object.entries(SIDES)) $(`total${n}`).classList.toggle('behind', deck.some((d) => d.side === side && d.near && d.c.shown));
  if (yours !== live) { yours = live; dock(); }
}
/** The total of the cards that everyone may know by now. */
function tally(side, quiet) {
  const up = deck.filter((d) => d.side === side && d.opened).length, n = $(`total${SIDES[side]}`), total = handTotal(t.hand[side].slice(0, up));
  n.hidden = false; put(n, String(total));
  if (!quiet) { n.classList.remove('pop'); n.offsetWidth; n.classList.add('pop'); if (up === 2 && total > 7) play('natural', 120); }
}

/* --- the two dealers --------------------------------------------------------------------- */
const pose = { player: { name: 'idle', until: 0 }, banker: { name: 'idle', until: 0 } };
const leans = (side, name, time) => { pose[side] = { name, until: clock() + time }; };
function dealers(now) {
  const winner = t.phase === 'result' && !halted ? t.outcome.winner : null;
  for (const [side, id, art] of [['player', 'ram', 'ram'], ['banker', 'bull', 'bull']]) {
    const p = pose[side], name = winner && winner !== 'tie' ? (winner === side ? 'win' : 'lose') : p.until > now ? p.name : 'idle', src = `art/${art}-${name}.webp`;
    if ($(id).getAttribute('src') !== src) $(id).src = src;
  }
}
// Fetched before they are needed, so no dealer blinks.
for (const a of ['ram', 'bull']) for (const m of ['deal', 'tense', 'win', 'lose', 'call']) new Image().src = `art/${a}-${m}.webp`;

/* --- the clock runs everything ------------------------------------------------------------- */
let second = -1;
/** On every screen refresh: what moves. */
function paint() {
  requestAnimationFrame(paint);
  if (!t) return;
  const now = clock();
  deal(now); chips.draw(now); dealers(now);
  const left = t.phase === 'bet' ? Math.max(0, t.endsAt - now) : 0, on = left > 0 && !lost, s = Math.ceil(left / 1000);
  $('clock').classList.toggle('on', on);
  if (!on) { second = -1; return; }
  $('sweep').style.strokeDashoffset = 1 - left / (t.endsAt - t.startedAt);
  if (s !== second) {
    second = s; put($('seconds'), String(s)); $('clock').classList.toggle('hurry', s <= 5);
    if (s <= 5) { play('tick'); $('clock').classList.add('beat'); setTimeout(() => $('clock').classList.remove('beat'), 90); }
  }
}

/** Ten times a second, also in a hidden tab: what is said. */
function frame() {
  if (!t) return;
  const now = clock(), said = halted ? { text: 'Stopped', who: null } : lost ? { text: 'Reconnecting', who: null } : callFor(t, now - t.startedAt, NAMES);
  if ($('speech').textContent !== said.text) {
    put($('speech'), said.text); put($('call'), said.text); $('speech').classList.toggle('long', said.text.length > 22);
    if (said.who) $('speech').dataset.who = said.who; else delete $('speech').dataset.who;
    $('ram').classList.toggle('talks', said.who === 'player'); $('bull').classList.toggle('talks', said.who === 'banker');
  }
  dock();
}

/** Both sides of the felt, and the line in front of you. */
function dock() {
  if (!t) return;
  const open = t.phase === 'bet' && t.endsAt > clock() && !lost, bet = myBet();
  wallet();
  const full = (bet?.amount ?? 0) + stakeNow() > MAX_BET;
  for (const [side, s] of Object.entries(SIDES)) {
    const b = $(`bet${s}`), mine = bet?.side === side ? bet.amount : 0, other = bet && !mine, against = t.pools[OTHER[side]];
    // Not `disabled`: that would throw keyboard players off the button after every hand.
    const can = open && me && !other && !full && me.balance >= stakeNow();
    b.setAttribute('aria-disabled', !can);
    for (const p of document.querySelectorAll(`.print .${side}`)) p.classList.toggle('mine', Boolean(mine));
    // What a win pays on top of the bet, right now. It moves with every bet at the table.
    const stake = mine || stakeNow(), pools = mine ? t.pools : { ...t.pools, [side]: t.pools[side] + stake }, win = against ? winOf(pools, side, stake) : 0;
    put($(`pays${s}`), t.phase === 'result' ? '' : mine ? (against ? `${upright.matches ? 'Yours' : `Your ${sol(mine)}`} wins ${short(win)}` : upright.matches ? `Needs a ${NAMES[OTHER[side]]} bet` : `Your ${sol(mine)} needs a bet on ${NAMES[OTHER[side]]}`) : other ? '' : against ? `${size} wins ${short(win)}` : open ? `Needs a ${upright.matches ? `${NAMES[OTHER[side]]} bet` : `bet on ${NAMES[OTHER[side]]}`}` : '');
    $(`tag${s}`).hidden = t.phase !== 'bet' || !against || !t.pools[side] || against < t.pools[side] * 1.25;
    b.setAttribute('aria-label', `${mine ? 'Add' : 'Bet'} ${size} SOL ${mine ? 'to' : 'on'} ${NAMES[side]}. ${sol(t.pools[side])} SOL there now. ${against ? `${stake === mine ? 'Your bet' : 'It'} would win ${sol(win)} right now` : 'Nobody on the other side yet'}`);
  }
  let text, tone = '', est = '';
  if (halted) { text = halted; tone = 'bad'; }
  else if (flash && flash.until > Date.now()) { text = flash.text; tone = 'bad'; }
  else if (!me) text = 'Finding you a seat.';
  else if (bet && t.phase === 'result') ({ text, tone } = verdict(bet));
  else if (yours) { text = 'Your card. Drag it to peek, or tap to open.'; tone = 'live'; }
  else if (bet) {
    // What it pays changes with every bet at the table. That stands on the felt, and is not read out loud each time.
    text = !open ? `You’re on ${NAMES[bet.side]} with ${sol(bet.amount)} SOL.` : full ? `You’re on ${NAMES[bet.side]}. ${sol(bet.amount) === sol(MAX_BET) ? 'That’s the most for one hand.' : `The most for one hand is ${sol(MAX_BET)} SOL.`}` : `You’re on ${NAMES[bet.side]}. Tap again to add more.`;
    if (!open && !t.pools[OTHER[bet.side]]) est = 'Nobody is against you, so you’ll get it back.';
  } else if (me.balance < REFILL_BELOW) text = 'You’re out of practice SOL. Press your balance to refill, free.';
  else if (me.balance < stakeNow()) text = 'Pick a smaller amount. You don’t have that much left.';
  else text = open ? 'Pick a chip, then tap Ram or Bull.' : 'You’re watching. The next hand opens soon.';
  put($('mine'), text); put($('est'), est);
  $('line').className = `line ${tone}`;
}

/** Your balance. After a win it waits until the chips have come home. */
let shownBalance = null;
function wallet() {
  if (!me) return;
  const paid = myBet() && shownBalance !== null && me.balance > shownBalance;
  if (paid && !halted && !lost && (t.phase === 'deal' || (t.phase === 'result' && clock() - t.startedAt < 2900))) return;
  if (paid && t.phase === 'result' && !calm.matches) { const b = $('myBalance'); b.classList.remove('grows'); b.offsetWidth; b.classList.add('grows'); }
  if (shownBalance !== me.balance || $('myBalance').textContent === '0') { shownBalance = me.balance; const text = sol(me.balance); put($('myBalance'), upright.matches ? text.replace(/(\.\d\d)\d+$/, '$1') : text); }
}
/** What this hand did to your balance. */
function verdict({ side, amount }) {
  const { kind, winner, potPaid } = t.outcome;
  if (kind === 'cancelled') return { text: 'No random number arrived, so the hand was cancelled. Your bet is back.', tone: '' };
  if (kind === 'noclash') return { text: 'Nobody was on the other side. Your bet is back.', tone: '' };
  if (kind === 'tie') {
    const extra = mulDiv(potPaid, amount, t.pools.player + t.pools.banker);
    return { text: `Tie. Your bet is back${extra >= SOL / 10_000 ? `, plus ${sol(extra)} SOL from the tie pot` : ''}.`, tone: 'good' };
  }
  if (winner === side) return { text: `You won ${sol(winOf(t.pools, side, amount))} SOL.`, tone: 'good' };
  return { text: `${NAMES[winner]} took it. You lost ${sol(amount)} SOL.`, tone: 'bad' };
}

function people(list) {
  if (!list.length) return [el('li', 'none', 'Nobody has bet yet. Go first.')];
  return list.slice(0, 40).map((b) => {
    const li = el('li'), n = el('span', 'n', b.name);
    if (b.bot) n.append(' ', el('small', '', 'bot'));
    if (b.id === me?.id) n.append(' ', el('small', '', 'you'));
    li.append(avatar(b.id, b.side), n, el('span', b.side, NAMES[b.side]), el('span', 'sum', sol(b.amount)));
    return li;
  });
}

/** One line in the chat: something a player said, or news from the table. */
function say(li) {
  const log = $('log'), end = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.append(li);
  while (log.children.length > 80) log.firstChild.remove();
  if (end) log.scrollTop = log.scrollHeight;
}

function onTable(next) {
  if (lost) flash = null;
  const before = t, gap = Date.now() - next.now;
  lost = false;
  // The smallest delay is the truest. A big change means that one of the clocks was moved.
  skew = Math.abs(gap - skew) > 2000 ? gap : Math.min(skew, gap);
  t = next;
  note();
  const room = $('arena'), now = clock(), turned = before && before.phase !== t.phase;
  room.dataset.phase = t.phase;
  if (t.phase === 'result' && t.outcome.winner && t.outcome.winner !== 'tie') room.dataset.win = t.outcome.winner; else delete room.dataset.win;
  sit();
  chips.set(felt(), me?.id, now);
  if (before && t.phase === 'bet' && before.no === t.no && before.run === t.run) {
    const had = new Map(before.bets.map((b) => [b.id, b.amount]));
    for (const b of t.bets) { const more = b.amount - (had.get(b.id) ?? 0); if (more >= 5 * SOL) news(`${b.name} put ${sol(more)} SOL on ${NAMES[b.side]}`, b.side); }
  }
  for (const [side, s] of Object.entries(SIDES)) put($(`pool${s}`), `${sol(t.pools[side])} SOL`);
  put($('handNo'), `Hand ${t.no}`);
  put($('online'), `${t.online} online`);
  if ($('betsBox').open) lists();
  if ($('topBox').open) lists();
  put($('pot'), sol(t.pot));
  const id = `${t.history.at(-1)?.no}:${t.history.length}`;
  if (roads !== id) { roads = id; road(); }
  if (turned && t.phase === 'lock') { play('bell'); leans('player', 'call', 1300); leans('banker', 'call', 1300); }
  if (turned && t.phase === 'result') {
    news(resultText(t, NAMES), t.outcome.winner);
    const bet = myBet(), won = bet && t.outcome.kind === 'win' && bet.side === t.outcome.winner;
    if (t.outcome.kind !== 'cancelled') play('clash');
    if (t.outcome.kind === 'win') play('sweep', 700);
    if (t.outcome.kind === 'tie') play('coins', 700);
    if (won) play('win', 500); else if (bet && t.outcome.kind === 'win') play('lose', 400);
  }
  if (!before) $('arena').dataset.ready = '';
  frame();
}

function lists() {
  $('people').replaceChildren(...people(t.bets));
  $('best').replaceChildren(...(t.best.some((p) => p.profit > 0) ? t.best.filter((p) => p.profit > 0).map((p) => {
    const li = el('li'), n = el('span', 'n', p.name);
    if (p.bot) n.append(' ', el('small', '', 'bot'));
    if (p.id === me?.id) n.append(' ', el('small', '', 'you'));
    li.append(avatar(p.id), n, el('small', '', `${p.hands} ${p.hands === 1 ? 'hand' : 'hands'}`), el('span', 'sum', `+${sol(p.profit)}`));
    return li;
  }) : [el('li', 'none', 'Win a hand and you’re on this list.')]));
}

/** News from the table, in the middle of the chat. */
const news = (text, side) => say(el('li', `news ${side ?? ''}`, text));

function road() {
  // The three small roads only where they are big enough to read. The scorecard always has them.
  drawWall($('wall'), t.history, { derived: $('wall').clientHeight > 150 && !upright.matches });
  const n = { player: 0, banker: 0, tie: 0 };
  for (const h of t.history) n[h.winner]++;
  put($('tally'), t.history.length ? `${t.history.length} ${t.history.length === 1 ? 'hand' : 'hands'} on this board. A new board starts after 78.` : 'A new board. The first hand is on its way.');
  if ($('scoreBox').open) drawCard($('sheet'), t.history);
  $('sheet').setAttribute('aria-label', `Last ${t.history.length} hands: Ram ${n.player}, Bull ${n.banker}, Tie ${n.tie}`);
}

/** What this page saw while each hand was played, to compare with the record afterwards. */
const notes = new Map();
function note() {
  let n = notes.get(t.no);
  if (!n || n.seedHash !== t.seedHash) {
    if (t.phase === 'result' && !n) return;
    // Same number, other fingerprint. After a server restart that is normal: the bets went back and
    // the hand began again. Without a restart it is not, and the check must say so.
    if (n && n.run === t.run) return;
    notes.set(t.no, n = { run: t.run, seedHash: t.seedHash, betsHash: null, bet: null, pot: null, target: null, source: null, hand: null });
    notes.delete(t.no - 200);
  }
  if (t.phase === 'bet') n.pot = t.pot;
  n.betsHash ??= t.betsHash; n.target ??= t.target; n.hand ??= t.hand;
  if (t.phase === 'deal') n.source ??= t.source;
}

function onMe(next) {
  // Answers and the live stream can cross each other. Keep the newest.
  if (next && me && next.id === me.id && next.run === me.run && next.at < me.at) return;
  me = next;
  const bet = myBet(), n = bet && notes.get(t.no);
  if (n && t.phase !== 'result') { n.bet = { id: me.id, ...bet }; n.betOpen = t.phase === 'bet'; }
  $('myAv').style.setProperty('--h', me ? hueOf(me.id) : 210);
  wallet();
  $('myAv').classList.toggle('bull', bet?.side === 'banker');
  $('seat').setAttribute('aria-label', me ? `${me.name}, ${sol(me.balance)} practice SOL. Open your seat` : 'Your seat');
  dock();
}

function onShout({ id, name, bot, side, text }) {
  const place = id === me?.id ? $('seat') : seats.find((s) => s.id === id)?.li;
  if (place && !place.hidden) bubble(place, text);
  if (!$('chat').matches(':popover-open')) $('unread').hidden = false;
  const li = el('li'), p = el('span');
  p.append(el('b', side ?? '', name), bot ? el('small', '', ' bot') : '', ' ', text);
  li.append(avatar(id, side), p);
  say(li);
}

/* --- what you do ------------------------------------------------------------------ */
async function act(name, data) {
  try { flash = null; return await source.act(name, data); }
  catch (e) { flash = { text: e.message, until: Date.now() + 3500 }; dock(); return null; }
}
// A tap that only closes the menu or the chat must not put chips down as well.
let closing = false;
document.addEventListener('pointerdown', (e) => { const open = document.querySelector(':popover-open'); closing = Boolean(open && !open.contains(e.target)); }, true);
const tell = (text) => { flash = { text, until: Date.now() + 2600 }; dock(); };
for (const [side, s] of Object.entries(SIDES)) $(`bet${s}`).addEventListener('click', (e) => {
  const b = $(`bet${s}`), bet = myBet();
  // A tap leaves no focus ring behind. The keyboard keeps its place.
  if (e.detail) b.blur();
  if (closing && e.detail) { closing = false; return; }
  if (b.getAttribute('aria-disabled') !== 'true') {
    const chip = $('tray').querySelector('label:has(:checked)');
    chip.classList.remove('tossed'); chip.offsetWidth; chip.classList.add('tossed');
    act('bet', { side, amount: stakeNow(), round: t.no });
  } else if (!t || !me || lost) return;
  else if (bet && bet.side !== side) tell(`You’re on ${NAMES[bet.side]} this hand. One side per hand.`);
  else if (t.phase !== 'bet') tell('Betting is closed. Wait for the next hand.');
});
// Holding Enter down must not bet again and again.
for (const s of ['P', 'B']) $(`bet${s}`).addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });
for (const [side, s] of Object.entries(SIDES)) for (const [e, on] of [['pointerenter', true], ['pointerleave', false]]) $(`bet${s}`).addEventListener(e, () => { for (const p of document.querySelectorAll(`.print .${side}`)) p.classList.toggle('over', on && $(`bet${s}`).getAttribute('aria-disabled') !== 'true'); });
for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => { $('menu').hidePopover(); $(b.dataset.open).showModal(); if (t) { road(); lists(); } };
$('chat').addEventListener('toggle', (e) => { if (e.newState === 'open') { $('unread').hidden = true; $('log').scrollTop = $('log').scrollHeight; } });
for (const d of document.querySelectorAll('dialog')) {
  const x = el('button', 'x');
  x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => d.close();
  x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
  d.append(x);
  const outside = (e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  let down = false;
  d.addEventListener('pointerdown', (e) => { down = outside(e); });
  d.addEventListener('click', (e) => { if (e.target === d && down && outside(e)) d.close(); });
}
$('theme').onclick = () => {
  const root = document.documentElement, now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.dataset.theme = now === 'dark' ? 'light' : 'dark';
  store.set('clash.theme', root.dataset.theme);
};
$('reload').onclick = () => location.reload();
addEventListener('pointerdown', wake); addEventListener('keydown', wake);
const sound = (v) => { setSound(v); $('sound').setAttribute('aria-pressed', v); $('soundText').textContent = v ? 'Sound on' : 'Sound off'; store.set('clash.sound', v ? '1' : '0'); };
sound(store.get('clash.sound') !== '0');
$('sound').onclick = () => sound($('sound').getAttribute('aria-pressed') !== 'true');

function mix() {
  const p = Number($('mix').value), pools = { player: p * SOL, banker: (100 - p) * SOL };
  $('mixOut').textContent = `1 SOL on Ram brings back ${multiplier(pools, 'player').toFixed(2)}. 1 SOL on Bull brings back ${multiplier(pools, 'banker').toFixed(2)}.`;
}
$('mix').oninput = mix; mix();

const box = $('seatBox');
const seatErr = (e) => { $('seatErr').textContent = e?.message ?? ''; };
function seatInfo() {
  if (!me) return;
  $('seatInfo').textContent = `${sol(me.balance)} practice SOL, ${me.hands} ${me.hands === 1 ? 'hand' : 'hands'} played.` + (me.balance >= REFILL_BELOW ? ' You can refill, free, once you have less than 0.1.' : '');
  $('refill').hidden = me.balance >= REFILL_BELOW;
  const w = $('wallets');
  w.replaceChildren();
  if (me.wallet) {
    const out = el('button', '', 'Sign out');
    out.type = 'button';
    out.onclick = () => { seatErr(); source.act('leave', {}).then(() => box.close(), seatErr); };
    return w.append(el('p', '', `Signed in with wallet ${me.wallet.slice(0, 4)}…${me.wallet.slice(-4)}.`), out);
  }
  const found = walletsHere();
  w.append(el('p', '', found.length ? 'Sign in with a Solana wallet to keep your seat on any device. You sign one text message. It can’t move your tokens or SOL. Your wallet gets a seat of its own, with its own practice SOL.' : 'To keep your seat on any device, open this page in a browser with a Solana wallet, such as Phantom.'));
  for (const f of found) { const b = el('button', '', `Sign in with ${f.name}`); b.type = 'button'; b.onclick = () => { seatErr(); signInWith(f, source.act).then(() => { $('nameIn').value = me.name; seatInfo(); }, seatErr); }; w.append(b); }
}
$('seat').onclick = () => { if (!me) return; seatErr(); $('nameIn').value = me.name; seatInfo(); box.showModal(); };
$('nameForm').onsubmit = (e) => { e.preventDefault(); seatErr(); if ($('nameIn').value === me.name) return box.close(); source.act('name', { name: $('nameIn').value }).then(() => box.close(), seatErr); };
$('refill').onclick = () => { seatErr(); source.act('refill', {}).then(() => box.close(), seatErr); };

/* --- checking a hand ----------------------------------------------------------------- */
const proof = $('proof');
proof.append(el('h3', '', 'Nothing checked yet'), el('p', '', 'Type a hand number, or leave it empty for the last one.'));
let checked = false;
async function check() {
  checked = true;
  const typed = $('checkNo').value.trim(), no = typed ? Number(typed) : t ? t.no - (t.phase === 'result' ? 0 : 1) : 0;
  try {
    if (!Number.isInteger(no) || no < 1) throw new Error(typed ? 'Type a whole number, such as 12.' : 'No hand has finished yet.');
    const r = await source.round(no), seen = notes.get(no), again = Boolean(seen && seen.run && seen.run !== r.run), c = checkRound(r, again ? null : seen), list = el('ol');
    const say = (ok, text) => { const li = el('li', ok ? '' : 'no'); li.append(el('b', '', ok ? 'Yes' : 'No'), el('span', '', text)); list.append(li); };
    if (c.seenOk !== null) say(c.seenOk, 'The record matches what this page saw during the hand');
    say(c.seedOk, 'The secret matches its fingerprint');
    say(c.betsOk, 'The bets match their fingerprint');
    if (r.hand) say(c.handOk, 'Dealt again here, the cards come out the same');
    say(c.payOk, r.hand ? 'The payouts and the tie pot are right' : 'The hand was cancelled and every bet went back');
    const dl = el('dl');
    for (const [k, v] of [['Secret', r.seed], ['Its fingerprint', r.seedHash], ['Second number', r.entropy ?? 'It never arrived, so the hand was cancelled'], ['Fingerprint of the bets', r.betsHash]]) dl.append(el('dt', '', k), el('dd', '', v));
    const total = (s) => `${NAMES[s]} ${r.hand[s].map((x) => RANKS[x.rank]).join(' ')} (${r.hand[`${s}Total`]})`;
    if (c.seenOk === null) list.append(el('li', '', again ? 'The server restarted during that hand and played it again, so this page can’t compare it with what it saw.' : 'This page wasn’t open during that hand, so it can’t tell if the fingerprints were changed later.'));
    proof.replaceChildren(el('h3', '', `Hand ${no}`), ...(r.hand ? [el('p', '', `${total('player')}, ${total('banker')}`)] : []), list, dl);
  } catch (err) { proof.replaceChildren(el('h3', '', 'Can’t check that'), el('p', '', err.message)); }
}
$('checkForm').onsubmit = (e) => { e.preventDefault(); check(); };

paint();
measure();
document.fonts?.ready.then(measure);
let wait;
addEventListener('resize', () => { measure(); clearTimeout(wait); wait = setTimeout(() => { if (t) road(); }, 150); });
setInterval(frame, 100);
source.start({
  me: (v) => { onMe(v); if (t) chips.set(felt(), me?.id, clock()); }, shout: onShout,
  stop: (why) => { halted = why; lost = true; $('reload').hidden = false; if (t) frame(); else { put($('call'), 'Stopped'); put($('speech'), 'Stopped'); put($('mine'), why); } },
  lost: (why) => {
    lost = true; frame();
    if (!t) for (const n of ['call', 'speech']) put($(n), 'Can’t reach the table');
    if (why) { flash = { text: why, until: Date.now() + 60_000 }; if (t) dock(); else $('mine').textContent = why; }
  },
  table: (v) => {
    onTable(v);
    if (!checked && v.phase === 'result' && v.hand) check();
    $('fairNote').textContent = v.source?.startsWith('Solana') ? 'At this table the second number is the hash of a Solana block. The table announces which one before it is final, and you can look it up.' : 'At this table the second number is made by the server, so you still trust whoever runs it. The owner can switch it to Solana blocks.';
  },
});
