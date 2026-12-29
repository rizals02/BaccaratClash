// Settings come from the environment. Every one has a default, so `npm start` just works.
import { statSync } from 'node:fs';
import path from 'node:path';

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

/** Is this folder a disk of its own? A container's own disk is wiped at every deploy. */
const isVolume = (dir) => { try { return statSync(dir).dev !== statSync(path.dirname(dir)).dev; } catch { return false; } };

export function readConfig() {
  const port = int('PORT', 8788, 0, 65535);
  /** Fly.io sets this on its machines. Then an app with another name works without other settings. */
  const fly = env.FLY_APP_NAME, database = env.DATABASE_PATH || 'baccarat.db';
  let origin;
  try { origin = new URL(env.PUBLIC_ORIGIN || (fly ? `https://${fly}.fly.dev` : `http://localhost:${port}`)); } catch { /* below */ }
  if (!origin || !/^https?:$/.test(origin.protocol)) throw new Error('PUBLIC_ORIGIN must be a full address, such as https://your-domain.com.');
  return {
    port,
    host: env.HOST || '127.0.0.1',
    /** The address people type. Sign-in messages and the same-site check use it. */
    origin: origin.origin,
    database,
    /** Set only on Fly.io, where a second machine must send its visitors to the first. */
    machine: fly && env.FLY_MACHINE_ID ? { app: fly, id: env.FLY_MACHINE_ID } : null,
    /** true or false in a container, undefined elsewhere. False means that balances last only until the machine restarts. */
    volume: fly || env.IN_CONTAINER ? isVolume(path.dirname(path.resolve(database))) : undefined,
    /** The most bots at the table. Every real person who plays takes the place of one. */
    bots: int('BOTS', 10, 0, 16),
    /** local: this server's own random numbers. solana: a block made after betting closed. */
    entropy: oneOf('ENTROPY', ['local', 'solana']),
    rpcUrl: env.RPC_URL || 'https://api.mainnet-beta.solana.com',
    /**
     * The header that holds the visitor's address, or null when there is no proxy in front.
     * On Fly.io the last X-Forwarded-For entry is Fly's own address, so it has its own setting.
     */
    addressHeader: { 1: 'x-forwarded-for', true: 'x-forwarded-for', fly: 'fly-client-ip' }[oneOf('TRUST_PROXY', fly ? ['fly', '0', '1', 'true', 'false'] : ['0', '1', 'true', 'false', 'fly'])] ?? null,
    /** Older hands are deleted, so the file stops growing. 100,000 is about five weeks. */
    keepHands: int('KEEP_HANDS', 100_000, 200, 1e9),
    /** Hands also go earlier once the file is this big, in MB. The smallest Fly.io volume holds 1000. */
    maxMb: int('MAX_DB_MB', 500, 10, 1e6),
  };
}
