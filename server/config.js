// Settings come from the environment. Every one has a default, so `npm start` just works.
const env = process.env;
const int = (name, fallback, min, max) => {
  if (env[name] === undefined || env[name] === '') return fallback;
  const n = Number(env[name]);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
};
const oneOf = (name, options) => {
  const v = env[name] || options[0];
  if (!options.includes(v)) throw new Error(`${name} must be one of: ${options.join(', ')}.`);
  return v;
};

export function readConfig() {
  const port = int('PORT', 8788, 0, 65535);
  let origin;
  try { origin = new URL(env.PUBLIC_ORIGIN || `http://localhost:${port}`); } catch { /* below */ }
  if (!origin || !/^https?:$/.test(origin.protocol)) throw new Error('PUBLIC_ORIGIN must be a full address, such as https://your-domain.com.');
  return {
    port,
    host: env.HOST || '127.0.0.1',
    /** The address people type. Sign-in messages and the same-site check use it. */
    origin: origin.origin,
    database: env.DATABASE_PATH || 'baccarat.db',
    bots: int('BOTS', 10, 0, 16),
    /** local: this server's own random numbers. solana: a block made after betting closed. */
    entropy: oneOf('ENTROPY', ['local', 'solana']),
    rpcUrl: env.RPC_URL || 'https://api.mainnet-beta.solana.com',
    /**
     * The header that holds the visitor's address, or null when there is no proxy in front.
     * On Fly.io the last X-Forwarded-For entry is Fly's own address, so it has its own setting.
     */
    addressHeader: { 1: 'x-forwarded-for', true: 'x-forwarded-for', fly: 'fly-client-ip' }[oneOf('TRUST_PROXY', ['0', '1', 'true', 'false', 'fly'])] ?? null,
    /** Older hands are deleted, so the file stops growing. 100,000 is about five weeks. */
    keepHands: int('KEEP_HANDS', 100_000, 200, 1e9),
  };
}
