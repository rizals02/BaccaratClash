import { RANKS, SUITS, handTotal } from './core/baccarat.js';
import { mulDiv, multiplier, winOf } from './core/money.js';
import { checkRound, dealTimes, MAX_BET, REFILL_BELOW, SOL } from './core/table.js';
import { BOT_NAMES } from './core/bots.js';
import { liveTable, practiceTable, SHOUTS } from './tables.js';
import { drawRoads } from './roads.js';
import { Board, hueOf } from './board.js';
import { play, setSound, wake } from './sound.js';
import { signInWith, walletsHere } from './wallet.js';

const $ = (id) => document.getElementById(id);
const practice = document.body.dataset.mode === 'practice';
const source = practice ? practiceTable() : liveTable();
/** Lamports as SOL, four decimals at most and never rounded up. */
const sol = (n) => (Math.floor(n / (SOL / 10_000)) / 10_000).toLocaleString('en-US', { maximumFractionDigits: 4 });
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const SIDES = { player: 'P', banker: 'B' }, NAMES = { player: 'Ram', banker: 'Bull' };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } } };

let t = null, me = null, skew = Infinity, lost = false, halted = '', flash = null, shown = '', roads = '';
const SIZES = [0.1, 0.2, 0.5, 1, 5];
let size = SIZES.some((n) => n === Number(store.get('clash.size'))) ? Number(store.get('clash.size')) : 0.2;
const stakeNow = () => Math.round(size * SOL);
/** Your bet on the hand on screen, and never one from an older hand. */
const myBet = () => (me?.bet && t && me.round === t.no ? me.bet : null);
const put = (n, text) => { if (n.textContent !== text) n.textContent = text; };
const clock = () => Date.now() - (skew === Infinity ? 0 : skew);

/* --- what never changes ------------------------------------------------------- */
$('chips').append(...SIZES.map((n) => {
  const l = el('label'), i = el('input');
  Object.assign(i, { type: 'radio', name: 'chip', id: `chip${String(n).replace('.', '-')}`, value: n, checked: n === size });
  i.setAttribute('aria-label', `${n} SOL`);
  i.addEventListener('change', () => { size = n; store.set('clash.size', n); dock(); });
  l.append(i, el('span', '', n)); return l;
}));
/** A player's picture: always their own colour, and the animal they are betting on. */
const avatar = (id, side) => { const n = el('span', `av${side === 'banker' ? ' bull' : ''}`); n.style.setProperty('--h', hueOf(id)); return n; };
const head = (name) => Object.assign(new Image(), { src: `art/plain-${name}.webp` });
const board = new Board($('board'), { player: head('ram'), banker: head('bull') });
const paint = () => { if (t && !document.hidden) board.draw(clock()); requestAnimationFrame(paint); };
$('shouts').append(...SHOUTS.map((s, i) => { const b = el('button', '', s); b.type = 'button'; b.onclick = () => act('shout', { shout: i }); return b; }));
$('modeNote').textContent = practice
  ? 'This is the practice table: it runs in your browser and everyone else here is a bot. On the full version, real people share one table.'
  : 'Anyone who opens this address plays at the same table. Players marked “bot” are run by the table.';

/* --- drawing the table ---------------------------------------------------------- */
function card(c) {
  const n = el('div', 'card'), back = el('i', 'back'), face = el('i', `face${c.suit % 2 ? ' hot' : ''}`);
  back.innerHTML = '<svg><use href="#horns"/></svg>';
  face.innerHTML = `${RANKS[c.rank]}<svg><use href="#${SUITS[c.suit]}"/></svg>`;
  n.append(back, face);
  n.setAttribute('role', 'img'); n.setAttribute('aria-label', 'Card face down');
  return n;
}
const mood = (img, name) => { const src = `art/${name}.webp`; if (img.getAttribute('src') !== src) img.src = src; };

