// npm run practice   Makes dist/: the same page as a single-player practice table. It needs no server.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
cpSync('web', 'dist', { recursive: true });
const page = readFileSync('dist/index.html', 'utf8');
const out = page.replace('data-mode="live"', 'data-mode="practice"').replace('Baccarat Clash is a multiplayer card game where people bet', 'Baccarat Clash is a card game where you and practice bots bet');
if (out === page) throw new Error('web/index.html changed: data-mode="live" was not found.');
writeFileSync('dist/index.html', out);
console.log('Made dist/. Put it on any static host.');
