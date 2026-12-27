import { RANKS, SUITS, handTotal } from './core/baccarat.js';
import { mulDiv, multiplier, winOf } from './core/money.js';
import { checkRound, dealTimes, MAX_BET, REFILL_BELOW, SOL } from './core/table.js';
import { liveTable, practiceTable, SHOUTS } from './tables.js';
import { drawRoads } from './roads.js';
import { play, setSound, wake } from './sound.js';
import { signInWith, walletsHere } from './wallet.js';

const $ = (id) => document.getElementById(id);
const practice = document.body.dataset.mode === 'practice';
const source = practice ? practiceTable() : liveTable();
/** Lamports as SOL, four decimals at most and never rounded up. */
const sol = (n) => (Math.floor(n / (SOL / 10_000)) / 10_000).toLocaleString('en-US', { maximumFractionDigits: 4 });
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const SIDES = { player: 'P', banker: 'B' }, NAMES = { player: 'Player', banker: 'Banker' };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } } };

let t = null, me = null, skew = Infinity, lost = false, halted = '', flash = null, shown = '', roads = '';
const SIZES = [[0.1, '#5a5678'], [0.2, '#0b7a4d'], [0.5, '#8a4b14'], [1, '#3b3590'], [5, '#7a2a86']];
let size = SIZES.some(([n]) => n === Number(store.get('clash.size'))) ? Number(store.get('clash.size')) : 0.2;
const stakeNow = () => Math.round(size * SOL);
/** Your bet on the hand on screen, and never one from an older hand. */
const myBet = () => (me?.bet && t && me.round === t.no ? me.bet : null);
const put = (n, text) => { if (n.textContent !== text) n.textContent = text; };
const clock = () => Date.now() - (skew === Infinity ? 0 : skew);

/* --- what never changes ------------------------------------------------------- */
$('chips').append(...SIZES.map(([n, c]) => {
  const l = el('label'), i = el('input'), s = el('span', '', n);
  Object.assign(i, { type: 'radio', name: 'chip', id: `chip${String(n).replace('.', '-')}`, value: n, checked: n === size });
  i.setAttribute('aria-label', `${n} SOL`); s.style.setProperty('--c', c);
  i.addEventListener('change', () => { size = n; store.set('clash.size', n); dock(); });
  l.append(i, s); return l;
}));
$('shouts').append(...SHOUTS.map((s, i) => { const b = el('button', '', s); b.type = 'button'; b.onclick = () => act('shout', { shout: i }); return b; }));
$('modeNote').textContent = practice
  ? 'This is the practice table: it runs in your browser and everyone else here is a bot. On the full version, real people share one table.'
  : 'Anyone who opens this address plays at the same table. Players marked “bot” are run by the table.';

/* --- drawing the table ---------------------------------------------------------- */
function card(c, third) {
  const n = el('div', `card${third ? ' third' : ''}`), back = el('i', 'back'), face = el('i', `face${c.suit % 2 ? ' hot' : ''}`);
  back.innerHTML = '<svg><use href="#horns"/></svg>';
  face.innerHTML = `${RANKS[c.rank]}<svg><use href="#${SUITS[c.suit]}"/></svg>`;
  n.append(back, face);
  n.setAttribute('role', 'img'); n.setAttribute('aria-label', 'Card face down');
  return n;
}