/** Called ten times a second. Everything here follows from the last message and the clock. */
function frame() {
  if (!t) return;
  const now = clock(), key = `${t.run}:${t.no}:${t.hand ? 1 : 0}`;
  if (shown !== key) {
    shown = key;
    for (const s of Object.values(SIDES)) $(`cards${s}`).replaceChildren(...[0, 1, 2].map(() => el('div', 'spot slot')), el('b', 'total'));
  }
  if (t.hand) {
    const when = dealTimes(t.hand, t.times), at = t.phase === 'result' ? Infinity : now - t.startedAt;
    for (const [side, s] of Object.entries(SIDES)) {
      const slots = $(`cards${s}`).querySelectorAll('.slot'), cards = t.hand[side];
      let up = 0;
      cards.forEach((c, i) => {
        if (at < when[side][i] - 350) return;
        let n = slots[i].firstChild;
        if (!n) slots[i].append(n = card(c));
        if (at < when[side][i]) return;
        up++;
        if (!n.classList.contains('up')) { n.offsetWidth; n.classList.add('up'); n.setAttribute('aria-label', `${RANKS[c.rank]} of ${SUITS[c.suit]}`); play('card'); }
      });
      if (up) put($(`cards${s}`).lastChild, String(handTotal(cards.slice(0, up))));
    }
  }
  put($('call'), halted ? 'Stopped' : lost ? 'Reconnecting' : t.phase === 'bet' ? 'Place your bets' : t.phase === 'lock' ? 'No more bets' : t.phase === 'deal' ? 'Dealing' : resultText());
  put($('big'), t.phase === 'result' && !lost ? 'Next hand soon' : $('call').textContent);
  dock();
}

function resultText() {
  if (t.outcome.kind === 'cancelled') return 'Hand cancelled';
  const { playerTotal: p, bankerTotal: b, winner } = t.hand;
  return winner === 'tie' ? `Tie at ${p}` : `${NAMES[winner]} wins, ${Math.max(p, b)} to ${Math.min(p, b)}`;
}

