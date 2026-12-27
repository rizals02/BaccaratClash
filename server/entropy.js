// The number that decides a hand. It must not exist yet when betting closes.
import { randomBytes } from 'node:crypto';

export const localEntropy = async (_round, announce) => {
  announce('this server');
  return { text: `local:${randomBytes(32).toString('hex')}`, label: 'this server' };
};

/** How many slots after the lock the deciding block is. A slot is about 0.4 seconds. */
export const SLOT_GAP = 5;

/**
 * Uses the hash of a Solana block. The slot is announced to every player before that block is
 * made. Slots without a block are skipped. This only reads the chain: no wallet, key or money.
 */
export function solanaEntropy(rpcUrl, { fetch = globalThis.fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), giveUpMs = 15_000, now = Date.now } = {}) {
  const call = async (method, params) => {
    const res = await fetch(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`RPC answered ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`RPC: ${body.error.message}`);
    return body.result;
  };
  const commitment = 'confirmed';
  return async (_round, announce) => {
    const asked = now(), until = asked + giveUpMs;
    const retry = async (work) => {
      for (;;) {
        let error = new Error('No block in time');
        try { const got = await work(); if (got !== null && got !== undefined) return got; } catch (e) { error = e; }
        if (now() > until) throw error;
        await wait(400);
      }
    };
    // 'processed' is the newest slot the node knows of, so the target is still ahead of it.
    const target = (await retry(() => call('getSlot', [{ commitment: 'processed' }]))) + SLOT_GAP;
    announce(`Solana slot ${target}`);
    const slot = await retry(async () => (await call('getBlocks', [target, target + 40, { commitment }]))[0]);
    const block = await retry(() => call('getBlock', [slot, { commitment, transactionDetails: 'none', rewards: false, maxSupportedTransactionVersion: 0 }]));
    if (typeof block.blockhash !== 'string' || !block.blockhash) throw new Error('The block has no hash');
    // A node that has fallen behind would announce a slot that already has a block. Block times are
    // whole seconds and can be a few seconds off, so this allows 5.
    if (!block.blockTime || block.blockTime * 1000 < asked - 5000) throw new Error('The RPC node is behind the network');
    return { text: `solana:${slot}:${block.blockhash}`, label: `Solana block ${slot}` };
  };
}
