// Signing in with a Solana wallet. The only thing a wallet is ever asked for is a signature on the
// plain text the server sends. Nothing here builds, signs or sends a transaction.
export function walletsHere() {
  const found = [], add = (name, p) => { if (typeof p?.connect === 'function' && typeof p.signMessage === 'function' && !found.some((f) => f.provider === p)) found.push({ name, provider: p }); };
  add('Phantom', window.phantom?.solana); add('Solflare', window.solflare); add('Backpack', window.backpack?.solana ?? window.backpack); add('your wallet', window.solana);
  return found;
}

export async function signInWith({ provider }, act) {
  try {
    const got = await provider.connect();
    const wallet = (got?.publicKey ?? provider.publicKey)?.toString();
    if (!wallet) throw new Error('Your wallet didn’t share an address. Unlock it and try again.');
    const { nonce, message } = await act('wallet/start', { wallet });
    const out = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
    const signature = btoa(String.fromCharCode(...new Uint8Array(out?.signature ?? out)));
    return await act('wallet/finish', { wallet, nonce, signature });
  } catch (e) {
    if (e?.code === 4001 || /reject|cancel|denied/i.test(e?.message ?? '')) throw new Error('You cancelled in your wallet. Nothing was signed.');
    throw e;
  }
}