/** Your own buttons and the line under them. */
function dock() {
  if (!t) return;
  const open = t.phase === 'bet' && t.endsAt > clock() && !lost, bet = myBet();
  const full = (bet?.amount ?? 0) + stakeNow() > MAX_BET;
  for (const [side, s] of Object.entries(SIDES)) {
    const b = $(`bet${s}`), mine = bet?.side === side ? bet.amount : 0, other = bet && !mine;
    // Not `disabled`: that would throw keyboard players off the button after every hand.
    b.classList.toggle('mine', Boolean(mine));
    b.setAttribute('aria-disabled', !open || !me || Boolean(other) || full || me.balance < stakeNow());
    const [name, info, pays] = b.children;
    put(name, NAMES[side]);
    const m = mine ? multiplier(t.pools, side) : multiplier(t.pools, side, stakeNow());
    put(info, mine ? `${sol(mine)} SOL in` : other ? 'Not your side' : `Bet ${size} SOL`);
    put(pays, m ? `${m.toFixed(2)}x` : '–');
    b.setAttribute('aria-label', `${mine ? 'Add' : 'Bet'} ${size} SOL ${mine ? 'to' : 'on'} ${NAMES[side]}. ${m ? `Pays ${m.toFixed(2)} times right now` : 'Nobody on the other side yet'}`);
  }
  let text, tone = '', est = '';
  if (halted) { text = halted; tone = 'bad'; }
  else if (flash && flash.until > Date.now()) { text = flash.text; tone = 'bad'; }
  else if (!me) text = 'Finding you a seat.';
  else if (bet && t.phase === 'result') ({ text, tone } = verdict(bet));
  else if (bet) {
    text = `You have ${sol(bet.amount)} SOL on ${NAMES[bet.side]}.${open && full ? ` The most for one hand is ${sol(MAX_BET)}.` : ''}`;
    // Changes with every bet at the table, so it is not read out loud each time.
    est = t.pools[bet.side === 'player' ? 'banker' : 'player'] ? `A win brings back about ${sol(bet.amount + winOf(t.pools, bet.side, bet.amount))} SOL.` : open ? 'Nobody is against you yet.' : 'Nobody is against you, so you’ll get it back.';
  } else if (me.balance < REFILL_BELOW) text = 'You’re out of practice SOL. Press your balance at the top to refill, free.';
  else if (me.balance < stakeNow()) text = 'Pick a smaller amount. You don’t have that much left.';
  else text = open ? 'Pick an amount, then pick a side.' : 'Watching. The next hand opens soon.';
  put($('mine'), text); put($('est'), est);
  $('line').className = `mine ${tone}`;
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

/** The big moment: the winning ram, the score, and what it did for you. */
function showResult() {
  const box = $('result'), over = t.phase === 'result' && !halted;
  if (over !== box.hidden) { if (over && myBet()) put($('winMine'), verdict(myBet()).text); return; }
  box.hidden = !over;
  const winner = over ? t.outcome.winner : null, lead = t.phase === 'bet' || over ? null : 'mad';
  mood($('ramP'), `ram-${winner === 'player' ? 'win' : winner === 'banker' ? 'lose' : lead ?? 'idle'}`);
  mood($('ramB'), `bull-${winner === 'banker' ? 'win' : winner === 'player' ? 'lose' : lead ?? 'idle'}`);
  if (!over) return;
  box.className = `result ${winner ?? 'none'}`;
  mood($('winRam'), winner === 'banker' ? 'bull-win' : winner === 'player' ? 'ram-win' : 'coin');
  $('winText').textContent = resultText();
  $('winMine').textContent = myBet() ? verdict(myBet()).text : '';
}

function onTable(next) {
  if (lost) flash = null;
  const before = t, gap = Date.now() - next.now;
  lost = false;
  // The smallest delay is the truest. A big change means that one of the clocks was moved.
  skew = Math.abs(gap - skew) > 2000 ? gap : Math.min(skew, gap);
  t = next;
  note();
  const a = $('arena'), had = new Map(before && before.no === t.no && before.run === t.run ? before.bets.map((b) => [b.id, b.amount]) : []);
  const fresh = t.bets.filter((b) => b.amount > (had.get(b.id) ?? 0));
  // Opening the page in the middle of a hand is not a rush of new bets.
  board.set(t, before && t.phase === 'bet' ? fresh.map((b) => ({ id: b.id, side: b.side, mine: b.id === me?.id, label: sol(b.amount - (had.get(b.id) ?? 0)) })) : []);
  if (before && t.phase === 'bet') for (const b of fresh) if (b.amount - (had.get(b.id) ?? 0) >= 5 * SOL) news(`${b.name} put ${sol(b.amount - (had.get(b.id) ?? 0))} SOL on ${NAMES[b.side]}`, b.side);
  a.dataset.phase = t.phase;
  if (t.phase === 'result' && t.hand) a.dataset.win = t.hand.winner; else delete a.dataset.win;
  for (const [side, s] of Object.entries(SIDES)) {
    $(`pool${s}`).textContent = `${sol(t.pools[side])} SOL`;
    $(`count${s}`).textContent = t.counts[side] ? `from ${t.counts[side]}` : '';
    $(`bar${s}`).style.flexGrow = t.pools.player + t.pools.banker ? Math.max(0.04, t.pools[side] / (t.pools.player + t.pools.banker)) : 1;
  }
  put($('handNo'), `Hand ${t.no}`);
  const bots = t.bets.filter((b) => b.bot).length;
  put($('online'), practice ? `You and ${BOT_NAMES.length} bots` : `${t.online} online${bots ? `, ${bots} bots in` : ''}`);
  $('people').replaceChildren(...people(t.bets));
  $('best').replaceChildren(...(t.best.some((p) => p.profit > 0) ? t.best.filter((p) => p.profit > 0).map((p) => {
    const li = el('li'), n = el('span', 'n', p.name);
    if (p.bot) n.append(' ', el('small', '', 'bot'));
    if (p.id === me?.id) n.append(' ', el('small', '', 'you'));
    li.append(avatar(p.id), n, el('small', '', `${p.hands} ${p.hands === 1 ? 'hand' : 'hands'}`), el('span', 'sum', `+${sol(p.profit)}`));
    return li;
  }) : [el('li', 'none', 'Win a hand and you’re on this list.')]));
  $('pot').textContent = sol(t.pot);
  const id = `${t.history.at(-1)?.no}:${t.history.length}`;
  if (roads !== id) { roads = id; road(); }
  showResult();
  if (before && before.phase !== 'result' && t.phase === 'result') {
    board.win(t.outcome.winner ?? 'cancelled');
    news(resultText(), t.outcome.winner);
    if (t.outcome.kind !== 'cancelled') play('clash');
    if (t.outcome.kind === 'win' && myBet()?.side === t.outcome.winner) play('win');
  }
  if (before && t.counts.player + t.counts.banker > before.counts.player + before.counts.banker) play('chip');
  frame();
}

/** News from the table, in the middle of the chat. */
const news = (text, side) => say(el('li', `news ${side ?? ''}`, text));

function road() {
  if ($('scoreBox').open) drawRoads($('sheet'), t.history);
  $('beads').replaceChildren(...t.history.slice(innerWidth < 640 ? -9 : -12).map((h) => el('i', h.winner)));
  const n = { player: 0, banker: 0, tie: 0 };
  for (const h of t.history) n[h.winner]++;
  $('tally').textContent = t.history.length ? `Last ${t.history.length}: Ram ${n.player}, Bull ${n.banker}, Tie ${n.tie}` : 'The first hand is on its way';
  $('sheet').setAttribute('aria-label', $('tally').textContent);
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
  put($('myBalance'), me ? `${innerWidth < 640 ? sol(me.balance).replace(/(\.\d\d)\d+$/, '$1') : sol(me.balance)}` : '0');
  $('seat').setAttribute('aria-label', me ? `${me.name}, ${sol(me.balance)} practice SOL. Open your seat` : 'Your seat');
  dock();
}

function onShout({ id, name, bot, side, text }) {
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
for (const [side, s] of Object.entries(SIDES)) $(`bet${s}`).addEventListener('click', () => $(`bet${s}`).getAttribute('aria-disabled') === 'true' || act('bet', { side, amount: stakeNow(), round: t.no }));
// Holding Enter down must not bet again and again.
for (const s of ['P', 'B']) $(`bet${s}`).addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });
for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => { $(b.dataset.open).showModal(); if (b.dataset.open === 'scoreBox' && t) road(); };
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
const TABS = ['Chat', 'Bets', 'Top'];
function tab(name, focus) {
  for (const n of TABS) {
    const on = n === name;
    $(`tab${n}`).setAttribute('aria-selected', on); $(`tab${n}`).tabIndex = on ? 0 : -1; $(`pane${n}`).hidden = !on;
    if (on && focus) $(`tab${n}`).focus();
  }
  if (name === 'Chat') $('log').scrollTop = $('log').scrollHeight;
}
TABS.forEach((n, i) => {
  $(`tab${n}`).onclick = () => tab(n);
  $(`tab${n}`).onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: 2 }[e.key]; if (d) tab(TABS[(i + d) % 3], true); };
});
const feed = (open) => { document.body.classList.toggle('feedOpen', open); $('feedBtn').setAttribute('aria-expanded', open); if (open) $('log').scrollTop = $('log').scrollHeight; };
$('feedBtn').onclick = () => feed(!document.body.classList.contains('feedOpen'));
$('arena').addEventListener('pointerdown', () => feed(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape') feed(false); });
$('theme').onclick = () => {
  const root = document.documentElement, now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.dataset.theme = now === 'dark' ? 'light' : 'dark';
  store.set('clash.theme', root.dataset.theme);
};
new MutationObserver(() => board.colour()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => board.colour());
$('reload').onclick = () => location.reload();
addEventListener('pointerdown', wake); addEventListener('keydown', wake);
const sound = (v) => { setSound(v); $('sound').setAttribute('aria-pressed', v); $('soundText').textContent = v ? 'Sound on' : 'Sound off'; store.set('clash.sound', v ? '1' : '0'); };
sound(store.get('clash.sound') !== '0');
$('sound').onclick = () => sound($('sound').getAttribute('aria-pressed') !== 'true');

function mix() {
  const p = Number($('mix').value), pools = { player: p * SOL, banker: (100 - p) * SOL };
  $('mixP').style.flexGrow = p; $('mixB').style.flexGrow = 100 - p;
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
  if (practice) return;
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
  const typed = $('checkNo').value.trim(), no = typed ? Number(typed) : (t?.history.at(-1)?.no ?? 0);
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
let wait;
addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (t) road(); }, 150); });
setInterval(frame, 100);
source.start({
  me: onMe, shout: onShout,
  stop: (why) => { halted = why; lost = true; $('reload').hidden = false; if (t) frame(); else { put($('call'), 'Stopped'); put($('big'), 'Stopped'); put($('mine'), why); } },
  lost: (why) => {
    lost = true; frame();
    if (!t) for (const n of ['call', 'big']) put($(n), 'Can’t reach the table');
    if (why) { flash = { text: why, until: Date.now() + 60_000 }; if (t) dock(); else $('mine').textContent = why; }
  },
  table: (v) => {
    onTable(v);
    if (!checked && v.phase === 'result' && v.hand) check();
    $('fairNote').textContent = practice ? 'At this practice table the second number is made by this page.' : v.source?.startsWith('Solana') ? 'At this table the second number is the hash of a Solana block. The table announces which one before it is final, and you can look it up.' : 'At this table the second number is made by the server, so you still trust whoever runs it. The owner can switch it to Solana blocks.';
  },
});
