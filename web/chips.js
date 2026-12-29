// The chips on the felt: a stack for everyone who bet, chips flying in, the losing ones swept to the
// winners, and everything going home. One canvas. Each frame follows from the last message and the clock.
import { mulDiv, winOf } from './core/money.js';
import { SOL } from './core/table.js';

export const hueOf = (id) => { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (Math.imul(h, 2654435761) >>> 0) % 360; };

/** Chips are counted in tenths of a SOL. Colour and spots are only seen if a picture is missing. */
const LOOK = { 50: ['#FFC23D', '#1D1A2B'], 10: ['#1D1A2B', '#FFC23D'], 5: ['#8B3FD1', '#FFF6E3'], 2: ['#F08A24', '#FFF6E3'], 1: ['#F4E8CF', '#C9A46A'] };
const UNITS = [50, 10, 5, 2, 1], CHANGE = { 50: [10, 10, 10, 10, 10], 10: [5, 5], 5: [2, 2, 1], 2: [1, 1] };
/** How thick a chip is, compared to its width. */
const THICK = 0.15;
/** Highest stack of a bet, the same with its winnings on top, a column of the heap, and a column of the shared pile, which grows PILE chips at a time. */
const HIGH = 10, TALL = 12, HEAP = 6, PILE = 4, CROWD = 8;
const AIR = 6, GAP = 60, HOP = 430;
/** The result, in ms after it starts. */
const SWEEP = 700, PAY = 1300, PAID = 2300, LEAVE = 2600, CLEAN = 3300, REFUND = 1000;
const FELT = { cream: '#FFF3D6', amber: '#FFC23D', brown: '#2A1C15' };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, q) => a + (b - a) * q;
const inOut = (q) => (q < 0.5 ? 4 * q ** 3 : 1 - (2 - 2 * q) ** 3 / 2);
/** A number from -1 to 1 that is always the same for the same chip. */
const wobble = (n) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
/** Lamports as SOL, never rounded up. */
const sol = (n, digits = 4) => (Math.floor(n / (SOL / 10 ** digits)) / 10 ** digits).toLocaleString('en-US', { maximumFractionDigits: digits });
const brief = (n) => sol(n, n >= SOL / 100 ? 2 : 4);
const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

/** An amount in real chips, the biggest first. Something always shows, even for less than the smallest chip. */
function chipsOf(amount, most = HIGH) {
  let left = Math.floor(amount / (SOL / 10));
  const out = [];
  for (const u of UNITS) for (; left >= u && out.length < most; left -= u) out.push(u);
  return out.length ? out : [1];
}

/** Used until the picture is there, and for good if it never comes. */
function plainChip([face, spot]) {
  const c = sheet(240, 210), x = c.getContext('2d');
  for (let i = 22; i >= 0; i--) {
    x.save(); x.translate(120, 93 + i); x.scale(1, 0.77);
    x.beginPath(); x.arc(0, 0, 118, 0, 7); x.fillStyle = face; x.fill();
    x.lineWidth = 34; x.strokeStyle = spot; x.setLineDash([40, 39.3]); x.beginPath(); x.arc(0, 0, 101, 0, 7); x.stroke();
    if (i) { x.setLineDash([]); x.beginPath(); x.arc(0, 0, 118, 0, 7); x.fillStyle = '#0000001c'; x.fill(); }
    else { x.setLineDash([]); x.lineWidth = 7; x.beginPath(); x.arc(0, 0, 74, 0, 7); x.stroke(); }
    x.restore();
  }
  return c;
}

/** Cuts away the empty border, so that a chip is as wide as the table asks for. */
function trim(pic) {
  const w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height, all = sheet(w, h), x = all.getContext('2d', { willReadFrequently: true });
  x.drawImage(pic, 0, 0);
  const { data } = x.getImageData(0, 0, w, h);
  let l = w, r = -1, t = h, b = -1;
  for (let i = 3, n = 0; i < data.length; i += 4, n++) if (data[i] > 100) { const px = n % w, py = (n / w) | 0; if (px < l) l = px; if (px > r) r = px; if (py < t) t = py; b = py; }
  if (r < l) throw new Error('empty picture');
  const out = sheet(r - l + 1, b - t + 1);
  out.getContext('2d').drawImage(all, -l, -t);
  return out;
}

/** Halves a picture until it is nearly right. One big step would look rough in some browsers. */
function shrink(pic, w, h) {
  while (pic.width > w * 2) { const half = sheet(pic.width / 2, pic.height / 2), x = half.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(pic, 0, 0, half.width, half.height); pic = half; }
  const out = sheet(w, h), x = out.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(pic, 0, 0, w, h);
  return out;
}

