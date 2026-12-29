import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildOf, createApp, SHOUTS } from '../server/app.js';
import { Store } from '../server/store.js';
import { SLOT_GAP, solanaEntropy } from '../server/entropy.js';
import { OneTable } from '../server/onetable.js';
import { signatureOk } from '../server/wallet.js';
import { checkRound, SOL } from '../web/core/table.js';
import { pairOf, playHand } from '../web/core/baccarat.js';
import * as page from '../web/tables.js';

const quick = { bet: 700, lock: 50, gap: 2, slide: 2, flip: 2, squeeze: 5, pause: 2, settleGap: 5, result: 150, drawTimeout: 300 };
async function start(options = {}, config = {}) {
  const app = createApp({ port: 0, host: '127.0.0.1', origin: 'http://localhost', database: ':memory:', bots: 0, entropy: 'local', ...config }, { times: quick, ...options });
  const base = `http://127.0.0.1:${await app.listen()}`;
  const player = async () => {
    let cookie = '';
    const post = async (url, body = {}, headers = {}) => {
      const res = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, ...(await res.json()) };
    };
    return { post, cookie: () => cookie, me: await post('/api/sit') };
  };
  return { app, base, player };
}
const until = async (check, ms = 5000) => { const end = Date.now() + ms; while (!(await check())) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 10)); } };

test('two real players over HTTP: bet, settle, check', async () => {
  const { app, base, player } = await start();
  try {
    const a = await player(), b = await player();
    await until(() => app.table.phase === 'bet' && app.table.endsAt - Date.now() > 400);
    const round = app.table.no;
    assert.equal((await a.post('/api/bet', { side: 'player', amount: 2 * SOL, round })).balance, 18 * SOL);
    assert.equal((await b.post('/api/bet', { side: 'banker', amount: 1 * SOL, round })).status, 200);
    assert.equal((await b.post('/api/bet', { side: 'player', amount: 1 * SOL, round })).status, 409);
    assert.equal((await b.post('/api/bet', { side: 'banker', amount: 1 * SOL, round: round + 1 })).status, 409);
    for (const amount of [-100, 0, 1.5, '100', null, 1e20]) assert.equal((await b.post('/api/bet', { side: 'banker', amount, round })).status, 409);
    assert.equal((await fetch(`${base}/api/round/${round}`)).status, 404, 'nothing leaks early');
    await until(() => app.table.no > round);
    const r = await (await fetch(`${base}/api/round/${round}`)).json(), c = checkRound(r);
    assert.ok(c.ok);
    const now = [a, b].map((p) => app.store.get(p.me.id).balance);
    assert.equal(now[0] + now[1] + r.pot + (r.kind === 'win' ? (r.winner === 'player' ? 1 : 2) * SOL * 0.02 : 0), 40 * SOL);
  } finally { await app.stop(); }
});

test('many bets at once can never overdraw an account', async () => {
  const { app, player } = await start();
  try {
    const a = await player();
    await until(() => app.table.phase === 'bet' && app.table.endsAt - Date.now() > 500);
    const all = await Promise.all(Array.from({ length: 30 }, () => a.post('/api/bet', { side: 'player', amount: 2 * SOL, round: app.table.no })));
    assert.equal(all.filter((r) => r.status === 200).length, 5, 'stops at the 10 SOL limit');
    assert.equal(app.store.get(a.me.id).balance, 10 * SOL);
  } finally { await app.stop(); }
});

test('the live stream shows the table but never the seed', async () => {
  const { app, base } = await start();
  try {
    const res = await fetch(`${base}/api/live`), reader = res.body.getReader();
    let text = '';
    while (!text.includes('event: me')) text += Buffer.from((await reader.read()).value).toString();
    assert.ok(text.includes(app.table.seedHash) && !text.includes(app.table.seed));
    await reader.cancel();
  } finally { await app.stop(); }
});

