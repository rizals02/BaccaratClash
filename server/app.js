// The HTTP side: the page, a live stream of the table, and the few things a player can do.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt } from 'node:crypto';
import { REFILL_BELOW, RuleError, SOL, START, Table, TIMES } from '../web/core/table.js';
import { BOT_NAMES, Bots } from '../web/core/bots.js';
import { cleanName, NAME_RULE } from '../web/core/names.js';
import { Store } from './store.js';
import { Challenges, walletKey } from './wallet.js';
import { localEntropy, solanaEntropy } from './entropy.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
export const SHOUTS = ['gm', 'lfg', 'Charge!', 'So close', 'Ouch', 'gg'];
const GUESTS = ['Red Panda', 'Night Owl', 'Gecko', 'Hornbill', 'Mantis', 'Koi', 'Civet', 'Lynx', 'Heron', 'Otter'];

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Allows `max` calls per `ms` for each key. */
class Limit {
  constructor(max, ms) { Object.assign(this, { max, ms, seen: new Map() }); }
  sweep() { const now = Date.now(); for (const [k, v] of this.seen) if (v.until <= now) this.seen.delete(k); }
  hit(key) {
    const now = Date.now();
    let e = this.seen.get(key);
    if (!e || e.until <= now) this.seen.set(key, (e = { n: 0, until: now + this.ms }));
    if (++e.n > this.max) throw new Refused(429, 'That was a bit fast. Wait a moment and try again.');
  }
}