/** Called ten times a second. Everything here follows from the last message and the clock. */
function frame() {
  if (!t) return;
  const now = clock(), left = Math.max(0, t.endsAt - now);
  const betting = t.phase === 'bet' && left > 0;
  $('clock').textContent = t.phase === 'bet' ? Math.ceil(left / 1000) : t.phase === 'result' ? Math.ceil(left / 1000) : '';
  $('puck').style.setProperty('--left', t.phase === 'bet' || t.phase === 'result' ? left / Math.max(1, t.endsAt - t.startedAt) : 0);
  $('puck').classList.toggle('hot', betting && left < 5000);

  const key = `${t.no}:${t.hand ? 1 : 0}`;
  if (shown !== key) {
    shown = key;
    for (const s of Object.values(SIDES)) $(`cards${s}`).replaceChildren(...(t.hand ? [] : [el('div', 'spot'), el('div', 'spot')]));
  }
  if (t.hand) {
    const when = dealTimes(t.hand, t.times), at = t.phase === 'result' ? Infinity : now - t.startedAt;
    for (const [side, s] of Object.entries(SIDES)) {
      const box = $(`cards${s}`), cards = t.hand[side];
      let up = 0;
      cards.forEach((c, i) => {
        if (at < when[side][i] - 350) return;
        let n = box.querySelectorAll('.card')[i];
        if (!n) { n = card(c, i === 2); if (!box.querySelector('.total')) box.append(el('b', 'total', '')); box.append(n); }
        if (at < when[side][i]) return;
        up++;
        if (!n.classList.contains('up')) { n.offsetWidth; n.classList.add('up'); n.setAttribute('aria-label', `${RANKS[c.rank]} of ${SUITS[c.suit]}`); play('card'); }
      });
      const total = box.querySelector('.total');
      if (total && up) total.textContent = handTotal(cards.slice(0, up));
    }
  }
  put($('call'), halted ? 'Stopped' : lost ? 'Reconnecting' : t.phase === 'bet' ? 'Place your bets' : t.phase === 'lock' ? 'No more bets' : t.phase === 'deal' ? `Hand ${t.no}` : resultText());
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
    b.setAttribute('aria-disabled', !open || !me || Boolean(other) || full || me.balance < stakeNow());
    put(b.firstChild, mine ? `+${size} SOL on ${NAMES[side]}` : `${size} SOL on ${NAMES[side]}`);
    const m = mine ? multiplier(t.pools, side) : multiplier(t.pools, side, stakeNow());
    put(b.lastChild, other ? `You picked ${NAMES[bet.side]}` : m ? `Pays ${m.toFixed(2)}× now` : 'Nobody on the other side yet');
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
  } else if (me.balance < REFILL_BELOW) text = 'You’re out of practice SOL. Press your balance to refill, free.';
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
  return list.slice(0, 10).map((b) => {
    const li = el('li'), n = el('span', 'n', b.name);
    if (b.bot) n.append(' ', el('small', '', 'bot'));
    if (b.id === me?.id) n.append(' ', el('small', '', 'you'));
    li.append(n, el('span', b.side, NAMES[b.side]), el('span', '', sol(b.amount)));
    return li;
  });
}

function crowd(box, list, count) {
  const max = innerWidth < 640 ? 4 : 9, seen = new Map([...box.querySelectorAll('[data-id]')].map((n) => [n.dataset.id, n]));
  const pick = [...list].sort((a, b) => (b.id === me?.id) - (a.id === me?.id)).slice(0, max), keep = new Set(pick.map((b) => b.id));
  // Chips already on the table stay where they are, so only a new one drops in.
  for (const [id, n] of seen) if (!keep.has(id)) n.remove();
  box.querySelector('.more')?.remove();
  for (const b of pick) {
    if (seen.has(b.id)) continue;
    const n = el('i', b.id === me?.id ? 'you' : '', [...b.name][0].toUpperCase());
    n.dataset.id = b.id;
    if (b.id === me?.id) box.prepend(n); else box.append(n);
  }
  if (count > max) box.append(el('i', 'more', `+${count - max}`));
}

function onTable(next) {
  if (lost) flash = null;
  const before = t, gap = Date.now() - next.now;
  lost = false;
  // The smallest delay is the truest. A big change means that one of the clocks was moved.
  skew = Math.abs(gap - skew) > 2000 ? gap : Math.min(skew, gap);
  t = next;
  note();
  const a = $('arena'), total = t.pools.player + t.pools.banker;
  let share = total ? (t.pools.player / total) * 100 : 50;
  if (t.phase === 'result' && t.outcome.kind !== 'cancelled') share = { player: 60, banker: 40, tie: 50 }[t.hand.winner];
  const edge = innerWidth < 640 ? 43 : innerWidth <= 1260 ? 40 : 38;
  a.style.setProperty('--share', Math.min(100 - edge, Math.max(edge, share)));
  a.dataset.phase = t.phase;
  if (t.phase === 'result' && t.hand) a.dataset.win = t.hand.winner; else delete a.dataset.win;
  for (const [side, s] of Object.entries(SIDES)) {
    $(`pool${s}`).textContent = `${sol(t.pools[side])} SOL`;
    $(`count${s}`).textContent = t.counts[side] ? `from ${t.counts[side]} ${t.counts[side] === 1 ? 'player' : 'players'}` : 'no bets yet';
    crowd($(`crowd${s}`), t.bets.filter((b) => b.side === side), t.counts[side]);
  }
  $('people').replaceChildren(...people(t.bets));
  $('best').replaceChildren(...(t.best.some((p) => p.profit > 0) ? t.best.filter((p) => p.profit > 0).map((p) => {
    const li = el('li'), n = el('span', 'n', p.name);
    if (p.bot) n.append(' ', el('small', '', 'bot'));
    if (p.id === me?.id) n.append(' ', el('small', '', 'you'));
    li.append(n, el('small', '', `${p.hands} ${p.hands === 1 ? 'hand' : 'hands'}`), el('span', '', `+${sol(p.profit)}`));
    return li;
  }) : [el('li', 'none', 'Win a hand and you’re on this list.')]));
  $('pot').textContent = sol(t.pot);
  const id = `${t.history.at(-1)?.no}:${t.history.length}`;
  if (roads !== id) { roads = id; road(); }
  if (before && before.phase !== 'result' && t.phase === 'result') {
    if (t.outcome.kind !== 'cancelled') play('clash');
    if (t.outcome.kind === 'win' && myBet()?.side === t.outcome.winner) play('win');
  }
  if (before && t.counts.player + t.counts.banker > before.counts.player + before.counts.banker) play('chip');
  frame();
}