test('refuses other sites, strangers, odd paths and early refills', async () => {
  const { app, base, player } = await start();
  try {
    const a = await player();
    assert.equal((await a.post('/api/bet', {}, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await fetch(`${base}/api/bet`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
    assert.equal((await fetch(`${base}/api/bet`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
    for (const p of ['/%2e%2e/package.json', '/..%2fserver%2fapp.js', '/%zz', '/nope.js', '/api/constructor']) assert.ok([400, 404].includes((await fetch(base + p)).status), p);
    assert.equal((await fetch(`${base}/constructor`, { method: 'POST' })).status, 404);
    assert.equal((await a.post('/api/refill')).status, 409);
    assert.equal((await a.post('/api/name', { name: '<b>x</b>' })).status, 409);
    assert.equal((await a.post('/api/name', { name: 'Budi 77' })).name, 'Budi 77');
    assert.equal((await fetch(base)).status, 200);
  } finally { await app.stop(); }
});

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')), s = ''; while (n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const x of buf) { if (x) break; s = '1' + s; } return s; };

test('people on one address do not block each other', async () => {
  const { app, player } = await start({ times: { ...quick, bet: 3000 } });
  try {
    const all = await Promise.all(Array.from({ length: 60 }, player));
    assert.ok(all.every((p) => p.me.id), 'everyone gets a seat');
    const bets = [];
    for (let i = 0; i < 6; i++) bets.push(...await Promise.all(all.map((p, n) => p.post('/api/bet', { side: n % 2 ? 'player' : 'banker', amount: SOL / 10, round: app.table.no }))));
    assert.ok(bets.every((b) => b.status === 200 || (b.status === 409 && /over|closed/.test(b.error))), JSON.stringify(bets.find((b) => b.status !== 200)));
  } finally { await app.stop(); }
});

test('on Fly.io the limits count each visitor, not Fly itself', async () => {
  const { app, base } = await start({}, { addressHeader: 'fly-client-ip' });
  try {
    const sit = (ip) => fetch(`${base}/api/sit`, { method: 'POST', headers: { 'content-type': 'application/json', 'fly-client-ip': ip, 'x-forwarded-for': `${ip}, 66.241.125.1` }, body: '{}' }).then((r) => r.status);
    const one = [];
    for (let i = 0; i < 301; i++) one.push(await sit('203.0.113.1'));
    assert.deepEqual([one[299], one[300]], [200, 429]);
    assert.equal(await sit('203.0.113.2'), 200, 'someone else is not affected');
  } finally { await app.stop(); }
});

test('names cannot pass for a bot, a wallet, nobody or someone else', async () => {
  const { app, player } = await start({}, { bots: 2 });
  try {
    const a = await player(), b = await player();
    for (const name of ['Kopi', 'kopi', 'Kopi bot', 'x-BOT', '7xKX...osgA', 'Kopi bot.', 'BOT Kopi', 'Kopi-', 'Ko\u0338pi', 'Bud\u0131\u0307', 'Budi\u0307', '\u0E31ab', 'a \u0E31b', '1\u0E48b', '\u0E13\u0E31\u0E48\u0E31b', '\u0E13\u20DDb', 'K\u043Epi', 'M\u043Ens', '\u3164\u3164', 'a', { toString: 1, valueOf: 1 }, null, 5]) assert.equal((await a.post('/api/name', { name })).status, 409, String(typeof name === 'object' ? 'object' : name));
    assert.equal((await a.post('/api/name', { name: 'Bédi' })).status, 200);
    assert.equal((await b.post('/api/name', { name: 'BÉDI' })).status, 409);
    for (const name of ['ณัฐพล', 'ที่รัก', 'अमित', 'श्रीकांत', 'Nguyễn', 'محمد', 'Nat ณัฐ']) assert.equal((await a.post('/api/name', { name })).name, name.normalize('NFKC'));
    assert.equal((await a.post('/api/name', { name: 'Robot' })).status, 200);
  } finally { await app.stop(); }
});

test('works behind a proxy that changes the Host header, and HEAD on the stream ends', async () => {
  const { app, base, player } = await start({}, { origin: 'https://clash.example' });
  try {
    const a = await player();
    assert.equal((await a.post('/api/name', { name: 'Through proxy' }, { origin: 'https://clash.example' })).status, 200);
    assert.equal((await a.post('/api/name', { name: 'Nope' }, { origin: 'null' })).status, 403);
    assert.equal((await fetch(`${base}/api/live`, { method: 'HEAD' })).status, 200);
  } finally { await app.stop(); }
});

test('a frozen tab that is told to go cannot crash the server', async () => {
  const { app, base, player } = await start({ times: { ...quick, bet: 5000 } });
  try {
    const a = await player();
    const socket = net.connect(new URL(base).port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write(`GET /api/live HTTP/1.1\r\nHost: x\r\nCookie: ${a.cookie()}\r\n\r\n`);
    await new Promise((r) => setTimeout(r, 100));
    socket.pause(); // never reads again
    assert.equal(app.streams.size, 1);
    [...app.streams][0].res.write('x'.repeat(8e6));
    await a.post('/api/leave');
    assert.equal(app.streams.size, 0);
    const b = await player();
    for (let i = 0; i < 5; i++) { await b.post('/api/bet', { side: 'player', amount: SOL / 10, round: app.table.no }); await b.post('/api/shout', { shout: 1 }); await new Promise((r) => setTimeout(r, 130)); }
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    socket.destroy();
  } finally { await app.stop(); }
});

test('many streams pushed down one connection are not left behind', async () => {
  const { app, base } = await start();
  try {
    const socket = net.connect(new URL(base).port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write('GET /api/live HTTP/1.1\r\nHost: x\r\n\r\n'.repeat(50));
    await until(() => app.streams.size === 1);
    socket.destroy();
    await until(() => app.streams.size === 0);
  } finally { await app.stop(); }
});

test('someone who reads nothing for a minute is dropped', async () => {
  const { app, base, player } = await start({ times: { ...quick, bet: 5000 } });
  try {
    const socket = net.connect(new URL(base).port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write('GET /api/live HTTP/1.1\r\nHost: x\r\n\r\n');
    await until(() => app.streams.size === 1);
    socket.pause();
    const [s] = app.streams, cookie = (await player()).cookie();
    s.res.write('x'.repeat(8e6));
    const bet = () => fetch(`${base}/api/bet`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ side: 'player', amount: SOL / 10, round: app.table.no }) });
    await bet(); await until(() => s.stale);
    assert.equal(app.streams.size, 1, 'a slow line gets time');
    s.stale = performance.now() - 61_000;
    await bet(); await until(() => app.streams.size === 0);
    socket.destroy();
  } finally { await app.stop(); }
});

test('a proxy can use one connection for many streams after each other', async () => {
  const { app, base } = await start({ times: { ...quick, bet: 5000 } });
  const sockets = [], agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  app.server.on('connection', (c) => sockets.push(c));
  const ask = (method, url, cookie = '') => new Promise((ok, no) => http.request(base + url, { agent, method, headers: { 'content-type': 'application/json', cookie } }, (res) => {
    res.on('end', () => ok(res.headers['set-cookie']?.[0].split(';')[0])); res.resume();
  }).on('error', no).end(method === 'POST' ? '{}' : undefined));
  try {
    for (let i = 0; i < 12; i++) {
      const cookie = await ask('POST', '/api/sit'), live = ask('GET', '/api/live', cookie);
      await until(() => app.streams.size === 1);
      await fetch(`${base}/api/leave`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' });
      await live;
    }
    assert.ok(sockets[0].listenerCount('close') < 6, 'nothing stays behind on the connection');
  } finally { agent.destroy(); await app.stop(); }
});

test('wallet sign-in works once, for the right wallet', async () => {
  const { app, player } = await start();
  try {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const wallet = b58(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
    const a = await player(), c = await a.post('/api/wallet/start', { wallet });
    const signature = sign(null, Buffer.from(c.message), privateKey).toString('base64');
    const ok = await a.post('/api/wallet/finish', { wallet, nonce: c.nonce, signature });
    assert.equal(ok.wallet, wallet);
    assert.equal((await a.post('/api/wallet/finish', { wallet, nonce: c.nonce, signature })).status, 401, 'no replay');
    const d = await a.post('/api/wallet/start', { wallet });
    assert.equal((await a.post('/api/wallet/finish', { wallet, nonce: d.nonce, signature })).status, 401, 'old signature, new nonce');
    assert.equal(signatureOk('x', Buffer.alloc(64).toString('base64'), '1'.repeat(32)), false);
    const b = await player(), e = await b.post('/api/wallet/start', { wallet });
    assert.equal((await b.post('/api/wallet/finish', { wallet, nonce: e.nonce, signature: sign(null, Buffer.from(e.message), privateKey).toString('base64') })).id, ok.id, 'same wallet, same chips');
  } finally { await app.stop(); }
});

test('a crash in the middle of a hand gives the bets back', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'clash-')), 'x.db');
  let s = new Store(file);
  const a = s.addAccount({ name: 'A' });
  s.placeBet(a.id, 6 * SOL);
  assert.equal(s.get(a.id).balance, 14 * SOL);
  s.close(); // no refund, as in a crash
  s = new Store(file);
  assert.equal(s.get(a.id).balance, 20 * SOL);
  s.close();
});

test('a second server on the same database is refused and changes nothing', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'clash-')), 'x.db');
  const s = new Store(file), a = s.addAccount({ name: 'A' });
  s.placeBet(a.id, 5 * SOL);
  assert.equal(spawnSync(process.execPath, ['--input-type=module', '-e', `import { Store } from ${JSON.stringify(new URL('../server/store.js', import.meta.url).href)}; new Store(${JSON.stringify(file)});`], { encoding: 'utf8' }).stderr.includes('database is locked'), true);
  assert.equal(s.get(a.id).balance, 15 * SOL);
  s.close();
});

test('a Solana draw uses the first block at or after a slot announced in advance', async () => {
  let slot = 1000, age = 0; const calls = [];
  const fetch = async (_u, { body }) => {
    const { method, params } = JSON.parse(body); calls.push(method); slot += 1;
    const result = { getSlot: () => slot, getBlocks: () => (slot > params[0] + 3 ? [params[0] + 2, params[0] + 3] : []), getBlock: () => ({ blockhash: `hash${params[0]}`, blockTime: Date.now() / 1000 - age }) }[method]();
    return { ok: true, json: async () => ({ result }) };
  };
  let told; const got = await solanaEntropy('x', { fetch, wait: async () => {} })(1, (t) => { told = t; });
  assert.equal(told, `Solana slot ${1001 + SLOT_GAP}`);
  assert.deepEqual(got, { text: `solana:${1003 + SLOT_GAP}:hash${1003 + SLOT_GAP}`, label: `Solana block ${1003 + SLOT_GAP}` });
  age = 30;
  await assert.rejects(solanaEntropy('x', { fetch, wait: async () => {} })(1, () => {}), /behind/);
  let t = 0;
  await assert.rejects(solanaEntropy('x', { fetch: async () => ({ ok: false, status: 503 }), wait: async () => {}, now: () => (t += 5000) })(1, () => {}), /503/);
});

const temp = () => path.join(mkdtempSync(path.join(tmpdir(), 'clash-')), 'x.db');
const quiet = { error() {}, log() {} };

test('the page and the server know the same shouts', () => assert.deepEqual(page.SHOUTS, SHOUTS));

test('someone who follows the changes sees the same table as someone who just came in', async () => {
  const { app, base, player } = await start({ times: { ...quick, bet: 600 } }, { bots: 6 });
  /** Follows a stream the way the page does. */
  const follow = async (cookie) => {
    const off = new AbortController(), seen = { table: null, me: null, kinds: {}, bytes: 0, done: () => off.abort() };
    const res = await fetch(`${base}/api/live`, { headers: { cookie }, signal: off.signal });
    (async () => {
      let text = '';
      for await (const part of res.body) {
        seen.bytes += part.length; text += Buffer.from(part).toString();
        for (let at; (at = text.indexOf('\n\n')) >= 0; text = text.slice(at + 2)) {
          const [, kind, data] = /^event: (.*)\ndata: (.*)$/s.exec(text.slice(0, at)), v = JSON.parse(data);
          seen.kinds[kind] = (seen.kinds[kind] ?? 0) + 1;
          if (kind === 'table') seen.table = v;
          if (kind === 'change') seen.table = page.withChange(seen.table, v);
          if (kind === 'me') seen.me = v;
        }
      }
    })().catch(() => {});
    await until(() => seen.me);
    return seen;
  };
  try {
    const a = await player(), b = await player(), early = await follow(a.cookie());
    let same = 0;
    for (let i = 0; i < 8; i++) {
      const round = app.table.no;
      if (app.table.phase === 'bet') { await a.post('/api/bet', { side: 'player', amount: SOL / 10, round }); await b.post('/api/bet', { side: 'banker', amount: SOL / 5, round }); }
      const late = await follow(b.cookie());
      await new Promise((r) => setTimeout(r, 170)); // the push that the newcomer caused
      const strip = ({ now, ...t }) => ({ ...t, bets: [...t.bets].sort((x, y) => (x.id < y.id ? -1 : 1)) });
      assert.deepEqual(strip(early.table), strip(late.table));
      same++; late.done();
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.equal(same, 8);
    assert.equal(early.kinds.table, 1, 'the full state comes once');
    assert.ok(early.kinds.change > 8 && early.table.history.length > 0);
    await until(() => early.me.balance === app.store.get(a.me.id).balance);
    early.done();
  } finally { await app.stop(); }
});

test('a new name or a refill reaches the other tabs', async () => {
  const { app, base, player } = await start({ times: { ...quick, bet: 5000 } });
  try {
    const a = await player(), res = await fetch(`${base}/api/live`, { headers: { cookie: a.cookie() } }), reader = res.body.getReader();
    await a.post('/api/name', { name: 'Sri 88' });
    let text = '';
    while (!text.includes('"name":"Sri 88"')) text += Buffer.from((await reader.read()).value).toString();
    await reader.cancel();
  } finally { await app.stop(); }
});

test('the scoreboard comes back after a restart, with pairs, also from old records', () => {
  const file = temp(), s = new Store(file), take = (...ranks) => () => ({ rank: ranks.shift(), suit: 0 });
  const hands = [[7, 1, 7, 2, 4, 4], [3, 8, 4, 8], [12, 5, 12, 5, 0, 0]].map((ranks) => playHand(take(...ranks)));
  hands.forEach((hand, i) => s.closeRound({ no: i + 1, kind: 'noclash', winner: hand.winner, hand, bets: [], payouts: [], pot: 0 }));
  s.closeRound({ no: 4, kind: 'cancelled', winner: null, hand: null, bets: [], payouts: [], pot: 0 });
  s.close();
  const again = new Store(file), { history, round } = again.resume();
  again.close();
  assert.equal(round, 5);
  assert.deepEqual(history.map((h) => [h.no, h.pair]), [[1, 1], [2, 2], [3, 3]]);
  assert.deepEqual(history.map((h) => h.pair), hands.map(pairOf));
});

test('after a restart the scoreboard still begins with the first hand of its 78', async () => {
  const file = temp(), s = new Store(file), hand = playHand(() => ({ rank: 7, suit: 0 }));
  for (let no = 1; no <= 160; no++) s.closeRound({ no, kind: 'noclash', winner: hand.winner, hand, bets: [], payouts: [], pot: 0 });
  s.close();
  const { app } = await start({ times: { ...quick, bet: 5000 } }, { database: file });
  try { assert.deepEqual([app.table.no, ...app.table.history.map((h) => h.no)], [161, 157, 158, 159, 160]); } finally { await app.stop(); }
});

test('the first message names the version of the page, and an open tab loads a new one once', async () => {
  const dir = path.dirname(temp());
  mkdirSync(path.join(dir, 'art')); writeFileSync(path.join(dir, 'a.js'), '1'); writeFileSync(path.join(dir, 'art/b.js'), '2');
  const one = buildOf(dir);
  assert.match(one, /^[0-9a-f]{10}$/); assert.equal(buildOf(dir), one);
  writeFileSync(path.join(dir, 'art/b.js'), '3'); assert.notEqual(buildOf(dir), one);
  const { app, base } = await start();
  try {
    const reader = (await fetch(`${base}/api/live`)).body.getReader();
    assert.ok(Buffer.from((await reader.read()).value).toString().includes(`"build":"${buildOf(path.join(import.meta.dirname, '../web'))}"`));
    await reader.cancel();
  } finally { await app.stop(); }

  // The page's side, with a pretend browser. A reload forgets everything but the storage.
  const store = new Map(); let line, reloads = 0, dialog = null;
  const pretend = { location: { reload: () => { reloads++; } }, sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, document: { addEventListener() {}, querySelector: () => dialog },
    EventSource: class { constructor() { this.on = {}; line = this; } addEventListener(k, f) { (this.on[k] ??= []).push(f); } close() {} }, fetch: async () => ({ ok: true, json: async () => ({ id: 'a' }) }) };
  const before = Object.fromEntries(Object.keys(pretend).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])), timer = globalThis.setInterval;
  for (const [k, value] of Object.entries(pretend)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  let watch; globalThis.setInterval = (f) => { watch = f; return 0; };
  const say = (kind, v) => line.on[kind].forEach((f) => f({ data: JSON.stringify(v) }));
  const load = async () => { line = null; page.liveTable().start({ me() {}, table() {}, lost() {}, shout() {}, stop() {} }); await until(() => line); };
  try {
    await load();
    const hello = (build, phase, bet = null) => { say('table', { build, no: 5, phase, bets: [] }); say('me', { id: 'a', round: 5, bet }); };
    hello('v1', 'bet'); assert.equal(reloads, 0);
    hello('v2', 'bet', { side: 'player', amount: 1 }); assert.equal(reloads, 0, 'not with a bet on the table');
    say('change', { phase: 'deal' }); assert.equal(reloads, 0, 'not while cards are dealt');
    dialog = {}; say('change', { phase: 'result' }); assert.equal(reloads, 0, 'not while a window is open');
    dialog = null; say('change', { now: 1 }); assert.equal(reloads, 1);
    say('change', { now: 2 }); assert.equal(reloads, 1);
    await load(); // and by chance it reaches the old version first, as in the middle of a deploy
    hello('v1', 'bet'); hello('v2', 'bet'); hello('v1', 'bet'); hello('v2', 'bet');
    assert.equal(reloads, 1, 'never in circles');

    // A line that is open and dead. `ago` is how long ago the server's clock passed the end of the phase.
    const late = (phase, ago) => { say('table', { build: 'v1', no: 6, phase, bets: [], now: 1000, endsAt: 1000 - ago, times: { drawTimeout: 20_000 } }); };
    const clock = Date.now; let ahead = 0; Date.now = () => clock() + ahead;
    try {
      for (const [phase, wait, again] of [['bet', 3500, false], ['bet', 4500, true], ['deal', 4500, true], ['lock', 4500, false], ['lock', 24_500, true]]) {
        ahead = 0; late(phase, 0); const was = line; ahead = wait; watch();
        assert.equal(line !== was, again, `${phase} ${wait} ms`);
        const now = line; watch(); assert.equal(line, now, 'then it gives the new line time');
      }
      ahead = 0; late('deal', 6000); const was = line; ahead = 9000; watch();
      assert.equal(line, was, 'the server says itself that the hand is late');
    } finally { Date.now = clock; }
  } finally { globalThis.setInterval = timer; for (const [k, d] of Object.entries(before)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
});

test('with a full disk the hand waits, no chip is lost, and it goes on when there is room', async () => {
  const { app, player } = await start({ log: quiet, patience: 3000, times: { ...quick, bet: 400 } });
  try {
    const a = await player(), b = await player(), db = app.store.db, pages = () => db.prepare('PRAGMA page_count').get().page_count;
    await until(() => app.table.phase === 'bet' && app.table.endsAt - app.table.now() > 300);
    const round = app.table.no;
    await a.post('/api/bet', { side: 'player', amount: 2 * SOL, round }); await b.post('/api/bet', { side: 'banker', amount: SOL, round });
    // Exactly full: SQLite now says the same as on a disk with no room.
    while (db.prepare('PRAGMA freelist_count').get().freelist_count) db.exec('VACUUM');
    db.exec(`PRAGMA max_page_count = ${pages()}`);
    db.exec('CREATE TEMP TABLE pad (x)');
    const fill = db.prepare("INSERT INTO rounds VALUES (?, ?)");
    let no = -1; try { for (;;) fill.run(no--, 'x'.repeat(200)); } catch (e) { assert.match(e.message, /full/); }
    await until(() => app.table.phase === 'deal');
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual([app.table.phase, app.table.no, app.store.round(round)], ['deal', round, null], 'an unsaved hand is not paid out');
    assert.equal(app.store.get(a.me.id).balance + app.store.get(b.me.id).balance, 37 * SOL);
    db.exec('PRAGMA max_page_count = 100000');
    await until(() => app.table.no > round);
    const r = app.store.round(round), table = r.kind === 'win' ? (r.winner === 'player' ? 1 : 2) * SOL * 0.02 : 0;
    assert.equal(app.store.get(a.me.id).balance + app.store.get(b.me.id).balance + r.pot + table, 40 * SOL);
  } finally { await app.stop(); }
});

test('if the save never works, the server gives up and says so', async () => {
  let told = null;
  const { app, base } = await start({ log: quiet, patience: 200, onFatal: (e) => { told = e; } });
  try {
    app.store.closeRound = () => { throw new Error('disk I/O error'); };
    await until(() => told);
    assert.equal((await fetch(`${base}/api/health`)).status, 500);
  } finally { await app.stop(); }
});

test('old hands go before the file fills the disk, and forgotten guests go too', () => {
  const s = new Store(temp(), { maxMb: 2 }), a = s.addAccount({ name: 'A' });
  s.newSession(a.id);
  for (let no = 1; no <= 1500; no++) s.closeRound({ no, kind: 'noclash', winner: 'tie', hand: null, bets: [], payouts: [], pot: 0, pad: 'x'.repeat(5000) });
  const { bytes } = s.q.used.get();
  assert.ok(bytes < 2.2e6, `${bytes} bytes`);
  assert.ok(s.round(1500) && s.round(1301) && !s.round(1));
  const gone = s.addAccount({ name: 'Gone' }), played = s.addAccount({ name: 'Played' }), betting = s.addAccount({ name: 'Betting' }), wallet = s.addAccount({ name: 'W', wallet: 'w' });
  s.q.played.run(5, played.id); s.placeBet(betting.id, SOL);
  s.tidy();
  assert.deepEqual([a, gone, played, betting, wallet].map((x) => Boolean(s.get(x.id))), [true, false, true, true, true]);
  s.close();
});

test('files: types, a small copy for browsers that take gzip, and no second download', async () => {
  const { app, base } = await start();
  try {
    for (const [url, type] of [['/', 'text/html'], ['/core/table.js', 'text/javascript'], ['/fonts/figtree.woff2', 'font/woff2'], ['/icon.svg', 'image/svg+xml'], ['/art/chip-1.webp', 'image/webp']]) {
      const res = await fetch(base + url), size = (await res.arrayBuffer()).byteLength, tag = res.headers.get('etag');
      assert.ok(res.status === 200 && res.headers.get('content-type').startsWith(type) && size > 100, url);
      const again = await fetch(base + url, { headers: { 'if-none-match': tag } });
      assert.equal(again.status, 304, url);
      assert.equal((await fetch(base + url, { headers: { 'if-none-match': '"old"' } })).status, 200);
    }
    const raw = await fetch(`${base}/core/table.js`, { headers: { 'accept-encoding': 'identity' } });
    assert.equal(raw.headers.get('content-encoding'), null);
    assert.ok(Number((await fetch(`${base}/core/table.js`, { method: 'HEAD', headers: { 'accept-encoding': 'gzip' } })).headers.get('content-length')) < Number(raw.headers.get('content-length')) / 2);
  } finally { await app.stop(); }
});

test('nonsense never breaks the server', async () => {
  const { app, base, player } = await start();
  try {
    const a = await player(), ask = (url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: a.cookie() }, body }).then((r) => r.status);
    for (const body of ['', '[]', 'null', '7', '"x"', '{', '{"amount":{"valueOf":1}}', '{"side":["player"],"amount":[100000000]}', '{"__proto__":{"side":"player"}}', `{"round":${app.table.no},"side":"player","amount":1e999}`])
      for (const url of ['/api/bet', '/api/name', '/api/shout', '/api/wallet/start', '/api/wallet/finish']) { const got = await ask(url, body); assert.ok(got >= 400 && got < 500, `${url} ${body} ${got}`); }
    assert.equal(await ask('/api/name', JSON.stringify({ name: 'x'.repeat(5000) })), 413);
    const raw = (text) => new Promise((ok) => { const s = net.connect(new URL(base).port, '127.0.0.1', () => s.write(text)); let got = ''; s.on('data', (d) => { got += d; }); s.on('error', () => ok(got)); s.on('close', () => ok(got)); setTimeout(() => s.destroy(), 150); });
    for (const text of ['GET // HTTP/1.1\r\nHost: x\r\n\r\n', 'GET /%00.js HTTP/1.1\r\nHost: x\r\n\r\n', 'GET http://[ HTTP/1.1\r\nHost: x\r\n\r\n', 'CONNECT a:1 HTTP/1.1\r\nHost: x\r\n\r\n', '\0\0\0\r\n\r\n', 'POST /api/bet HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{',
      `POST /api/sit HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\nfff\r\n${'x'.repeat(4095)}\r\n0\r\n\r\n`]) assert.ok(!/ 500 /.test(await raw(text)), text.slice(0, 30));
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
  } finally { await app.stop(); }
});

test('the real server: killed, or asked to stop, in the middle of a hand', async () => {
  const file = temp();
  const run = async (env = {}) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: path.join(import.meta.dirname, '..'), env: { PATH: process.env.PATH, PORT: '0', BOTS: '0', DATABASE_PATH: file, ...env } });
    let out = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
    await until(() => /localhost:(\d+)/.test(out));
    return { child, out: () => out, base: `http://127.0.0.1:${/localhost:(\d+)/.exec(out)[1]}` };
  };
  const balance = () => { const db = new DatabaseSync(file), n = db.prepare('SELECT SUM(balance) AS n FROM accounts').get().n; db.close(); return n; };
  const headers = { 'content-type': 'application/json' };
  let cookie;
  for (const signal of ['SIGKILL', 'SIGTERM', 'SIGINT']) {
    const { child, base } = await run();
    const sat = await fetch(`${base}/api/sit`, { method: 'POST', headers: { ...headers, ...(cookie && { cookie }) }, body: '{}' });
    cookie = sat.headers.get('set-cookie').split(';')[0];
    assert.equal((await sat.json()).balance, 20 * SOL, `all chips are there before ${signal}`);
    const { round } = await (await fetch(`${base}/api/health`)).json();
    const bet = await fetch(`${base}/api/bet`, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ side: 'player', amount: 3 * SOL, round }) });
    assert.equal((await bet.json()).balance, 17 * SOL);
    const ended = once(child, 'exit');
    child.kill(signal);
    assert.deepEqual(await ended, signal === 'SIGKILL' ? [null, signal] : [0, null]);
    assert.equal(balance(), (signal === 'SIGKILL' ? 17 : 20) * SOL, 'a stop that was asked for gives the bet back at once');
  }
  const { child, out, base } = await run({ FLY_APP_NAME: 'x', IN_CONTAINER: '1' });
  assert.match(out(), /Note: .* is not a volume/);
  assert.equal((await (await fetch(`${base}/api/health`)).json()).volume, false);
  assert.match((await fetch(`${base}/api/sit`, { method: 'POST', headers, body: '{}' })).headers.get('set-cookie'), /^__Host-clash=.*; Secure$/, 'on Fly.io the address is https without any setting');
  child.kill(); await once(child, 'exit');
});

