// The page's line to the table on the server: start(on), act(name, data), round(no).
// Shouts from real baccarat rooms: "ding" asks for a picture card, "chui" blows a spot away.
export const SHOUTS = ['gm', 'lfg', 'Ding!', 'Chui!', 'So close', 'gg'];

/** After the first message the server sends only what changed. `more` holds bets that are new or grew. */
export function withChange(state, { more, ...next }) {
  const t = { ...state, ...next };
  if (more) t.bets = [...new Map([...t.bets, ...more].map((b) => [b.id, b])).values()].sort((a, b) => b.amount - a.amount).slice(0, 60);
  return t;
}

/** Everyone at the same address plays at the same table. */
export function liveTable() {
  let on, stream, seat = null, strangers = 0, fails = 0, sitting = null, heard = 0, state = null, last = null, build = null, old = false, posting = 0;
  const call = async (url, options) => {
    const res = await fetch(url, options).catch(() => { throw new Error('Can’t reach the table. Check your connection.'); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error ?? 'That didn’t work. Try again.'), { status: res.status });
    return data;
  };
  const post = (name, data = {}) => { posting++; return call(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).finally(() => { posting--; }); };
  const mine = (me) => { last = me; on.me(me); };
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
    for (;;) try { mine(await alone(() => post('sit'))); break; } catch (e) { on.lost(e.message); await pause(); }
    sitting = null;
    listen();
  })());
  /** The versions this tab already loaded itself again for. Each one counts once, so it can't go in circles. */
  const seen = () => { try { return (sessionStorage.getItem('clash.builds') ?? '').split(' ').filter(Boolean); } catch { return []; } };
  const isOld = (now) => { build ??= now; return Boolean(now) && now !== build && !seen().includes(now); };
  /** Loads the new version after a deploy, but not in a hand you play, and not while a window is open. */
  const renew = () => {
    if (!old || posting || document.querySelector('dialog[open]')) return;
    if (state.phase !== 'result' && (state.phase !== 'bet' || (last?.bet && last.round === state.no))) return;
    old = false;
    try { sessionStorage.setItem('clash.builds', [...seen(), state.build].slice(-20).join(' ')); } catch { return; } // it could not remember
    location.reload();
  };
  const listen = () => {
    stream?.close();
    const line = (stream = new EventSource('/api/live'));
    state = null;
    heard = Date.now();
    for (const kind of ['table', 'change']) line.addEventListener(kind, () => { heard = Date.now(); });
    line.addEventListener('table', (e) => { fails = 0; state = JSON.parse(e.data); old = isOld(state.build); on.table(state); });
    line.addEventListener('change', (e) => { if (state) { on.table((state = withChange(state, JSON.parse(e.data)))); renew(); } });
    line.addEventListener('me', (e) => { const me = JSON.parse(e.data); if (me) { seat = me.id; strangers = 0; mine(me); renew(); } else {
        line.close(); stream = null;
        // Sat down, and a stranger again, three times in a row: the cookie does not stick.
        if (++strangers > 3) on.stop('Your browser is blocking cookies for this page, so it can’t keep your seat. Allow them, then reload.');
        else sit();
      }
    });
    line.addEventListener('shout', (e) => on.shout(JSON.parse(e.data)));
    line.addEventListener('closed', () => { line.close(); stream = null; on.stop('You opened the table in many tabs, so this one stopped.'); });
    line.onerror = async () => {
      on.lost();
      // The browser tries again by itself, unless the server refused.
      if (line.readyState === EventSource.CLOSED && stream === line) { await pause(); if (stream === line) sit(); }
    };
  };
  // A phone that slept or changed networks can be left with a line that looks open and is dead. Then
  // the next step of the hand never comes, or nothing at all, though the table speaks every 10 seconds.
  // If the server itself said that the hand is late, the line is fine and the table is slow.
  const watch = () => {
    if (!stream || sitting) return;
    const quiet = Date.now() - heard, due = state ? state.endsAt + 4000 + (state.phase === 'lock' ? state.times.drawTimeout : 0) : Infinity;
    if (quiet > 25_000 || (state?.now <= due && state.now + quiet > due)) { on.lost(); listen(); }
  };
  return {
    start(handlers) { on = handlers; setInterval(watch, 1000); document.addEventListener('visibilitychange', watch); return sit(); },
    async act(name, data) {
      try {
        const me = await post(name, data);
        if (name === 'leave') { stream?.close(); await sit(); return null; }
        if (me?.id) mine(me);
        // Another tab changed who is sitting here: follow the new seat.
        if (me?.id && me.id !== seat) listen();
        return me;
      } catch (e) { if (e.status === 401 && !name.startsWith('wallet')) sit(); throw e; }
    },
    round: (no) => call(`/api/round/${no}`),
  };
}