function road() {
  drawRoads($('sheet'), t.history);
  const n = { player: 0, banker: 0, tie: 0 };
  for (const h of t.history) n[h.winner]++;
  $('tally').textContent = t.history.length ? `Last ${t.history.length}: Player ${n.player}, Banker ${n.banker}, Tie ${n.tie}` : 'The first hand is on its way';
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
  put($('myName'), me ? me.name : 'Taking a seat');
  put($('myBalance'), me ? `${innerWidth < 640 ? sol(me.balance).replace(/(\.\d\d)\d+$/, '$1') : sol(me.balance)} SOL` : '');
  $('seat').setAttribute('aria-label', me ? `${me.name}, ${sol(me.balance)} practice SOL. Open your seat` : 'Your seat');
  dock();
}

function onShout({ name, bot, side, text }) {
  const b = el('div', `bubble ${side ?? 'none'}`, `${name}${bot ? ' (bot)' : ''}: ${text}`);
  $('arena').querySelectorAll(`.bubble.${side ?? 'none'}`).forEach((n) => n.remove());
  $('arena').append(b);
  setTimeout(() => b.remove(), 2800);
}

/* --- what you do ------------------------------------------------------------------ */
async function act(name, data) {
  try { flash = null; return await source.act(name, data); }
  catch (e) { flash = { text: e.message, until: Date.now() + 3500 }; dock(); return null; }
}
for (const [side, s] of Object.entries(SIDES)) $(`bet${s}`).addEventListener('click', () => $(`bet${s}`).getAttribute('aria-disabled') === 'true' || act('bet', { side, amount: stakeNow(), round: t.no }));
// Holding Enter down must not bet again and again.
for (const s of ['P', 'B']) $(`bet${s}`).addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });
$('reload').onclick = () => location.reload();
addEventListener('pointerdown', wake); addEventListener('keydown', wake);
const sound = (v) => { setSound(v); $('sound').setAttribute('aria-pressed', v); $('soundText').textContent = v ? 'Sound on' : 'Sound off'; store.set('clash.sound', v ? '1' : '0'); };
sound(store.get('clash.sound') !== '0');
$('sound').onclick = () => sound($('sound').getAttribute('aria-pressed') !== 'true');

function mix() {
  const p = Number($('mix').value), pools = { player: p * SOL, banker: (100 - p) * SOL };
  $('mixP').style.flexGrow = p; $('mixB').style.flexGrow = 100 - p;
  $('mixOut').textContent = `1 SOL on Player brings back ${multiplier(pools, 'player').toFixed(2)}. 1 SOL on Banker brings back ${multiplier(pools, 'banker').toFixed(2)}.`;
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
$('seatClose').onclick = () => box.close();
const outside = (e) => { const r = box.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let downOutside = false;
box.addEventListener('pointerdown', (e) => { downOutside = outside(e); });
box.addEventListener('click', (e) => { if (e.target === box && downOutside && outside(e)) box.close(); });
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

let wait;
addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (t) { road(); onTable(t); } }, 150); });
setInterval(frame, 100);
source.start({
  me: onMe, shout: onShout,
  stop: (why) => { halted = why; lost = true; $('reload').hidden = false; if (t) frame(); else { put($('call'), 'Stopped'); put($('mine'), why); } },
  lost: (why) => {
    lost = true; frame();
    if (!t) $('call').textContent = 'Can’t reach the table';
    if (why) { flash = { text: why, until: Date.now() + 60_000 }; if (t) dock(); else $('mine').textContent = why; }
  },
  table: (v) => {
    onTable(v);
    if (!checked && v.phase === 'result' && v.hand) check();
    $('fairNote').textContent = practice ? 'At this practice table the second number is made by this page.' : v.source?.startsWith('Solana') ? 'At this table the second number is the hash of a Solana block. The table announces which one before it is final, and you can look it up.' : 'At this table the second number is made by the server, so you still trust whoever runs it. The owner can switch it to Solana blocks.';
  },
});