test('two machines on Fly.io: the lowest id has the table', async () => {
  let answer = [['aa11aa11 iad,bb22bb22 iad']];
  const on = (id) => new OneTable({ app: 'x', id }, async (name) => { assert.equal(name, 'vms.x.internal'); if (answer instanceof Error) throw answer; return answer; });
  const low = on('aa11aa11'), high = on('bb22bb22');
  assert.equal(high.passOn({}), null, 'it answers by itself until it knows better');
  assert.deepEqual([await low.look(), await high.look()], [false, true]);
  assert.equal(low.passOn({}), null);
  assert.equal(high.passOn({}), 'instance=aa11aa11;fallback=force_self');
  assert.equal(high.passOn({ 'fly-replay-src': 'instance=aa11aa11;region=iad;t=1' }), null, 'never in circles');
  assert.equal(high.passOn({ 'fly-replay-failed': 'instance=aa11aa11;reason=timeout' }), null, 'the other one does not answer');
  for (const nothing of [new Error('ESERVFAIL'), [], [['']]]) {
    answer = [['aa11aa11 iad,bb22bb22 iad']]; await high.look();
    answer = nothing;
    assert.deepEqual([await high.look(), await high.look(), high.away], [false, false, true], 'one lost answer does not move the table');
    assert.deepEqual([await high.look(), high.away, await low.look(), low.away], [true, false, false, false], 'after three it stands alone');
  }
  answer = [['bb22bb22 iad']]; assert.deepEqual([await high.look(), high.away], [false, false], 'alone');
  answer = [['bb22bb22 i', 'ad,aa1', '1aa11 sin']]; assert.deepEqual([await high.look(), high.at], [true, 'aa11aa11'], 'a long record comes in pieces');
  answer = [['cc33cc33 iad']]; assert.deepEqual([await high.look(), high.away], [true, false], 'not listed yet, but still the lowest');
});