export class Chips {
  constructor(canvas) {
    Object.assign(this, { canvas, ctx: canvas.getContext('2d'), t: null, o: null, key: '', people: new Map(), busy: 0, dirty: true, air: [], last: 0, heard: 0, lands: [], art: {}, chip: {}, tags: new Map(), things: [], shades: [], plan: null, onLand: () => {} });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    for (const u of UNITS) {
      this.art[u] = trim(plainChip(LOOK[u]));
      const pic = new Image();
      pic.onload = () => { try { this.art[u] = trim(pic); this.fit(); } catch { /* the plain one stays */ } };
      pic.src = new URL(`art/chip-${u / 10}.webp`, import.meta.url);
    }
    // Text drawn before the font is there would keep the wrong one.
    document.fonts?.load('700 12px Figtree').then(() => { this.tags.clear(); this.dirty = true; }, () => {});
  }

  /** Where everything stands, in CSS pixels. Call it on every resize. */
  layout(o) {
    this.o = o;
    const { canvas } = this, d = clamp(devicePixelRatio || 1, 1, 2), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    this.d = d; this.w = canvas.clientWidth; this.h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    this.fit();
  }

  /** Makes the pictures in exactly the size they are drawn in, and reads the measures off them. */
  fit() {
    if (!this.o) return;
    const { d } = this, w = Math.round(this.o.size * d), s = this.s = w / d;
    // Seen from an angle e, a chip is sin(e) + THICK * cos(e) times as high as it is wide.
    const e = Math.asin(clamp(this.art[10].height / this.art[10].width / Math.hypot(1, THICK))) - Math.atan(THICK);
    this.tilt = Math.sin(e); this.deep = s * this.tilt / 2; this.step = Math.max(1, Math.round(s * THICK * Math.cos(e) * d)) / d;
    for (const u of UNITS) this.chip[u] = shrink(this.art[u], w, w * this.art[u].height / this.art[u].width);
    const r = Math.round(w * 0.75), shade = this.shade = sheet(r * 2, r * 2), x = shade.getContext('2d'), g = x.createRadialGradient(r, r, r * 0.35, r, r, r);
    g.addColorStop(0, 'rgba(10,12,8,1)'); g.addColorStop(0.45, 'rgba(10,12,8,.62)'); g.addColorStop(1, 'rgba(10,12,8,0)');
    x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2);
    this.tags.clear();
    this.seats = { player: this.places('player', 'banker'), banker: this.places('banker', 'player') };
    for (const p of this.people.values()) p.home = null;
    for (const side of ['player', 'banker']) this.sit(side, 0, true);
    this.plan = null; this.dirty = true;
  }

  /**
   * Finds room in a zone for `max` stacks, the shared pile and a label for each. The rows are
   * shifted by half a place, around my own stack, so that nobody stands right behind anybody.
   */
  places(side, other) {
    const { o, s, deep, step } = this, z = o.zones[side], m = o.mine[side], away = Math.sign(z.x + z.w / 2 - o.zones[other].x - o.zones[other].w / 2) || 1;
    const max = o.max ?? 6, names = z.w >= 230, lh = names ? 17 : 15, hang = names ? 2 : -s * 0.1, half = names ? 31 : 21;
    const under = deep + hang + lh, need = deep * 2 + step * 2 + hang + lh + 2, front = z.y + z.h - under - 1;
    let best = { cells: [] };
    for (let rows = 1; rows <= 3 && best.cells.length <= max; rows++) {
      const pitch = rows > 1 ? Math.min((front - z.y - deep - step) / (rows - 1), need + s * 0.3) : 0, clear = rows === 1 || pitch >= need;
      if (rows > 1 && pitch < lh + 4) break;
      const least = names ? (clear ? 74 : s + 36) : clear ? Math.max(43, s * 1.3) : s + 24;
      for (let w = Math.max(least, s * 2.9); w >= least; w--) {
        const cells = [];
        for (let r = 0; r < rows; r++) for (let c = -8; c <= 8; c++) {
          const x = m.x + (c + (r % 2 ? 0 : 0.5)) * w, y = front - r * pitch;
          if (x < z.x + half || x > z.x + z.w - half || (Math.abs(x - m.x) < w * 0.4 && y + under > m.y - deep - step * 3)) continue;
          cells.push({ x, y, r, far: away * (x - z.x - z.w / 2), room: r && !clear ? Math.min(w - 4, w - s + 26) : w - 4 });
        }
        if (cells.length > best.cells.length) best = { cells, w };
        if (cells.length > max) break;
      }
    }
    const { cells, w } = best, last = Math.max(...cells.map((c) => c.r)), back = cells.filter((c) => c.r === last).sort((a, b) => b.far - a.far);
    const slots = cells.filter((c) => cells.length === 1 || c !== back[0]).sort((a, b) => a.far + a.r * w * 0.6 - b.far - b.r * w * 0.6).slice(0, max);
    // The pile is as wide as the space it has: up to its neighbour on one side and the edge on the other.
    const at = back[0] ?? { x: z.x + z.w / 2, y: front }, inside = back[1] ? Math.abs(at.x - back[1].x) - s / 2 - 3 : z.w, outside = away > 0 ? z.x + z.w - at.x : at.x - z.x;
    const cols = clamp(Math.floor((Math.min(inside, z.w / 2) + outside) / (s * 1.02)), 1, 3);
    const pile = { room: at.room, x: at.x + away * ((names ? 0 : 4) + Math.max(0, cols * s * 0.51 - inside) - Math.max(0, cols * s * 0.51 - outside)), y: at.y, cols };
    return { slots, pile, away, names, lh, hang, front };
  }

  /** The newest state of the table. Cheap, and safe to call as often as messages come. */
  set(t, meId, now) {
    const key = `${t.run}:${t.no}`, before = this.t;
    if (key !== this.key) {
      // Opening the page in the middle of a hand is not a rush of new bets.
      this.still = !before || before.run !== t.run || before.no !== t.no - 1;
      this.key = key; this.people.clear(); this.air = []; this.lands = []; this.last = 0; this.busy = 0; this.dirty = true;
    }
    if (before?.phase !== t.phase || before?.startedAt !== t.startedAt) {
      this.dirty = true; this.plan = null;
      if (t.phase === 'lock') this.busy = Math.max(this.busy, t.startedAt + 420);
      if (t.phase === 'result') this.busy = t.startedAt + CLEAN + 60;
    }
    this.t = t;
    // Bets that only turn up after betting closed were missed. They are simply there, too.
    const still = this.still || t.phase !== 'bet', grew = { player: false, banker: false };
    for (const b of t.bets) {
      const mine = b.id === meId;
      let p = this.people.get(b.id);
      if (p && p.amount === b.amount && p.mine === mine) continue;
      if (!p) this.people.set(b.id, p = { id: b.id, side: b.side, mine, amount: 0, old: 0, chips: [], n: hueOf(b.id), slot: null, move: null });
      // The page can learn who I am after it has seen my bet.
      if (p.mine !== mine) { p.mine = mine; p.slot = p.move = p.home = null; this.plan = null; }
      p.name = b.name;
      if (b.amount > p.amount) this.add(p, b.amount, now, still);
      grew[b.side] = this.dirty = true;
    }
    for (const side in grew) if (grew[side] && this.o) this.sit(side, now, still);
    this.still = false;
  }

  /** Puts more chips on a bet. */
  add(p, amount, now, still) {
    let fly = !still;
    const more = chipsOf(amount - p.amount), top = p.chips.length + more.length;
    // Too high: change the old chips for bigger ones, and if that is not enough, all of them.
    if (top > HIGH && p.chips.length) p.chips = chipsOf(p.amount).map((u) => ({ u, at: 0, dur: 0 }));
    const all = p.chips.length + more.length > HIGH ? chipsOf(amount) : null, fresh = all ? all.splice(-Math.min(2, more.length)) : more;
    if (all) p.chips = all.map((u) => ({ u, at: 0, dur: 0 }));
    p.old = p.amount; p.amount = amount;
    let at = now;
    if (fly && !p.mine) {
      at = Math.max(now, this.last + GAP, this.air.length >= AIR ? this.air.at(-AIR) : 0);
      // In a rush nobody waits long: the rest is simply there a moment later.
      if (at > now + 900) { at = now + 450 + wobble(p.n) * 400; fly = false; } else this.last = at;
    }
    const gap = Math.min(GAP, 300 / fresh.length), calm = this.calm.matches;
    fresh.forEach((u, i) => {
      const chip = { u, at: fly && !calm ? at + i * gap : 0, dur: fly && !calm ? 460 + wobble(p.n + i) * 40 : 0 };
      if (!fly && !still && !calm) chip.at = at;
      p.chips.push(chip);
      if (still) return;
      const end = calm ? now : chip.at + chip.dur;
      p.shown = i ? p.shown : end;
      this.busy = Math.max(this.busy, end + 170);
      this.lands.push({ at: end, bet: { id: p.id, side: p.side, amount, name: p.name, mine: p.mine, chip: u / 10 } });
    });
    if (fly && !p.mine) { this.air.push(at + 500 + gap * (fresh.length - 1)); if (this.air.length > 40) this.air.splice(0, 20); }
  }

  /** Gives the biggest bets a place of their own. Whoever has one keeps it until a bigger bet needs it. */
  sit(side, now, still) {
    const n = this.seats[side].slots.length, held = Array(n).fill(null), rest = [];
    for (const p of this.people.values()) if (p.side === side && !p.mine) { if (p.slot !== null && p.slot >= 0 && p.slot < n && !held[p.slot]) held[p.slot] = p; else rest.push(p); }
    const move = (p, to) => { p.move = still || p.slot === null ? null : { from: p.slot, at: now }; p.slot = to; if (to < 0) p.piled = now; if (p.move) this.busy = Math.max(this.busy, now + 340); };
    for (const p of rest.sort((a, b) => b.amount - a.amount)) {
      let i = held.indexOf(null);
      if (i < 0 && n) {
        i = held.reduce((low, q, k) => (q.amount <= held[low].amount ? k : low), 0);
        if (held[i].amount >= p.amount) i = -1; else move(held[i], -1);
      }
      if (i !== p.slot) move(p, i);
      if (i >= 0) held[i] = p;
    }
  }

  spot(p, slot = p.slot) { return p.mine ? this.o.mine[p.side] : this.seats[p.side].slots[slot] ?? this.seats[p.side].pile; }
  /** The place at the rail where someone sits: mine is the purse. */
  rail(p) {
    const seat = p.mine ? this.o.purse : this.o.seat?.(p.id, p.side);
    if (seat) return seat;
    const { x } = this.seats[p.side].pile, near = [...this.o.from].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
    return near[p.n % Math.max(1, Math.ceil(near.length / 2))] ?? this.o.purse;
  }
  /** Where chip number i of the shared pile lies: side by side, a few high, and then higher. */
  pileAt(side, i) {
    const { pile, away } = this.seats[side], c = Math.floor(i / PILE) % pile.cols, tier = Math.floor(i / (PILE * pile.cols));
    const off = pile.cols === 2 ? [-0.51, 0.51][c] : [0, 1.02, -1.02][c];
    return { x: pile.x + off * away * this.s, y: pile.y, z: tier * PILE + i % PILE };
  }

  /** Draws the table at this moment. Returns false when nothing moves. */
  draw(now) {
    if (!this.t || !this.o || !this.w) return false;
    if (this.lands.length) {
      const due = this.lands.filter((l) => l.at <= now);
      this.lands = this.lands.filter((l) => l.at > now);
      // Not for chips that landed while the page was hidden, and not ten at once.
      for (const l of due) if (now - l.at < 250 && (l.bet.mine || l.at - this.heard >= 40 || l.at < this.heard)) { this.heard = l.at; this.onLand(l.bet); }
    }
    const moving = now < this.busy;
    if (!moving && !this.dirty) return false;
    this.dirty = moving;
    this.things.length = this.shades.length = 0;
    this.notes = []; this.rings = [];
    if (this.t.phase === 'result') this.result(now - this.t.startedAt); else this.betting(now);
    this.paint();
    return moving;
  }

  /* --- one frame ---------------------------------------------------------------- */
  /** A chip on or above the felt. (x, y) is the point on the felt under it, z its height in chips. */
  put(u, x, y, z, { a = 1, r = 0, q = 1, up = false } = {}) { this.things.push({ u, x, y, z, a, r, q, up, k: y + z * 0.001 }); }
  shadow(x, y, high, a = 1) { this.shades.push({ x: x + high * this.step * 0.3, y: y + high * this.step * 0.12, w: this.s * 1.36 + high * this.step * 0.5, a }); }
  /** A chip on its way from one place to another, over a low arc. */
  hop(u, from, to, q, { lift = 0.8, spin = 0, a = 1, ease = inOut, shade = true } = {}) {
    const e = ease(q), x = mix(from.x, to.x, e), y = mix(from.y, to.y, e), up = lift * this.s * 4 * q * (1 - q) / this.step, z = mix(from.z ?? 0, to.z ?? 0, e) + up;
    this.put(u, x, y, z, { a, r: spin * Math.sin(Math.PI * q), up: y > this.seats.player.front + 2 || up * this.step > this.s * 0.45 });
    if (shade) this.shades.push({ x: x + z * this.step * 0.3, y: y + z * this.step * 0.12, w: this.s * (1.15 + 0.3 * e), a: a * mix(0.35, 0.75, e) * clamp(1.25 - z / 26, 0.3, 1) });
  }
  /** A chip that just came down gives a little. */
  squash(age) { return age >= 0 && age < 150 && !this.calm.matches ? 1 - 0.17 * Math.sin(Math.PI * age / 150) : 1; }
  tag(p, x, y, a = 1) { this.notes.push({ x, y, a, text: p }); }

  betting(now) {
    const { t, s } = this, calm = this.calm.matches;
    const square = t.phase === 'bet' ? 0 : t.phase === 'lock' && !calm ? inOut(clamp((now - t.startedAt) / 380)) : 1;
    const lie = (u, n, i, x, y, q) => this.put(u, x + wobble(n + i * 7) * s * 0.04 * (1 - square), y + wobble(n + i * 13) * s * 0.022 * (1 - square), i, { q });
    for (const side of ['player', 'banker']) {
      const piled = [];
      let shown = 0;
      for (const p of this.people.values()) {
        if (p.side !== side) continue;
        const go = p.move ? clamp((now - p.move.at) / 320) : 1;
        if (p.slot < 0 && go === 1 && !p.mine) { piled.push(p); continue; }
        shown++;
        const to = this.spot(p), was = go < 1 ? this.spot(p, p.move.from) : to, x = mix(was.x, to.x, inOut(go)), y = mix(was.y, to.y, inOut(go));
        let n = 0;
        p.chips.forEach((c, i) => {
          if (now < c.at) return;
          if (now < c.at + c.dur) return this.hop(c.u, (p.home ??= this.rail(p)), { x, y, z: i }, (now - c.at) / c.dur, { lift: 0.75, spin: wobble(p.n + i) * 0.5, ease: (q) => 1 - (1 - q) ** 1.6 });
          n = i + 1;
          lie(c.u, p.n, i, x, y, this.squash(now - c.at - c.dur));
        });
        if (!n) continue;
        this.shadow(x, y, n);
        const first = p.chips[0].at + p.chips[0].dur, show = calm || !first ? 1 : clamp((now - first) / 160);
        if (p.mine) this.rings.push({ x, y, a: show });
        if (go === 1) this.tag(this.name(p, now >= (p.shown ?? 0) ? p.amount : p.old), to.x, to.y, show);
      }
      this.pileUp(side, piled, now, lie, t.counts[side] - shown);
    }
  }

  pileUp(side, piled, now, lie, count) {
    const high = new Map();
    let i = 0;
    for (const p of piled.sort((a, b) => a.piled - b.piled)) for (const [k, c] of p.chips.entries()) {
      if (now < c.at || i >= CROWD * this.seats[side].pile.cols) continue;
      const to = this.pileAt(side, i);
      if (now < c.at + c.dur) { this.hop(c.u, (p.home ??= this.rail(p)), to, (now - c.at) / c.dur, { lift: 0.75, spin: wobble(p.n + k) * 0.5, ease: (q) => 1 - (1 - q) ** 1.6 }); continue; }
      lie(c.u, i * 3 + 5, to.z, to.x, to.y, this.squash(now - c.at - c.dur));
      high.set(to.x, { ...to, n: to.z + 1 });
      i++;
    }
    for (const c of high.values()) this.shadow(c.x, c.y, c.n);
    if (i && count > 0) this.tag(this.crowd(side, piled, count), this.seats[side].pile.x, this.seats[side].pile.y);
  }

  name(p, amount) { return this.seats[p.side].names || p.mine ? { who: p.mine ? 'You' : p.name, sum: sol(amount), mine: p.mine, room: p.mine ? 90 : this.spot(p).room } : { hue: p.n, sum: brief(amount) }; }

  crowd(side, piled, count) { return count === 1 && piled.length === 1 ? this.name(piled[0], piled[0].amount) : count > 99 && !this.seats[side].names ? '99+' : `${count} more`; }

  /* --- the result --------------------------------------------------------------- */
  /** Who gets which chips and when. Worked out once per hand and size, and then only played. */
  makePlan() {
    const { t, o } = this, { kind, winner, potPaid } = t.outcome, stacks = [], flights = [];
    for (const side of ['player', 'banker']) {
      const { pile } = this.seats[side], piled = [];
      let own = 0;
      for (const p of this.people.values()) if (p.side === side) {
        if (p.slot < 0 && !p.mine) { piled.push(p); continue; }
        own += p.amount;
        stacks.push({ side, mine: p.mine, foot: this.spot(p), homes: [this.rail(p)], amount: p.amount, label: this.name(p, p.amount), columns: [{ ...this.spot(p), chips: p.chips.map((c) => ({ u: c.u, home: 0 })) }] });
      }
      if (!piled.length) continue;
      const columns = new Map();
      piled.sort((a, b) => a.piled - b.piled).flatMap((p, home) => p.chips.map((c) => ({ u: c.u, home }))).slice(0, CROWD * pile.cols).forEach((c, i) => {
        const at = this.pileAt(side, i);
        if (!columns.has(at.x)) columns.set(at.x, { x: at.x, y: at.y, chips: [] });
        columns.get(at.x).chips.push(c);
      });
      stacks.push({ side, foot: pile, homes: piled.map((p) => this.rail(p)), amount: t.pools[side] - own, label: this.crowd(side, piled, t.counts[side] - stacks.filter((x) => x.side === side).length), columns: [...columns.values()] });
    }
    const all = t.pools.player + t.pools.banker;
    for (const k of stacks) {
      k.count = k.columns.reduce((n, c) => n + c.chips.length, 0);
      k.lost = kind === 'win' && k.side !== winner;
      k.win = kind === 'win' && !k.lost ? winOf(t.pools, k.side, k.amount) : kind === 'tie' ? mulDiv(potPaid, k.amount, all) : 0;
      k.pay = [];
    }
    const paid = stacks.filter((k) => k.win > 0), heap = [];
    /** Chips land on the lowest column of a stack. */
    const land = (k) => { const c = k.columns.reduce((a, b) => (b.chips.length + (b.more ?? 0) < a.chips.length + (a.more ?? 0) ? b : a)); c.more = (c.more ?? 0) + 1; return { x: c.x, y: c.y, z: c.chips.length + c.more - 1 }; };
    const send = (list, sources) => {
      const gap = Math.min(70, (PAID - PAY - HOP - 40) / Math.max(1, list.length - 1));
      list.forEach(({ u, k, to }, i) => sources(i, list).forEach((src, n) => {
        const f = { u, from: src, at: PAY + i * gap + n * 14, to: null, k, n: i };
        if (src.chip) src.chip.gone = f.at;
        flights.push(f);
        f.to = n ? flights.at(-2).to : to ?? land(k);
        f.under = n > 0;
      }));
    };
    if (kind === 'win') {
      const lost = stacks.filter((k) => k.lost), from = lost.flatMap((k) => k.columns.flatMap((c) => c.chips.map(({ u }, z) => ({ u, from: { x: c.x, y: c.y, z }, z }))));
      const n = from.length, cols = clamp(Math.ceil(n / HEAP), 1, 7), per = Math.ceil(n / cols), mid = this.middle(winner, cols);
      from.sort((a, b) => Math.abs(a.from.x - mid.x) - Math.abs(b.from.x - mid.x) || a.z - b.z).forEach((c, i) => {
        const p = mid.spots[Math.floor(i / per)];
        heap.push({ ...c, to: { x: p.x, y: p.y, z: i % per }, col: Math.floor(i / per), late: Math.abs(c.from.x - mid.x), gone: Infinity });
      });
      const far = Math.max(1, ...heap.map((c) => c.late));
      for (const c of heap) c.late = c.late / far * 0.16;
      for (const k of paid) k.pay = chipsOf(k.win, Math.max(3, TALL * k.columns.length - k.count));
      // Small change, until about as many chips go out as came in.
      let total = paid.reduce((sum, k) => sum + k.pay.length, 0);
      for (let go = true; go && total < n - 2;) {
        go = false;
        for (const k of [...paid].sort((a, b) => b.win - a.win)) {
          const i = k.pay.findIndex((u) => CHANGE[u] && k.pay.length + CHANGE[u].length - 1 <= Math.max(3, TALL * k.columns.length - k.count));
          if (i < 0 || total >= n - 2) continue;
          total += CHANGE[k.pay[i]].length - 1; k.pay.splice(i, 1, ...CHANGE[k.pay[i]]); go = true;
        }
      }
      // One chip each in turn, with the table's part in between.
      const outs = [];
      for (let i = 0; i < TALL * 3; i++) for (const k of paid) if (i < k.pay.length) outs.push({ u: k.pay[i], k });
      outs.splice(Math.ceil(outs.length / 3), 0, { u: 1, to: { ...o.pot, z: 0 } });
      outs.splice(Math.ceil(outs.length * 2 / 3), 0, { u: 1, to: { ...o.rack, z: 0 } });
      const columns = mid.spots.map((_, c) => heap.filter((h) => h.col === c));
      let spot = heap.at(-1)?.to ?? mid;
      send(outs, (i, list) => {
        const take = Math.floor((i + 1) * n / list.length) - Math.floor(i * n / list.length), got = [];
        for (let j = 0; j < take; j++) {
          // Rather a chip of the right colour that lies on top, otherwise from the highest column.
          const high = columns.filter((c) => c.length).sort((a, b) => (b.at(-1).u === list[i].u) - (a.at(-1).u === list[i].u) || b.length - a.length)[0];
          if (!high) break;
          const chip = high.pop();
          got.push({ ...(spot = chip.to), chip });
        }
        return got.length ? got : [spot];
      });
    } else if (kind === 'tie' && paid.length) {
      const outs = [];
      for (const k of paid) k.pay = chipsOf(k.win, 3);
      for (let i = 0; i < 3; i++) for (const k of paid) if (i < k.pay.length) outs.push({ u: k.pay[i], k });
      send(outs, () => [{ ...o.pot, z: 0 }]);
    }
    for (const k of paid) k.got = Math.min(PAID, ...flights.filter((f) => f.k === k).map((f) => f.at + HOP));
    for (const k of stacks) k.high = Math.max(...k.columns.map((c) => c.chips.length + (c.more ?? 0)));
    this.stagger(paid.filter((k) => k.win >= SOL / 10_000));
    return { stacks, heap, flights, leave: kind === 'win' || kind === 'tie' ? LEAVE : REFUND };
  }

  /** Where the winnings are written: over each stack, and a line higher where they would run into each other. */
  stagger(paid) {
    const done = [];
    for (const k of paid.sort((a, b) => b.foot.y - a.foot.y || a.foot.x - b.foot.x)) {
      k.text = { win: `+${this.seats[k.side].names || k.mine ? sol(k.win) : brief(k.win)}`, mine: k.mine };
      const pic = this.label(k.text), w = pic.width / this.d - 6, h = pic.height / this.d - 3;
      let y = k.foot.y - this.deep - k.high * this.step - 5 - this.s * 0.2;
      for (const o of [...done].sort((a, b) => b.y - a.y)) if (Math.abs(o.x - k.foot.x) < (o.w + w) / 2 && y > o.y - o.h && y - h < o.y) y = o.y - o.h;
      done.push({ x: k.foot.x, y: k.top = y, w, h });
    }
  }

  /** The heap of lost chips: between the zones, on the losers' side of it, and not on the pot dish. */
  middle(winner, cols) {
    const { o, s, tilt } = this, a = o.zones[winner], b = o.zones[winner === 'player' ? 'banker' : 'player'], to = Math.sign(b.x + b.w / 2 - a.x - a.w / 2) || 1;
    const edge = to > 0 ? a.x + a.w : a.x, gap = Math.max(0, to > 0 ? b.x - edge : edge - b.x - b.w), row = Math.min(3, cols), half = row * s * 0.52;
    const x = edge + to * Math.max(gap / 2, half + s * 0.1), deep = s * tilt * 0.9;
    let y = a.y + a.h / 2 + deep * 0.5;
    if (Math.abs(o.pot.x - x) < half + s && Math.abs(o.pot.y - y) < s * 1.8) y = Math.max(a.y + a.h - s * tilt / 2, o.pot.y + s * 1.4 + (cols > 3 ? deep : 0));
    const spots = [[0, 0], [1, 0], [-1, 0], [0.5, -1], [-0.5, -1], [0.5, 1], [-0.5, 1]].slice(0, cols), cx = spots.reduce((n, p) => n + p[0], 0) / cols;
    return { x, y, spots: spots.map(([c, r]) => ({ x: x + (c - cx) * s * 1.03, y: y + r * deep })) };
  }

  result(el) {
    const calm = this.calm.matches, plan = (this.plan ??= this.makePlan()), { s } = this;
    if (el >= plan.leave + CLEAN - LEAVE) return;
    for (const h of plan.heap) {
      if (el >= h.gone || (calm && el >= SWEEP)) continue;
      const q = clamp(((el - SWEEP) / (PAY - SWEEP) - h.late - h.z * 0.006) / 0.78);
      if (q <= 0) this.put(h.u, h.from.x, h.from.y, h.z);
      else if (q >= 1) this.put(h.u, h.to.x, h.to.y, h.to.z);
      else this.hop(h.u, h.from, h.to, q, { lift: 0.22, shade: !h.z });
      if ((q <= 0 && !h.z) || (q >= 1 && !h.to.z)) this.shadow(q ? h.to.x : h.from.x, q ? h.to.y : h.from.y, 3);
    }
    plan.stacks.forEach((k, i) => {
      if (k.lost) {
        const a = clamp(1 - (el - SWEEP) / 150);
        if (a) this.tag(k.label, k.foot.x, k.foot.y, a);
        if (a && k.mine) this.rings.push({ x: k.foot.x, y: k.foot.y, a });
        return;
      }
      const start = plan.leave + (i % 4) * 30, out = clamp((el - start) / 160);
      if (calm && el >= plan.leave) return;
      const lag = Math.min(9, 60 / k.high);
      for (const c of k.columns) {
        let n = 0;
        const one = ({ u, home }, z, squash) => {
          const q = clamp((el - start - z * lag) / 480);
          n = Math.max(n, z + 1);
          if (!q) return this.put(u, c.x, c.y, z, { q: squash });
          if (q < 1) this.hop(u, { x: c.x, y: c.y, z }, { ...k.homes[home % k.homes.length], z: z * 0.4 }, q, { lift: k.mine ? 0.7 : 0.35, a: clamp((1 - q) * 4), shade: !z });
        };
        c.chips.forEach((chip, z) => one(chip, z, 1));
        for (const f of plan.flights) if (f.k === k && !f.under && f.to.x === c.x && (calm ? el >= PAY : el >= f.at + HOP)) one({ u: f.u, home: f.n }, f.to.z, calm ? 1 : this.squash(el - f.at - HOP));
        if (el < start) this.shadow(c.x, c.y, n);
      }
      const since = calm ? el - PAY : el - k.got, won = k.text && since >= 0, seen = won ? (calm ? 1 : clamp(since / 140)) : 0;
      if (k.mine) {
        this.rings.push({ x: k.foot.x, y: k.foot.y, a: 1 - out });
        if (won && !calm && since < 700) this.rings.push({ x: k.foot.x, y: k.foot.y, a: 1 - since / 700, r: 1 + since / 700 });
      }
      // Other people's names make room for what they won.
      if (out < 1) this.tag(k.label, k.foot.x, k.foot.y, (1 - out) * (k.mine ? 1 : 1 - seen));
      if (won && el < plan.leave + 260) this.notes.push({ x: k.foot.x, y: k.top + (calm ? 0 : (1 - clamp(since / 450)) ** 3 * s * 0.4), a: seen * clamp(1 - (el - plan.leave) / 260), text: k.text, free: true });
    });
    if (calm) return;
    for (const f of plan.flights) {
      const q = (el - f.at) / HOP;
      if (q < 0 || (q >= 1 && (f.k || q > 1.5))) continue;
      if (q >= 1) this.put(f.u, f.to.x, f.to.y, 0, { a: 1 - (q - 1) * 2, q: this.squash(el - f.at - HOP) });
      else this.hop(f.u, f.from, f.to, q, { lift: 0.55 + (f.at % 5) * 0.05, spin: wobble(f.at) * 0.35 });
    }
  }

  /* --- putting it on the canvas ---------------------------------------------------- */
  paint() {
    const { ctx, d, s, deep, step } = this, snap = (v) => Math.round(v * d) / d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    for (const r of this.rings) {
      ctx.globalAlpha = r.a;
      for (const [w, c] of [[s * 0.2, '#FFC23D38'], [Math.max(2, s * 0.065), FELT.amber]]) { ctx.beginPath(); ctx.ellipse(r.x, r.y, s * 0.68 * (r.r ?? 1), s * 0.68 * this.tilt * (r.r ?? 1), 0, 0, 7); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); }
    }
    for (const h of this.shades) { ctx.globalAlpha = h.a * 0.6; ctx.drawImage(this.shade, h.x - h.w / 2, h.y - h.w * this.tilt / 2, h.w, h.w * this.tilt); }
    const chip = (c) => {
      const pic = this.chip[c.u], h = pic.height / d, foot = c.y + deep - c.z * step;
      ctx.globalAlpha = c.a;
      if (c.q === 1 && !c.r) return ctx.drawImage(pic, snap(c.x - s / 2), snap(foot - h), s, h);
      ctx.save(); ctx.translate(c.x, foot); ctx.scale(2 - c.q, c.q); ctx.translate(0, -h / 2); ctx.rotate(c.r); ctx.drawImage(pic, -s / 2, -h / 2, s, h); ctx.restore();
    };
    this.things.sort((a, b) => a.k - b.k);
    for (const c of this.things) if (!c.up) chip(c);
    const label = (n) => {
      const pic = this.label(n.text), w = pic.width / d, h = pic.height / d;
      ctx.globalAlpha = n.a;
      ctx.drawImage(pic, snap(clamp(n.x - w / 2, 2, Math.max(2, this.w - w - 2))), snap(n.free ? n.y - h : n.y + deep + this.seats.player.hang), w, h);
    };
    for (const n of this.notes) if (!n.free) label(n);
    for (const c of this.things) if (c.up) chip(c);
    for (const n of this.notes) if (n.free) label(n);
    ctx.globalAlpha = 1;
  }

  /** A label as a picture, made once. text: 'words', { who, sum }, { hue, sum } or { win }. */
  label(text) {
    const t = typeof text === 'string' ? { sum: text } : text, key = `${t.who ?? ''}|${t.sum ?? ''}|${t.hue ?? ''}|${t.win ?? ''}|${t.mine ?? ''}|${t.room ?? ''}`;
    const old = this.tags.get(key);
    if (old) return old;
    if (this.tags.size > 300) this.tags.clear();
    const { d } = this, seat = this.seats.player, px = seat.names ? 12 : 11, probe = this.ctx, font = (w, n = px) => `${w} ${n}px Figtree, system-ui, sans-serif`;
    const wide = (f, words) => { probe.font = f; return probe.measureText(words).width; };
    let out, x;
    const open = (w, h) => { out = sheet(Math.ceil(w) * d, Math.ceil(h) * d); x = out.getContext('2d'); x.scale(d, d); x.textBaseline = 'middle'; };
    if (t.win) {
      const n = t.mine ? Math.round(px * 1.6) : Math.round(px * 1.2), f = font(800, n), w = wide(f, t.win);
      open(w + 10, n * 1.35);
      x.font = f; x.lineJoin = 'round'; x.lineWidth = n * 0.32; x.strokeStyle = FELT.brown; x.strokeText(t.win, 5, n * 0.7); x.fillStyle = FELT.amber; x.fillText(t.win, 5, n * 0.7);
    } else {
      const bold = font(800), thin = font(600), dot = t.hue === undefined ? 0 : 11, sum = wide(bold, t.sum), pad = seat.names ? 6 : 5, room = (t.room ?? 90) - pad * 2 - sum - 4;
      let who = t.who ?? '';
      while (who.length > 1 && wide(thin, who) > room) who = `${who.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
      const lead = who ? wide(thin, who) + 4 : dot, w = lead + sum + pad * 2, h = seat.lh;
      open(w, h);
      x.beginPath(); x.roundRect(0, 0, Math.ceil(w), h, h / 2); x.fillStyle = `${FELT.brown}cc`; x.fill();
      if (dot) { x.beginPath(); x.arc(pad + 3.5, h / 2, 3.5, 0, 7); x.fillStyle = `hsl(${t.hue} 80% 62%)`; x.fill(); }
      x.fillStyle = FELT.cream;
      if (who) { x.font = thin; x.fillText(who, pad, h / 2 + 0.5); }
      x.font = bold; x.fillText(t.sum, pad + lead, h / 2 + 0.5);
    }
    this.tags.set(key, out);
    return out;
  }
}
