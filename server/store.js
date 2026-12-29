// Accounts, sessions, rounds and the tie pot, in one SQLite file.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { START, SOL } from '../web/core/table.js';
import { scoreOf } from '../web/core/baccarat.js';

/** Goes up whenever the tables change. */
const VERSION = 2;
const keyOf = (name) => name.toLowerCase();
const hash = (token) => createHash('sha256').update(token).digest('hex');

export class Store {
  constructor(path, { keepHands = 100_000, maxMb = 500 } = {}) {
    this.keepHands = keepHands;
    this.maxBytes = maxMb * 1e6;
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    const db = (this.db = new DatabaseSync(path));
    db.exec('PRAGMA busy_timeout = 2000');
    const version = db.prepare('PRAGMA user_version').get().user_version, used = db.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get().n;
    if (used && version !== VERSION) throw new Error(`${path} was made by another version of this game. Set DATABASE_PATH to a new file name.`);
    db.exec(`
      -- The first server to open the file keeps it until it stops, even if it is killed. A second
      -- copy would refund bets that are still being played.
      PRAGMA locking_mode = EXCLUSIVE;
      PRAGMA journal_mode = WAL; PRAGMA user_version = ${VERSION}; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, wallet TEXT UNIQUE, bot INTEGER NOT NULL DEFAULT 0,
        balance INTEGER NOT NULL CHECK (balance >= 0), profit INTEGER NOT NULL DEFAULT 0, hands INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS open_bets (account TEXT PRIMARY KEY REFERENCES accounts(id), amount INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS rounds (no INTEGER PRIMARY KEY, record TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS by_profit ON accounts (bot, profit DESC);
      CREATE INDEX IF NOT EXISTS by_account ON sessions (account);`);
    const q = (sql) => db.prepare(sql);
    this.q = {
      get: q('SELECT id, name, wallet, bot, balance, profit, hands FROM accounts WHERE id = ?'),
      byWallet: q('SELECT id FROM accounts WHERE wallet = ?'),
      add: q('INSERT INTO accounts (id, name, name_key, wallet, bot, balance, created) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      move: q('UPDATE accounts SET balance = balance + ? WHERE id = ?'),
      played: q('UPDATE accounts SET profit = profit + ?, hands = hands + 1 WHERE id = ?'),
      openBet: q('INSERT INTO open_bets VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET amount = amount + excluded.amount'),
      openBets: q('SELECT account, amount FROM open_bets'), clearBets: q('DELETE FROM open_bets'),
      saveRound: q('INSERT INTO rounds VALUES (?, ?)'), round: q('SELECT record FROM rounds WHERE no = ?'), prune: q('DELETE FROM rounds WHERE no <= ?'),
      used: q('SELECT (page_count - freelist_count) * page_size AS bytes FROM pragma_page_count, pragma_freelist_count, pragma_page_size'),
      pruneSome: q('DELETE FROM rounds WHERE no IN (SELECT no FROM rounds WHERE no <= ? ORDER BY no LIMIT 20)'),
      feedBots: q(`UPDATE accounts SET balance = ${START} WHERE bot = 1 AND balance < ${6 * SOL}`),
      lastRounds: q('SELECT record FROM rounds ORDER BY no DESC LIMIT 200'), lastNo: q('SELECT MAX(no) AS no FROM rounds'),
      meta: q('SELECT value FROM meta WHERE key = ?'), setMeta: q('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
      rename: q('UPDATE accounts SET name = ?, name_key = ? WHERE id = ?'), named: q('SELECT id FROM accounts WHERE name_key = ?'), refill: q('UPDATE accounts SET balance = ? WHERE id = ?'),
      best: q('SELECT id, name, profit, hands FROM accounts WHERE bot = 0 AND hands > 0 ORDER BY profit DESC LIMIT 8'),
      addSession: q('INSERT INTO sessions VALUES (?, ?, ?)'), session: q('SELECT account FROM sessions WHERE token = ? AND expires > ?'),
      renew: q('UPDATE sessions SET expires = ? WHERE token = ? AND expires < ?'),
      endSession: q('DELETE FROM sessions WHERE token = ?'), sweep: q('DELETE FROM sessions WHERE expires <= ?'),
      forget: q('DELETE FROM accounts WHERE bot = 0 AND wallet IS NULL AND hands = 0 AND id NOT IN (SELECT account FROM sessions) AND id NOT IN (SELECT account FROM open_bets)'),
    };
    this.refundOpenBets();
  }

  all(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const out = work(); this.db.exec('COMMIT'); return out; } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* SQLite already did */ }
      throw e;
    }
  }

  /** The server stopped in the middle of a hand. That hand never happened, so the bets go back. */
  refundOpenBets() {
    this.all(() => {
      for (const b of this.q.openBets.all()) this.q.move.run(b.amount, b.account);
      this.q.clearBets.run();
    });
  }

  get(id) { return this.q.get.get(id) ?? null; }
  placeBet(id, amount) { this.all(() => { this.q.move.run(-amount, id); this.q.openBet.run(id, amount); }); }

  addAccount({ name, wallet = null, bot = false, id = randomBytes(6).toString('hex') }) {
    this.q.add.run(id, name, keyOf(name), wallet, bot ? 1 : 0, START, Date.now());
    return this.get(id);
  }

  /** The hand, its payouts, the tie pot and new chips for poor bots are saved together or not at all. */
  closeRound(record) {
    this.all(() => {
      const got = new Map(record.payouts.map((p) => [p.id, p.amount]));
      for (const b of record.bets) {
        const back = got.get(b.id) ?? 0;
        if (back) this.q.move.run(back, b.id);
        if (record.kind === 'win' || record.kind === 'tie') this.q.played.run(back - b.amount, b.id);
      }
      this.q.clearBets.run();
      this.q.saveRound.run(record.no, JSON.stringify(record));
      this.q.prune.run(record.no - this.keepHands);
      // A busy table writes long records. Old ones go early, so that the file never fills the disk.
      if (this.q.used.get().bytes > this.maxBytes) this.q.pruneSome.run(record.no - 200);
      this.q.setMeta.run('pot', record.pot);
      this.q.feedBots.run();
    });
  }

  round(no) { const r = this.q.round.get(no); return r ? JSON.parse(r.record) : null; }
  resume() {
    const history = this.q.lastRounds.all().map((r) => JSON.parse(r.record)).filter((r) => r.hand).slice(0, 120).reverse()
      .map((r) => scoreOf(r.no, r.hand));
    return { round: (this.q.lastNo.get().no ?? 0) + 1, pot: this.q.meta.get('pot')?.value ?? 0, history };
  }

  newSession(account, days = 30) {
    const token = randomBytes(24).toString('base64url');
    this.q.addSession.run(hash(token), account, Date.now() + days * 864e5);
    return token;
  }
  accountOf(token) { return token ? (this.q.session.get(hash(token), Date.now())?.account ?? null) : null; }
  /** Once a day is enough. */
  renew(token, days = 30) { this.q.renew.run(Date.now() + days * 864e5, hash(token), Date.now() + (days - 1) * 864e5); }
  /** Forgets old sign-ins, and guests who never played a hand and can't come back. */
  tidy() { this.all(() => { this.q.sweep.run(Date.now()); this.q.forget.run(); }); }
  /** False if someone else already has this name. Capital letters make no difference. */
  rename(id, name) {
    const owner = this.q.named.get(keyOf(name))?.id;
    if (owner && owner !== id) return false;
    this.q.rename.run(name, keyOf(name), id);
    return true;
  }
  nameTaken(name) { return Boolean(this.q.named.get(keyOf(name))); }
  endSession(token) { if (token) this.q.endSession.run(hash(token)); }
  close() { this.db.close(); }
}
