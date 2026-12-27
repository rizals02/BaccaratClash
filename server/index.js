import { readConfig } from './config.js';
import { createApp } from './app.js';

let config, app;
try { config = readConfig(); } catch (e) { console.error(e.message); process.exit(1); }
try {
  // Bets on the table are refunded at the next start, so stopping here loses nothing.
  app = createApp(config, { onFatal: () => setTimeout(() => process.exit(1), 100) });
} catch (e) {
  console.error(/database is locked/.test(e.message) ? `${config.database} is in use. Is the game already running?` : /another version/.test(e.message) ? e.message : e);
  process.exit(1);
}
const port = await app.listen().catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Try PORT=8800 npm start.` : e); process.exit(1); });
console.log(`Baccarat Clash is running: http://localhost:${port}`);
console.log(`Bots: ${config.bots}. Draws use ${config.entropy === 'solana' ? 'Solana blocks' : 'this server’s random numbers'}. Practice SOL only.`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.stop().then(() => process.exit(0)));
