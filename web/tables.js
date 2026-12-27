// Two ways to reach a table, with the same three calls: start(on), act(name, data), round(no).
import { REFILL_BELOW, RuleError, SOL, START, Table } from './core/table.js';
import { BOT_NAMES, Bots } from './core/bots.js';
import { cleanName, NAME_RULE } from './core/names.js';

export const SHOUTS = ['Charge!', 'Hold the line', 'So close', 'Good hand', 'Ouch', 'Again'];

/** The real thing: everyone at the same address plays at the same table. */
export function liveTable() {
  let on, stream, seat = null, satAt = -Infinity, fails = 0, sitting = null;
  const call = async (url, options) => {
    const res = await fetch(url, options).catch(() => { throw new Error('Can’t reach the table. Check your connection.'); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error ?? 'That didn’t work. Try again.'), { status: res.status });
    return data;
  };
  const post = (name, data = {}) => call(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  // Waits longer after each failure, from 2 seconds up to a minute, and not everyone at the same moment.
  const pause = () => new Promise((r) => setTimeout(r, Math.min(60_000, 2000 * 2 ** fails++) * (0.7 + Math.random() * 0.6)));
  /** Gets a seat, or keeps the one you have, and then follows the table. */
  // One tab at a time, or two new tabs would each get a seat of their own.
  const alone = async (work) => {
    let started = false;
    const once = () => { started = true; return work(); };
    if (!navigator.locks) return once();
    // Chrome refuses locks when cookies are blocked. Then go on without one.
    return navigator.locks.request('clash-seat', once).catch((e) => { if (started) throw e; return once(); });
  };
  const sit = () => (sitting ??= (async () => {
    for (;;) try { on.me(await alone(() => post('sit'))); satAt = performance.now(); break; } catch (e) { on.lost(e.message); await pause(); }
    sitting = null;
    listen();
  })());
  const listen = () => {
    stream?.close();
    const mine = (stream = new EventSource('/api/live'));
    mine.addEventListener('table', (e) => { fails = 0; on.table(JSON.parse(e.data)); });
    mine.addEventListener('me', (e) => { const me = JSON.parse(e.data); if (me) { seat = me.id; on.me(me); } else {
        mine.close();
        // Just sat down, and already a stranger again: the cookie did not stick.
        if (performance.now() - satAt < 10_000) on.stop('Your browser is blocking cookies for this page, so it can’t keep your seat. Allow them, then reload.');
        else sit();
      }
    });
    mine.addEventListener('shout', (e) => on.shout(JSON.parse(e.data)));
    mine.addEventListener('closed', () => { mine.close(); on.stop('You opened the table in many tabs, so this one stopped.'); });
    mine.onerror = async () => {
      on.lost();
      // The browser tries again by itself, unless the server refused.
      if (mine.readyState === EventSource.CLOSED && stream === mine) { await pause(); if (stream === mine) sit(); }
    };
  };
  return {
    start(handlers) { on = handlers; return sit(); },
    async act(name, data) {
      try {
        const me = await post(name, data);
        if (name === 'leave') { stream?.close(); await sit(); return null; }
        if (me?.id) on.me(me);
        // Another tab changed who is sitting here: follow the new seat.
        if (me?.id && me.id !== seat) listen();
        return me;
      } catch (e) { if (e.status === 401 && !name.startsWith('wallet')) sit(); throw e; }
    },
    round: (no) => call(`/api/round/${no}`),
  };
}

/** Practice: the same table code runs in this page, against bots. Nobody else is here. */
export function practiceTable() {
  const KEY = 'clash.practice.sol';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* no storage: start fresh */ }
  const money = (v, or) => (Number.isSafeInteger(v) && v >= 0 ? v : or);
  const me = { id: 'you', name: cleanName(saved.name) ?? 'You', balance: money(saved.balance, START), profit: Number.isSafeInteger(saved.profit) ? saved.profit : 0, hands: money(saved.hands, 0) };
  const people = new Map([[me.id, me], ...BOT_NAMES.map((name, i) => [`bot${i}`, { id: `bot${i}`, name, balance: START * 5, profit: 0, hands: 0, bot: true }])]);
  const records = new Map();
  const random = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let on, table, queued = false;
  // A bet still on the table counts as yours if the page closes in the middle of a hand.
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ name: me.name, balance: me.balance + (table.phase !== 'result' ? (table.bets.get('you')?.amount ?? 0) : 0), profit: me.profit, hands: me.hands })); } catch { /* fine */ } };
  const view = () => { const b = table.bets.get('you'); return { ...me, at: performance.now(), round: table.no, bet: b ? { side: b.side, amount: b.amount } : null }; };
  const push = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const best = [...people.values()].filter((p) => p.hands).sort((a, b) => b.profit - a.profit).slice(0, 8);
      on.table({ ...table.view(), best, times: table.times }); on.me(view()); save();
    });
  };
  return {
    async start(handlers) {
      on = handlers;
      table = new Table({
        now: () => Math.round(performance.timeOrigin + performance.now()),
        accounts: { get: (id) => people.get(id) ?? null, move: (id, cents) => { people.get(id).balance += cents; } },
        entropy: async (_no, announce) => { announce('this page'); return { text: `local:${random(32)}`, label: 'this page' }; },
        newSeed: () => random(32), onChange: push,
        onRound: (r) => {
          const got = new Map(r.payouts.map((p) => [p.id, p.amount]));
          for (const b of r.bets) {
            const p = people.get(b.id), back = got.get(b.id) ?? 0;
            p.balance += back;
            if (r.kind === 'win' || r.kind === 'tie') { p.profit += back - b.amount; p.hands++; }
            if (p.bot && p.balance < 10 * SOL) p.balance = START * 5;
          }
          records.set(r.no, structuredClone(r));
          records.delete(r.no - 200);
        },
      });
      const bots = new Bots(table, BOT_NAMES.map((_, i) => `bot${i}`));
      setInterval(() => {
        bots.tick(); table.tick();
        if (Math.random() < 0.004 && table.bets.size) {
          const them = [...table.bets.values()].filter((b) => b.bot), b = them[Math.floor(Math.random() * them.length)];
          if (b) on.shout({ id: b.id, bot: true, name: b.name, side: b.side, text: SHOUTS[Math.floor(Math.random() * SHOUTS.length)] });
        }
      }, 60);
      push();
    },
    async act(name, data) {
      if (name === 'bet') { if (data.round !== table.no) throw new RuleError('That hand is over. Bet on the next one.'); table.bet('you', data.side, data.amount); }
      if (name === 'refill') {
        if (table.bets.has('you') && table.phase !== 'result') throw new RuleError('Wait until this hand is over.');
        if (me.balance >= REFILL_BELOW) throw new RuleError('You can refill once you have less than 0.1 SOL.');
        me.balance = START;
      }
      if (name === 'name') {
        const clean = cleanName(data.name);
        if (!clean) throw new RuleError(NAME_RULE);
        me.name = clean;
      }
      if (name === 'shout') on.shout({ id: 'you', name: me.name, side: table.bets.get('you')?.side ?? null, text: SHOUTS[data.shout] });
      else push();
      return view();
    },
    async round(no) { const r = records.get(no); if (!r) throw new Error('That hand is not finished, or it was played before you opened this page.'); return r; },
  };
}
