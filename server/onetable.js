// Fly.io likes to run two machines, but two machines would be two tables. So the machine with the
// lowest id has the table, and any other sends its visitors there with a "fly-replay" header. After a
// while a spare machine also stops itself. Otherwise Fly would soon stop one of the two, and that could
// be the one with the table.
// https://fly.io/docs/networking/dynamic-request-routing and .../private-networking
import { Resolver } from 'node:dns/promises';

/** The TXT record looks like "id region,id region" and holds only machines that are running. */
const idsIn = (records) => records.map((parts) => parts.join('')).join().split(',').map((m) => m.trim().split(/\s/)[0]).filter((id) => /^[0-9a-z]{6,}$/.test(id));

export class OneTable {
  /** at: the machine that has the table. Until the others are known, that is this one. */
  constructor({ app, id }, lookup = null) {
    const dns = new Resolver({ timeout: 1500, tries: 1 });
    Object.assign(this, { app, id, at: id, misses: 0, since: null, lookup: lookup ?? ((name) => dns.resolveTxt(name)) });
  }
  get away() { return this.at !== this.id; }
  /** For how long, in ms, every single look has shown the other machine and it has answered. */
  get spareFor() { return this.away && this.since !== null ? performance.now() - this.since : 0; }

  /** Returns true if the table moved. */
  async look() {
    const ids = await Promise.resolve().then(() => this.lookup(`vms.${this.app}.internal`)).then(idsIn).catch(() => []);
    const before = this.at;
    if (ids.length) { this.misses = 0; this.at = [...ids, this.id].sort()[0]; }
    // One lost answer must not move the table. After three this machine is on its own.
    else if (++this.misses >= 3) this.at = this.id;
    if (!ids.length || !this.away || this.at !== before) this.since = null;
    if (ids.length && this.away) this.since ??= performance.now();
    return this.at !== before;
  }

  /**
   * The header that sends a request on, or null to answer it here. One that was already sent on, or
   * came back because the other machine did not answer, is never sent again.
   */
  passOn(headers) {
    if (headers['fly-replay-failed']) this.since = null;
    if (!this.away || headers['fly-replay-src'] || headers['fly-replay-failed']) return null;
    return `instance=${this.at};fallback=force_self`;
  }
}
