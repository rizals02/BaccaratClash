import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import { SLOT_GAP, solanaEntropy } from '../server/entropy.js';
import { signatureOk } from '../server/wallet.js';
import { checkRound, SOL } from '../web/core/table.js';

const quick = { bet: 700, lock: 50, card: 5, third: 5, settleGap: 5, result: 150, drawTimeout: 300 };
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
    for (const name of ['Kopi', 'kopi', 'Kopi bot', 'x-BOT', '7xKX...osgA', 'Kopi bot.', 'BOT Kopi', 'Kopi-', 'K\u043Epi', 'M\u043Ens', '\u3164\u3164', 'a', { toString: 1, valueOf: 1 }, null, 5]) assert.equal((await a.post('/api/name', { name })).status, 409, String(typeof name === 'object' ? 'object' : name));
    assert.equal((await a.post('/api/name', { name: 'Bédi' })).status, 200);
    assert.equal((await b.post('/api/name', { name: 'BÉDI' })).status, 409);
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
