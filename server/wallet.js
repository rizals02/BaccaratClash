// "Sign in with a Solana wallet": the wallet signs a plain text message, never a transaction.
// It only proves who you are, so your seat follows you to another device.
import { createPublicKey, randomBytes, verify } from 'node:crypto';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58Decode(text) {
  if (typeof text !== 'string' || !text || text.length > 64) return null;
  const bytes = [];
  for (const char of text) {
    let carry = B58.indexOf(char);
    if (carry < 0) return null;
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 255; carry >>= 8; }
    while (carry) { bytes.push(carry & 255); carry >>= 8; }
  }
  for (const char of text) { if (char !== '1') break; bytes.push(0); }
  return Buffer.from(bytes.reverse());
}

// Points of small order: anyone can forge a signature for these, so they prove nothing.
const WEAK = new Set([
  '0000000000000000000000000000000000000000000000000000000000000000', '0100000000000000000000000000000000000000000000000000000000000000',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', 'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
]);

export function walletKey(wallet) {
  const key = base58Decode(wallet);
  if (key?.length !== 32) return null;
  const plain = Buffer.from(key);
  plain[31] &= 127;
  return WEAK.has(plain.toString('hex')) ? null : key;
}

export function signatureOk(message, signature, wallet) {
  const key = walletKey(wallet);
  if (!key || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
  try {
    const spki = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(message), spki, Buffer.from(signature, 'base64'));
  } catch { return false; }
}

/** One-time sign-in messages. The server keeps the exact text, so the browser cannot change it. */
export class Challenges {
  constructor(origin, { ttl = 300_000, cap = 10_000, now = Date.now } = {}) { Object.assign(this, { origin, ttl, cap, now, open: new Map() }); }
  issue(wallet) {
    const now = this.now(), nonce = randomBytes(16).toString('hex');
    for (const [k, v] of this.open) { if (v.expires > now && this.open.size < this.cap) break; this.open.delete(k); }
    const message = [
      `${new URL(this.origin).host} wants you to sign in with your Solana account:`, wallet, '',
      'Sign in to Baccarat Clash. This only proves the wallet is yours. It costs nothing and cannot move your tokens or SOL.', '',
      `URI: ${this.origin}`, 'Version: 1', 'Chain ID: mainnet', `Nonce: ${nonce}`,
      `Issued At: ${new Date(now).toISOString()}`, `Expiration Time: ${new Date(now + this.ttl).toISOString()}`,
    ].join('\n');
    this.open.set(nonce, { wallet, message, expires: now + this.ttl });
    return { nonce, message };
  }
  /** Works once. Returns true only for the wallet the message was made for. */
  take(nonce, wallet, signature) {
    const c = this.open.get(nonce);
    this.open.delete(nonce);
    return Boolean(c) && c.wallet === wallet && c.expires > this.now() && signatureOk(c.message, signature, wallet);
  }
}
