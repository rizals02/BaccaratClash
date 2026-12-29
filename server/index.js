import { chownSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { readConfig } from './config.js';
import { createApp } from './app.js';

const quit = (e) => { console.error(e); process.exit(1); };
/** Exit code 0: the host must not start it again by itself. */
const close = (why) => {
  console.log(`${why}: bets go back and the table closes.`);
  // The host kills the process soon anyway. Open bets then go back at the next start.
  setTimeout(() => process.exit(1), 4000).unref();
  app.stop().then(() => process.exit(0), quit);
};
let config, app;
try { config = readConfig(); } catch (e) { quit(e.message); }

// A new volume belongs to root. In a container the server starts as root only to take over that
// folder, and is an ordinary user before it opens the database or a port.
const uid = Number(process.env.RUN_AS_UID);
if (uid && process.getuid?.() === 0) try {
  const dir = path.dirname(path.resolve(config.database));
  for (const file of [dir, ...readdirSync(dir).filter((f) => f.startsWith(path.basename(config.database))).map((f) => path.join(dir, f))]) chownSync(file, uid, uid);
  process.setgroups([uid]); process.setgid(uid); process.setuid(uid);
} catch (e) { quit(e); }

try {
  // Bets on the table are refunded at the next start, so stopping here loses nothing.
  app = createApp(config, { onFatal: () => setTimeout(() => process.exit(1), 100), onSpare: () => close('Another machine has the table and this one is not needed') });
} catch (e) {
  quit(/database is locked/.test(e.message) ? `${config.database} is in use. Is the game already running?`
    : /unable to open|readonly|EACCES|EROFS/.test(e.message) ? `Can’t write to ${config.database}. Check that the folder belongs to the user who runs the server.`
      : /disk is full|ENOSPC/.test(e.message) ? `No room left for ${config.database}. Make the disk bigger, then start again. Nothing is lost.`
        : /another version/.test(e.message) ? e.message : e);
}
const port = await app.listen().catch((e) => quit(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Try PORT=8800 npm start.` : e));
console.log(`Baccarat Clash is running: http://localhost:${port}`);
console.log(`Bots: ${config.bots ? `up to ${config.bots}` : 'none'}. Draws use ${config.entropy === 'solana' ? 'Solana blocks' : 'this server’s random numbers'}. Practice SOL only.`);
if (config.volume === false) console.warn(`Note: ${path.dirname(config.database)} is not a volume, so balances start again whenever this machine stops or a new version is deployed. The README says how to keep them.`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => close(signal));