test('people who land on either machine sit at one table', async () => {
  let list = 'bb22bb22 iad';
  const apps = {};
  const boot = async (id) => { apps[id] = await start({ log: quiet, times: { ...quick, bet: 5000 }, lookup: async () => { if (!list) throw new Error('no answer'); return [[list]]; }, lookEvery: 20 }, { machine: { app: 'x', id } }); };
  /** What Fly's proxy does: it goes to one machine, and follows a fly-replay header once. */
  const ask = async (id, url, { method = 'POST', cookie = '', data = {} } = {}) => {
    const go = (to, extra = {}) => fetch(apps[to].base + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json', cookie, ...extra }, ...(method === 'POST' && { body: JSON.stringify(data) }) });
    const res = await go(id), to = /^instance=(\w+);/.exec(res.headers.get('fly-replay') ?? '')?.[1];
    return to ? go(to, { 'fly-replay-src': `instance=${id};region=iad;t=1` }) : res;
  };
  try {
    await boot('bb22bb22');
    const early = await ask('bb22bb22', '/api/live', { method: 'GET' });
    assert.equal(apps.bb22bb22.app.streams.size, 1, 'alone, it has the table');
    list = 'aa11aa11 iad,bb22bb22 iad';
    await boot('aa11aa11');
    await early.text(); // ends, because whoever watched there has to come over
    assert.equal(apps.bb22bb22.app.streams.size, 0);
    for (const id of ['aa11aa11', 'bb22bb22', 'bb22bb22']) {
      const sat = await ask(id, '/api/sit'), cookie = sat.headers.get('set-cookie').split(';')[0];
      const bet = await ask('bb22bb22', '/api/bet', { cookie, data: { side: 'player', amount: SOL, round: apps.aa11aa11.app.table.no } });
      assert.equal((await bet.json()).balance, 19 * SOL);
    }
    assert.deepEqual([apps.aa11aa11.app.table.bets.size, apps.bb22bb22.app.table.bets.size], [3, 0]);
    assert.equal((await fetch(`${apps.bb22bb22.base}/`, { redirect: 'manual' })).status, 307);
    const health = await fetch(`${apps.bb22bb22.base}/api/health`);
    assert.deepEqual([health.status, (await health.json()).table], [200, 'aa11aa11'], 'the health check is about this machine');
    list = null;
    await until(async () => (await fetch(`${apps.bb22bb22.base}/`, { redirect: 'manual' })).status === 200);
  } finally { for (const { app } of Object.values(apps)) await app.stop(); }
});

test('a spare machine stops itself, and never the one with the table', async () => {
  let list = 'aa11aa11 iad,bb22bb22 iad', failed = 0;
  const gone = [], boot = (id) => start({ log: quiet, times: { ...quick, bet: 5000 }, lookup: async () => { if (!list) { failed++; throw new Error('no answer'); } return [[list]]; }, lookEvery: 10, spareAfter: 1000, onSpare: () => gone.push(id) }, { machine: { app: 'x', id } });
  const low = await boot('aa11aa11'), high = await boot('bb22bb22'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    await wait(600); list = null; await until(() => failed > 1); list = 'aa11aa11 iad,bb22bb22 iad';
    await wait(600); assert.deepEqual(gone, [], 'the time starts again after a look that failed');
    await fetch(high.base, { headers: { 'fly-replay-failed': 'instance=aa11aa11;reason=timeout' } });
    await wait(600); assert.deepEqual(gone, [], 'and when the other machine did not answer a visitor');
    assert.equal((await fetch(`${high.base}/api/health`)).status, 200, 'healthy all the time, as a deploy wants');
    await until(() => gone.length); await wait(1300);
    assert.deepEqual(gone, ['bb22bb22'], 'only the spare, and only once');
    list = 'aa11aa11 iad'; await wait(100); list = null; await wait(100);
    assert.deepEqual(gone, ['bb22bb22'], 'alone, or without answers, it stays');
  } finally { await low.app.stop(); await high.app.stop(); }
});
