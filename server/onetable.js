// Fly.io likes to run two machines, but two machines would be two tables. So the machine with the
// lowest id has the table, and any other sends its visitors there with a "fly-replay" header.
// https://fly.io/docs/networking/dynamic-request-routing and .../private-networking
import { Resolver } from 'node:dns/promises';

/** The TXT record looks like "id region,id region" and holds only machines that are running. */
const idsIn = (records) => records.map((parts) => parts.join('')).join().split(',').map((m) => m.trim().split(/\s/)[0]).filter((id) => /^[0-9a-z]{6,}$/.test(id));

export class OneTable {
  /** at: the machine that has the table. Until the others are known, that is this one. */
  constructor({ app, id }, lookup = null) {
    const dns = new Resolver({ timeout: 1500, tries: 1 });
    Object.assign(this, { app, id, at: id, misses: 0, lookup: lookup ?? ((name) => dns.resolveTxt(name)) });
  }
  get away() { return this.at !== this.id; }

  /** Returns true if the table moved. */
  async look() {
    const ids = await Promise.resolve().then(() => this.lookup(`vms.${this.app}.internal`)).then(idsIn).catch(() => []);
    const before = this.at;
    if (ids.length) { this.misses = 0; this.at = [...ids, this.id].sort()[0]; }
    // One lost answer must not move the table. After three this machine is on its own.
    else if (++this.misses >= 3) this.at = this.id;
    return this.at !== before;
  }

  /**
   * The header that sends a request on, or null to answer it here. One that was already sent on, or
   * came back because the other machine did not answer, is never sent again.
   */
  passOn(headers) {
    if (!this.away || headers['fly-replay-src'] || headers['fly-replay-failed']) return null;
    return `instance=${this.at};fallback=force_self`;
  }
}