export function createApp(config, { times = TIMES, entropy, log = console, onFatal = () => {} } = {}) {
  const store = new Store(config.database, { keepHands: config.keepHands });
  const botIds = BOT_NAMES.slice(0, config.bots).map((name, i) => {
    const id = `bot${i}`;
    if (!store.get(id)) store.addAccount({ id, name, bot: true });
    return id;
  });
  const streams = new Set();
  let dirty = null, closing = false;
  /** New at every start, so that pages can tell a restart from a late message. */
  const run = randomBytes(6).toString('hex');

  const table = new Table({
    accounts: { get: (id) => store.get(id), move: (id, cents) => store.placeBet(id, -cents) },
    entropy: entropy ?? (config.entropy === 'solana' ? solanaEntropy(config.rpcUrl) : localEntropy),
    newSeed: () => randomBytes(32).toString('hex'), times, run,
    // Never goes backwards, whatever happens to the computer's clock.
    now: () => Math.round(performance.timeOrigin + performance.now()), ...store.resume(),
    onRound: (record) => {
      store.closeRound(record);
      for (const id of botIds) if (store.get(id).balance < 6 * SOL) store.q.refill.run(START, id);
    },
    onDrawError: (e, no) => log.error(`Hand ${no} is cancelled, no random number: ${e.message}`),
    onChange: (what) => { if (what === 'bet') soon(); else setImmediate(push); },
  });
  const bots = new Bots(table, botIds);

  const online = () => new Set([...streams].map((s) => s.account ?? s)).size;
  const meOf = (id) => {
    const a = id && store.get(id);
    if (!a) return null;
    const bet = table.bets.get(id);
    return { id: a.id, run, at: performance.timeOrigin + performance.now(), round: table.no, name: a.name, wallet: a.wallet, balance: a.balance, profit: a.profit, hands: a.hands, bet: bet ? { side: bet.side, amount: bet.amount } : null };
  };
  let best = store.q.best.all();
  const send = (s, event, json) => s.res.write(`event: ${event}\ndata: ${json}\n\n`);
  const tableJson = () => JSON.stringify({ ...table.view(), run, online: online(), best, times: table.times });
  /** The whole state every time. Someone on a slow line skips what they missed and then gets the newest. */
  const update = (s, json) => {
    if (s.res.writableNeedDrain) { s.stale = true; return; }
    s.stale = false;
    send(s, 'table', json);
    send(s, 'me', JSON.stringify(meOf(s.account)));
  };
  const soon = () => { if (!closing) dirty ??= setTimeout(push, 120); };
  /** Ends a stream for good. It must leave the list at once: writing to an ended stream is an error. */
  const drop = (s) => {
    streams.delete(s);
    s.res.end();
    // A frozen tab never reads the goodbye, so don't wait for it forever.
    setTimeout(() => s.res.destroy(), 5000).unref();
  };
  function push() {
    if (closing) return;
    clearTimeout(dirty); dirty = null;
    if (table.phase === 'result') best = store.q.best.all();
    const json = tableJson();
    for (const s of streams) update(s, json);
  }

  let stopped = false;
  const timer = setInterval(() => {
    // A failed save must stop the table. Going on would pay out hands that were never recorded.
    try { bots.tick(); table.tick(); } catch (e) { clearInterval(timer); stopped = true; log.error('The table stopped:', e); onFatal(e); }
  }, 50);
  const beat = setInterval(push, 10_000);

  // Many honest people can share one address (a phone network, an office), so what a seated player
  // does is counted per player. Only what a stranger can do is counted per address.
  const limits = {
    player: new Limit(240, 60_000), shout: new Limit(6, 15_000), rename: new Limit(10, 60_000),
    stranger: new Limit(600, 60_000), seat: new Limit(300, 3_600_000), sign: new Limit(60, 60_000), connect: new Limit(900, 60_000), read: new Limit(1200, 60_000),
  };
  const sweeper = setInterval(() => { for (const l of Object.values(limits)) l.sweep(); }, 60_000);
  const challenges = new Challenges(config.origin);
  const secure = config.origin.startsWith('https:');
  const cookieName = secure ? '__Host-clash' : 'clash';

  const addressOf = (req) => {
    const ip = (config.addressHeader && String(req.headers[config.addressHeader] ?? '').split(',').pop().trim()) || req.socket.remoteAddress || '';
    if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip;
    // One IPv6 customer has a whole /64, so count that as one address.
    const [head, tail] = ip.split('::'), parts = head.split(':');
    if (tail !== undefined) while (parts.length < 8 - (tail ? tail.split(':').length : 0)) parts.push('0');
    return parts.slice(0, 4).join(':');
  };
  const tokenOf = (req) => (req.headers.cookie ?? '').split(/; */).find((c) => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const setSession = (res, token) => res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 2_592_000 : 0}${secure ? '; Secure' : ''}`);
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  async function body(req) {
    // Browsers cannot send JSON to another site without asking first, so this blocks forged posts.
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refused(415, 'Send JSON.');
    const { origin, host } = req.headers;
    if (origin && origin !== config.origin && (!URL.canParse(origin) || new URL(origin).host !== host)) throw new Refused(403, 'Not from this site.');
    const parts = [];
    let size = 0;
    for await (const part of req) { if ((size += part.length) > 2000) throw new Refused(413, 'Too much data.'); parts.push(part); }
    try { const v = JSON.parse(Buffer.concat(parts).toString() || '{}'); if (v && typeof v === 'object') return v; } catch { /* below */ }
    throw new Refused(400, 'That is not valid JSON.');
  }

  const posts = {
    '/api/sit': (req, res, _in, id) => {
      if (id) { const token = tokenOf(req); store.renew(token); setSession(res, token); return meOf(id); }
      limits.seat.hit(addressOf(req));
      let name;
      do name = `${GUESTS[randomInt(GUESTS.length)]} ${randomInt(1000, 100_000)}`; while (store.nameTaken(name));
      const a = store.addAccount({ name });
      setSession(res, store.newSession(a.id));
      return meOf(a.id);
    },
    '/api/bet': (_req, _res, { side, amount, round }, id) => {
      if (round !== table.no) throw new RuleError('That hand is over. Bet on the next one.');
      table.bet(id, side, amount);
      return meOf(id);
    },
    '/api/refill': (_req, _res, _in, id) => {
      if (table.bets.has(id) && table.phase !== 'result') throw new RuleError('Wait until this hand is over.');
      if (store.get(id).balance >= REFILL_BELOW) throw new RuleError('You can refill once you have less than 0.1 SOL.');
      store.q.refill.run(START, id);
      return meOf(id);
    },
    '/api/name': (_req, _res, { name }, id) => {
      const clean = cleanName(name);
      if (!clean) throw new RuleError(NAME_RULE);
      limits.rename.hit(id);
      if (!store.rename(id, clean)) throw new RuleError('Someone at this table already has that name.');
      return meOf(id);
    },
    '/api/shout': (_req, _res, { shout }, id) => {
      if (!Number.isInteger(shout) || !SHOUTS[shout]) throw new Refused(400, 'Unknown shout.');
      limits.shout.hit(id);
      const text = JSON.stringify({ id, name: store.get(id).name, side: table.bets.get(id)?.side ?? null, text: SHOUTS[shout] });
      for (const s of streams) if (!s.res.writableNeedDrain) send(s, 'shout', text);
      return {};
    },
    '/api/wallet/start': (req, _res, { wallet }) => {
      limits.sign.hit(addressOf(req));
      if (!walletKey(wallet)) throw new Refused(400, 'That is not a Solana wallet address.');
      return challenges.issue(wallet);
    },
    '/api/wallet/finish': (req, res, { wallet, nonce, signature }) => {
      limits.sign.hit(addressOf(req));
      if (!challenges.take(nonce, wallet, signature)) throw new Refused(401, 'The signature did not check out. Try again.');
      const id = store.q.byWallet.get(wallet)?.id ?? store.addAccount({ name: walletName(wallet), wallet }).id;
      dropSession(tokenOf(req));
      setSession(res, store.newSession(id));
      return meOf(id);
    },
    '/api/leave': (req, res) => {
      dropSession(tokenOf(req));
      setSession(res, '');
      return {};
    },
  };
  function walletName(w) {
    // Two wallets can look alike when shortened. Then show more of the address.
    for (let n = 4; ; n++) { const name = `${w.slice(0, n)}…${w.slice(-4)}`; if (!store.nameTaken(name)) return name; }
  }
  /** Other tabs of this browser reconnect by themselves, and then get the seat it has now. */
  function dropSession(token) {
    if (!token) return;
    store.endSession(token);
    for (const s of streams) if (s.token === token) drop(s);
  }
  const needsSeat = new Set(['/api/bet', '/api/refill', '/api/name', '/api/shout']);

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (req.method === 'POST') {
      const run = Object.hasOwn(posts, url.pathname) && posts[url.pathname];
      if (!run) throw new Refused(404, 'Nothing here.');
      const id = store.accountOf(tokenOf(req));
      if (id) limits.player.hit(id); else limits.stranger.hit(addressOf(req));
      const input = await body(req);
      if (!id && needsSeat.has(url.pathname)) throw new Refused(401, 'Sit down at the table first.');
      return json(res, 200, run(req, res, input, id));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refused(405, 'Not allowed.');
    if (url.pathname === '/api/health') return json(res, stopped ? 500 : 200, { ok: !stopped, round: table.no, online: online() });
    if (url.pathname === '/api/live') {
      const from = addressOf(req);
      limits.connect.hit(from);
      if ([...streams].some((s) => s.res.req.socket === req.socket)) throw new Refused(400, 'One stream per connection.');
      if (req.method === 'HEAD') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end(); }
      if ([...streams].filter((s) => s.from === from).length >= 400) throw new Refused(429, 'Too many people are connected from your network. Try again later.');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const token = tokenOf(req), s = { res, from, token, account: store.accountOf(token), stale: false };
      // Browsers allow about six connections to one site. A sixth tab closes the oldest one, so that
      // the others can still bet.
      const mine = s.account ? [...streams].filter((x) => x.account === s.account) : [];
      if (mine.length >= 5) { send(mine[0], 'closed', '{}'); drop(mine[0]); }
      streams.add(s);
      res.on('error', () => drop(s));
      res.on('drain', () => { if (s.stale && streams.has(s)) update(s, tableJson()); });
      const gone = () => { streams.delete(s); soon(); };
      res.on('close', gone);
      req.socket.once('close', gone); // a stream still waiting its turn on a shared connection has no close of its own
      update(s, tableJson());
      return soon();
    }
    const round = /^\/api\/round\/(\d{1,12})$/.exec(url.pathname);
    if (round) {
      limits.read.hit(addressOf(req));
      const r = store.round(Number(round[1]));
      if (!r) throw new Refused(404, 'That hand is not finished, or never happened.');
      return json(res, 200, r);
    }
    const name = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.join(WEB, path.normalize(name)), type = TYPES[path.extname(file)];
    if (!file.startsWith(WEB + path.sep) || !type) throw new Refused(404, 'Nothing here.');
    const data = await readFile(file).catch(() => { throw new Refused(404, 'Nothing here.'); });
    res.writeHead(200, { 'content-type': type, 'cache-control': type.startsWith('font') ? 'public, max-age=604800' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer({ connectionsCheckingInterval: 5000 }, (req, res) => {
    handle(req, res).catch((e) => {
      const status = e instanceof RuleError ? 409 : e instanceof Refused ? e.status : e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 500;
      if (req.destroyed && !res.writable || e.code === 'ECONNRESET') return res.destroy(); // they left
      if (status === 500) log.error(e);
      if (res.headersSent) return res.end();
      json(res, status, { error: status === 500 ? 'Something broke on our side. Try again.' : e.message });
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  return {
    server, table, store, streams,
    listen: () => new Promise((ok, no) => { server.once('error', no); server.listen(config.port, config.host, () => ok(server.address().port)); }),
    async stop() {
      closing = true;
      clearInterval(timer); clearInterval(beat); clearInterval(sweeper); clearTimeout(dirty);
      for (const s of streams) s.res.end();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      store.refundOpenBets();
      store.close();
    },
  };
}
