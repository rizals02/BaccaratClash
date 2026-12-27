// npm run check -- 12 [http://localhost:8788]   Works a finished hand out again on your own computer.
import { checkRound } from '../web/core/table.js';

const [no, site = 'http://localhost:8788'] = process.argv.slice(2);
if (!/^\d+$/.test(no ?? '')) { console.error('Say which hand: npm run check -- 12'); process.exit(1); }
const res = await fetch(new URL(`/api/round/${no}`, site));
const r = await res.json();
if (!res.ok) { console.error(r.error); process.exit(1); }
const c = checkRound(r);
const say = (ok, text) => console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
say(c.seedOk, 'the secret matches the fingerprint in the record');
say(c.betsOk, 'the bets match their fingerprint and the totals');
if (r.hand) say(c.handOk, `the cards and the winner follow from the secret, the bets and ${r.entropy}`);
say(c.payOk, r.hand ? 'the payouts and the tie pot are right' : 'the hand was cancelled and every bet went back');
console.log('This checks the record against itself. Only a page that was open during the hand can tell that the fingerprint was not swapped later.');
process.exit(c.ok ? 0 : 1);
