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
/** So many chips are stacked before they are changed for bigger ones: my own, other people's. Then: a stack with its winnings, a column of the heap, the shared pile. */
const MINE = 4, HIGH = 6, TALL = 8, HEAP = 5, CROWD = 8;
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
function chipsOf(amount, most = 10) {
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
    Object.assign(this, { canvas, ctx: canvas.getContext('2d'), t: null, o: null, key: '', people: new Map(), busy: 0, dirty: true, air: [], last: 0, heard: 0, lands: [], art: {}, chip: {}, tags: new Map(), things: [], shades: [], plan: null, head: {}, onLand: () => {} });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    for (const u of UNITS) {
      this.art[u] = trim(plainChip(LOOK[u]));
      const pic = new Image();
      pic.onload = () => { try { this.art[u] = trim(pic); this.fit(); } catch { /* the plain one stays */ } };
      pic.src = new URL(`art/chip-${u / 10}.webp`, import.meta.url);
    }
    for (const [side, name] of [['player', 'ram'], ['banker', 'bull']]) {
      const pic = new Image();
      pic.onload = () => { this.head[side] = pic; this.tags.clear(); this.dirty = true; };
      pic.src = new URL(`art/head-${name}.webp`, import.meta.url);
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
   * The places in a zone, in the order they are taken. One straight row if `max` stacks fit side by
   * side. If not, two rows, shifted by half a place, with room for a label between them. The last
   * place is the outermost one at the back: the shared pile stands there once there are too many.
   */
  places(side, other) {
    const { o, s, deep, step } = this, z = o.zones[side], m = o.mine[side], away = Math.sign(z.x + z.w / 2 - o.zones[other].x - o.zones[other].w / 2) || 1;
    const max = o.max ?? 6, names = z.w / max >= 60, px = names ? clamp(Math.round(s / 6), 12, 14) : 11, lh = px + 5, hang = names ? 2 : -s * 0.08, half = names ? 31 : 21;
    const under = deep + hang + lh, back = z.y + deep + step, least = names ? Math.max(62, s * 1.12) : Math.max(44, s * 1.2), one = Math.min(max, Math.floor(z.w / least));
    // x counts from the outside in.
    const spot = (x, y) => ({ x: away > 0 ? z.x + z.w - x : z.x + x, y, edge: x });
    let cells = [];
    if (one < max) {
      // The front row may come down as far as the top of my own stack.
      const pitch = Math.min(Math.max(z.y + z.h, m.y - deep - step * 2) - under - 1 - back, under + deep + step * 7), room = z.w - half * 2;
      // Where a higher stack would reach the label behind it, they must stand further apart.
      const wide = (pitch - deep - under) / step >= 4.5 ? least : (half + s / 2 - 5) * 2;
      if (pitch >= under + deep + step) for (let a = max; a > 1; a--) for (const b of [a, a - 1]) {
        const w = room / (a === b ? a - 0.5 : a - 1);
        if (a + b > max + 1 || w < wide || a + b <= Math.max(one, cells.length)) continue;
        // Front row first, and the inner places before the outer ones.
        const row = (n, from, y) => Array.from({ length: n }, (_, i) => spot(half + from + i * w, y)).reverse();
        cells = [...row(b, w / 2, back + pitch), ...row(a, 0, back)];
      }
    }
    if (!cells.length) {
      const w = z.w / Math.max(1, one), end = back + under, row = Array.from({ length: Math.max(1, one) }, (_, i) => spot((one - i - 0.5) * w,
        // A little lower if that leaves room for three chips of mine.
        back + clamp(Math.min(z.y + z.h, m.y - deep - step * 3) - end, 0, s * 0.3)));
      // Every second place first: while there are few people, there is room for their names.
      cells = [...row.filter((_, i) => i % 2 === 0 && i < one - 1), ...row.filter((_, i) => i % 2 && i < one - 1), row.at(-1)];
    }
    return { cells, pile: cells.at(-1), away, names, px, lh, hang, half, front: cells[0].y, rows: cells[0].y === cells.at(-1).y ? 1 : 2 };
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
    const more = chipsOf(amount - p.amount), top = p.chips.length + more.length, most = p.mine ? MINE : HIGH;
    // Too high: change the old chips for bigger ones, and if that is not enough, all of them.
    if (top > most && p.chips.length) p.chips = chipsOf(p.amount).map((u) => ({ u, at: 0, dur: 0 }));
    const all = p.chips.length && p.chips.length + more.length > most ? chipsOf(amount) : null, fresh = all ? all.splice(-Math.min(2, more.length)) : more;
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
    const all = this.seats[side].cells.length, rest = [];
    // One place too few: the last one becomes the shared pile.
    let n = 0;
    for (const p of this.people.values()) if (p.side === side && !p.mine) n++;
    n = Math.max(n, (this.t?.counts[side] ?? 0) - ([...this.people.values()].some((p) => p.mine && p.side === side) ? 1 : 0)) > all ? all - 1 : all;
    const held = Array(n).fill(null);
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

  spot(p, slot = p.slot) { return p.mine ? this.o.mine[p.side] : this.seats[p.side].cells[slot] ?? this.seats[p.side].pile; }
  /** The place at the rail where someone sits: mine is the purse. */
  rail(p) {
    const seat = p.mine ? this.o.purse : this.o.seat?.(p.id, p.side);
    if (seat) return seat;
    const { x } = this.seats[p.side].pile, near = [...this.o.from].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
    return near[p.n % Math.max(1, Math.ceil(near.length / 2))] ?? this.o.purse;
  }
  /** How wide a label may be, so that it ends before the next one begins. */
  room(side, foot) {
    const { cells, half, pile, rows } = this.seats[side];
    let room = Math.min(150, (foot.edge + 10) * 2);
    for (const p of this.people.values()) if (p.side === side && !p.mine) { const c = cells[p.slot] ?? pile; if (c !== foot && c.y === foot.y) room = Math.min(room, Math.abs(c.x - foot.x) - 4); }
    return rows > 1 ? Math.min(room, half * 2 + 6) : room;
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
    this.put(u, x, y, z, { a, r: spin * Math.sin(Math.PI * q), up: y > this.seats.player.front + 3 || up * this.step > this.s * 0.45 });
    if (shade) this.shades.push({ x: x + z * this.step * 0.3, y: y + z * this.step * 0.12, w: this.s * (1.15 + 0.3 * e), a: a * mix(0.35, 0.75, e) * clamp(1.25 - z / 26, 0.3, 1) });
  }
  /** A chip that just came down gives a little. */
  squash(age) { return age >= 0 && age < 150 && !this.calm.matches ? 1 - 0.17 * Math.sin(Math.PI * age / 150) : 1; }
  tag(p, x, y, a = 1) { this.notes.push({ x, y, a, text: p }); }

  betting(now) {
    const { t, s } = this, calm = this.calm.matches;
    const square = t.phase === 'bet' ? 0 : t.phase === 'lock' && !calm ? inOut(clamp((now - t.startedAt) / 380)) : 1;
    const lie = (u, n, i, x, y, q, up = false) => this.put(u, x + wobble(n + i * 7) * s * 0.04 * (1 - square), y + wobble(n + i * 13) * s * 0.022 * (1 - square), i, { q, up });
    for (const side of ['player', 'banker']) {
      const piled = [], me = [...this.people.values()].find((p) => p.mine && p.side === side), mine = me ? me.chips.filter((c) => now >= c.at + c.dur).length : 0;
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
          lie(c.u, p.n, i, x, y, this.squash(now - c.at - c.dur), go < 1);
        });
        if (!n) continue;
        this.shadow(x, y, n);
        const first = p.chips[0].at + p.chips[0].dur, show = calm || !first ? 1 : clamp((now - first) / 160);
        if (p.mine) this.rings.push({ x, y, a: show });
        const text = this.name(p, now >= (p.shown ?? 0) ? p.amount : p.old);
        if (go === 1 && (p.mine || !this.hidden(side, to, mine, text))) this.tag(text, to.x, to.y, show);
      }
      this.pileUp(side, piled, now, lie, t.counts[side] - shown, mine);
    }
  }

  /** Is this label behind my own stack of n chips? Then it is not shown: half a name helps nobody. */
  hidden(side, foot, n, text) {
    const m = this.o.mine[side], { hang, lh } = this.seats[side];
    return n > 0 && m.y - this.deep - n * this.step < foot.y + this.deep + hang + lh - 6 && Math.abs(m.x - foot.x) < (this.s + this.label(text).width / this.d) / 2 - 3;
  }

  pileUp(side, piled, now, lie, count, mine) {
    const { pile } = this.seats[side];
    let n = 0;
    for (const p of piled.sort((a, b) => a.piled - b.piled)) for (const [k, c] of p.chips.entries()) {
      if (now < c.at) continue;
      if (now < c.at + c.dur) { this.hop(c.u, (p.home ??= this.rail(p)), { ...pile, z: n }, (now - c.at) / c.dur, { lift: 0.75, spin: wobble(p.n + k) * 0.5, ease: (q) => 1 - (1 - q) ** 1.6 }); continue; }
      if (n < CROWD) { lie(c.u, n * 3 + 5, n, pile.x, pile.y, this.squash(now - c.at - c.dur)); n++; }
    }
    if (!n) return;
    this.shadow(pile.x, pile.y, n);
    const text = { sum: `${count} more`, crowd: side };
    if (!this.hidden(side, pile, mine, text)) this.tag(text, pile.x, pile.y);
  }

  name(p, amount) { return p.mine ? { who: 'You', sum: sol(amount), room: 120 } : { who: this.seats[p.side].names ? p.name : '', sum: amount, hue: p.n, side: p.side, room: this.room(p.side, this.spot(p)) }; }

  /* --- the result --------------------------------------------------------------- */
  /** Who gets which chips and when. Worked out once per hand and size, and then only played. */
  makePlan() {
    const { t, o } = this, { kind, winner, potPaid } = t.outcome, stacks = [], flights = [];
    for (const side of ['player', 'banker']) {
      const { pile } = this.seats[side], piled = [];
      let own = 0, shown = 0;
      for (const p of this.people.values()) if (p.side === side) {
        if (p.slot < 0 && !p.mine) { piled.push(p); continue; }
        own += p.amount; shown++;
        stacks.push({ side, mine: p.mine, foot: this.spot(p), homes: [this.rail(p)], amount: p.amount, label: this.name(p, p.amount), chips: p.chips.map((c) => ({ u: c.u, home: 0 })) });
      }
      if (!piled.length) continue;
      const chips = piled.sort((a, b) => a.piled - b.piled).flatMap((p, home) => p.chips.map((c) => ({ u: c.u, home }))).slice(0, CROWD);
      stacks.push({ side, foot: pile, homes: piled.map((p) => this.rail(p)), amount: t.pools[side] - own, label: { sum: `${t.counts[side] - shown} more`, crowd: side }, chips });
    }
    const all = t.pools.player + t.pools.banker;
    for (const k of stacks) {
      k.high = k.chips.length;
      k.lost = kind === 'win' && k.side !== winner;
      k.win = kind === 'win' && !k.lost ? winOf(t.pools, k.side, k.amount) : kind === 'tie' ? mulDiv(potPaid, k.amount, all) : 0;
      k.pay = [];
    }
    const paid = stacks.filter((k) => k.win > 0), heap = [];
    const send = (list, sources) => {
      const gap = Math.min(70, (PAID - PAY - HOP - 40) / Math.max(1, list.length - 1));
      list.forEach(({ u, k, to, way }, i) => {
        const end = to ?? { ...k.foot, z: k.high++ };
        sources(i, list).forEach((src, n) => {
          const f = { u, from: src, to: end, at: PAY + i * gap + n * 14, k, n: i, way, under: n > 0 };
          if (src.chip) src.chip.gone = f.at;
          flights.push(f);
        });
      });
    };
    if (kind === 'win') {
      const lost = stacks.filter((k) => k.lost), from = lost.flatMap((k) => k.chips.map(({ u }, z) => ({ u, from: { ...k.foot, z }, z })));
      const n = from.length, cols = clamp(Math.ceil(n / HEAP), 1, 7), per = Math.ceil(n / cols), mid = this.heap(cols);
      from.sort((a, b) => Math.abs(a.from.x - mid.x) - Math.abs(b.from.x - mid.x) || a.z - b.z).forEach((c, i) => {
        const p = mid.spots[Math.floor(i / per)];
        heap.push({ ...c, to: { x: p.x, y: p.y, z: i % per }, col: Math.floor(i / per), late: Math.abs(c.from.x - mid.x), gone: Infinity });
      });
      const far = Math.max(1, ...heap.map((c) => c.late));
      for (const c of heap) c.late = c.late / far * 0.16;
      for (const k of paid) k.pay = chipsOf(k.win, Math.max(3, TALL - k.high));
      // Small change, until about as many chips go out as came in.
      let total = paid.reduce((sum, k) => sum + k.pay.length, 0);
      for (let go = true; go && total < n - 2;) {
        go = false;
        for (const k of [...paid].sort((a, b) => b.win - a.win)) {
          const i = k.pay.findIndex((u) => CHANGE[u] && k.pay.length + CHANGE[u].length - 1 <= Math.max(3, TALL - k.high));
          if (i < 0 || total >= n - 2) continue;
          total += CHANGE[k.pay[i]].length - 1; k.pay.splice(i, 1, ...CHANGE[k.pay[i]]); go = true;
        }
      }
      // One chip each in turn. What is left at the end is small: one chip for the table, one or two for the pot.
      const outs = [];
      for (let i = 0; i < TALL; i++) for (const k of paid) if (i < k.pay.length) outs.push({ u: k.pay[i], k });
      const own = outs.length;
      outs.push({ u: 1, to: { ...o.rack, z: 0 }, way: 'rack' }, { u: 1, to: { ...o.pot, z: 0 }, way: 'pot' });
      if (n > 14) outs.push({ u: 1, to: { ...o.pot, z: 0.6 }, way: 'pot' });
      const left = Math.max(0, n - outs.length + own);
      const columns = mid.spots.map((_, c) => heap.filter((h) => h.col === c));
      let spot = heap.at(-1)?.to ?? mid;
      send(outs, (i, list) => {
        const take = i < own ? Math.floor((i + 1) * left / own) - Math.floor(i * left / own) : 1, got = [];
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
    for (const k of stacks) {
      const me = stacks.find((q) => q.mine && q.side === k.side), hides = (n) => me && !k.mine && this.hidden(k.side, k.foot, n, k.label);
      k.bare = me && hides(me.chips.length) ? 2 : me && hides(me.high) ? 1 : 0;
    }
    this.stagger(paid.filter((k) => k.win >= SOL / 10_000));
    return { stacks, heap, flights, leave: kind === 'win' || kind === 'tie' ? LEAVE : REFUND };
  }

  /**
   * Where the winnings are written: over each stack, and a line higher where they would run into each
   * other. Mine stand beside my stack, big, where no name is in the way.
   */
  stagger(paid) {
    const done = [];
    for (const k of paid.sort((a, b) => b.foot.y - a.foot.y || a.foot.x - b.foot.x)) {
      const seat = this.seats[k.side];
      k.text = { win: `+${seat.names || k.mine ? sol(k.win) : brief(k.win)}`, mine: k.mine };
      const pic = this.label(k.text), w = pic.width / this.d - 6, h = pic.height / this.d - 3;
      if (k.mine) { k.at = { x: k.foot.x - seat.away * (this.s * 0.78 + w / 2), y: k.foot.y + h / 2 - this.step }; continue; }
      let y = k.foot.y - this.deep - k.high * this.step - 3 - this.s * 0.1;
      for (const o of [...done].sort((a, b) => b.y - a.y)) if (Math.abs(o.x - k.foot.x) < (o.w + w) / 2 && y > o.y - o.h && y - h < o.y) y = o.y - o.h;
      done.push({ x: k.foot.x, y, w, h }); k.at = { x: k.foot.x, y };
    }
  }

  /** The heap of lost chips. Its front edge is at the point that layout() gave, the rest stands behind, no wider than the gap between the zones. */
  heap(cols) {
    const { o, s, deep } = this, at = o.heap ?? { x: o.pot.x, y: o.pot.y - s }, [a, b] = [o.zones.player, o.zones.banker].sort((p, q) => p.x - q.x);
    const most = clamp(Math.floor((b.x - a.x - a.w) / (s * 1.03)), 1, 4), spots = [];
    for (let r = 0; spots.length < cols; r++) {
      const n = Math.min(cols - spots.length, r % 2 && most > 2 ? most - 1 : most);
      for (let i = 0; i < n; i++) spots.push({ x: at.x + (i - (n - 1) / 2) * s * 1.03, y: at.y - deep - r * deep * 1.8 });
    }
    return { x: at.x, y: at.y - deep, spots };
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
        if (a && k.bare < 2) this.tag(k.label, k.foot.x, k.foot.y, a);
        if (a && k.mine) this.rings.push({ x: k.foot.x, y: k.foot.y, a });
        return;
      }
      const start = plan.leave + (i % 4) * 30, out = clamp((el - start) / 160);
      if (calm && el >= plan.leave) return;
      const lag = Math.min(9, 60 / k.high), { x, y } = k.foot;
      let n = 0;
      const one = ({ u, home }, z, squash) => {
        const q = clamp((el - start - z * lag) / 480);
        n = Math.max(n, z + 1);
        if (!q) return this.put(u, x, y, z, { q: squash });
        if (q < 1) this.hop(u, { x, y, z }, { ...k.homes[home % k.homes.length], z: z * 0.4 }, q, { lift: k.mine ? 0.7 : 0.35, a: clamp((1 - q) * 4), shade: !z });
      };
      k.chips.forEach((chip, z) => one(chip, z, 1));
      for (const f of plan.flights) if (f.k === k && !f.under && (calm ? el >= PAY : el >= f.at + HOP)) one({ u: f.u, home: f.n }, f.to.z, calm ? 1 : this.squash(el - f.at - HOP));
      if (el < start) this.shadow(x, y, n);
      const since = calm ? el - PAY : el - k.got, won = k.text && since >= 0, seen = won ? (calm ? 1 : clamp(since / 140)) : 0;
      if (k.mine) {
        this.rings.push({ x: k.foot.x, y: k.foot.y, a: 1 - out });
        if (won && !calm && since < 700) this.rings.push({ x: k.foot.x, y: k.foot.y, a: 1 - since / 700, r: 1 + since / 700 });
      }
      // With two rows the names make room for what is won in front of them, and so does one behind my growing stack.
      if (out < 1 && k.bare < 2) this.tag(k.label, x, y, (1 - out) * (k.mine || (this.seats[k.side].rows === 1 && !k.bare) ? 1 : 1 - seen));
      if (won && el < plan.leave + 260) this.notes.push({ x: k.at.x, y: k.at.y + (calm ? 0 : (1 - clamp(since / 450)) ** 3 * s * 0.4), a: seen * clamp(1 - (el - plan.leave) / 260), text: k.text, free: true });
    });
    if (calm) return;
    for (const f of plan.flights) {
      const q = (el - f.at) / HOP;
      if (q < 0 || (q >= 1 && (f.k || q > 1.5))) continue;
      // The table's chip slides away over the felt and is gone before it arrives.
      if (f.way === 'rack') { if (q < 1) this.hop(f.u, f.from, f.to, q, { lift: 0.04, a: clamp((0.9 - q) * 2.2) }); }
      else if (q >= 1) this.put(f.u, f.to.x, f.to.y, f.to.z, { a: 1 - (q - 1) * 2, q: this.squash(el - f.at - HOP) });
      else this.hop(f.u, f.from, f.to, q, { lift: f.way ? 0.9 : 0.55 + (f.at % 5) * 0.05, spin: wobble(f.at) * 0.35 });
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
    const label = (n) => {
      const pic = this.label(n.text), w = pic.width / d, h = pic.height / d, seat = this.seats[n.text.crowd ?? 'player'];
      // The label of the pile has nobody on its outer side, so it moves that way.
      const x = n.x + (n.text.crowd ? seat.away * Math.max(0, (w - this.room(n.text.crowd, seat.pile)) / 2) : 0);
      ctx.globalAlpha = n.a;
      ctx.drawImage(pic, snap(clamp(x - w / 2, 2, Math.max(2, this.w - w - 2))), snap(n.free ? n.y - h : n.y + deep + seat.hang), w, h);
    };
    // From the back to the front, each label right after its own row: no label ever lies on a stack.
    for (const n of this.notes) if (!n.free) this.things.push({ note: n, k: n.y + 1 });
    this.things.sort((a, b) => a.k - b.k);
    for (const c of this.things) if (c.note) label(c.note); else if (!c.up) chip(c);
    for (const c of this.things) if (c.up) chip(c);
    for (const n of this.notes) if (n.free) label(n);
    ctx.globalAlpha = 1;
  }

  /**
   * A label as a picture, made once. text: { sum } in words, { who, sum }, { win }, or for a person
   * { who, sum in lamports, hue, side, room }: the whole name if there is room, then a shorter one, then
   * the head of their animal.
   */
  label(t) {
    const key = `${t.who ?? ''}|${t.sum ?? ''}|${t.hue ?? ''}|${t.side ?? ''}|${t.win ?? ''}|${t.mine ?? ''}|${Math.round(t.room ?? 0)}`, old = this.tags.get(key);
    if (old) return old;
    if (this.tags.size > 300) this.tags.clear();
    const { d } = this, { px, lh, names } = this.seats.player, probe = this.ctx, font = (w, n = px) => `${w} ${n}px Figtree, system-ui, sans-serif`;
    const wide = (f, words) => { probe.font = f; return probe.measureText(words).width; };
    let out, x;
    const open = (w, h) => { out = sheet(Math.ceil(w) * d, Math.ceil(h) * d); x = out.getContext('2d'); x.scale(d, d); x.textBaseline = 'middle'; };
    if (t.win) {
      const n = Math.round(px * (t.mine ? 1.8 : 1.15)), f = font(800, n), w = wide(f, t.win);
      open(w + 10, n * 1.35);
      x.font = f; x.lineJoin = 'round'; x.lineWidth = n * 0.32; x.strokeStyle = FELT.brown; x.strokeText(t.win, 5, n * 0.7); x.fillStyle = FELT.amber; x.fillText(t.win, 5, n * 0.7);
    } else {
      const bold = font(800), thin = font(600), pad = names ? 6 : 5, room = t.room ?? 200, size = (words) => wide(thin, words) + 4 + wide(bold, sum) + pad * 2;
      let sum = typeof t.sum === 'number' ? sol(t.sum) : t.sum, who = t.who ?? '', head = 0;
      if (t.hue !== undefined) {
        // A shorter name keeps the word Bot and three letters, or it says nothing.
        const least = /^Bot /.test(who) ? 7 : 3;
        for (let n = who.length - 1; who && size(who) > room; n--) who = n < least ? '' : `${t.who.slice(0, n).trimEnd()}…`;
        if (!who) { head = lh; for (let n = 2; n && head + 3 + wide(bold, sum) + pad > room; n--) sum = sol(t.sum, n) === '0' ? sum : sol(t.sum, n); }
      }
      const lead = head ? head + 3 : pad + (who ? wide(thin, who) + 4 : 0), w = lead + wide(bold, sum) + pad;
      open(w, lh);
      x.beginPath(); x.roundRect(0, 0, Math.ceil(w), lh, lh / 2); x.fillStyle = `${FELT.brown}cc`; x.fill();
      if (head) {
        const pic = this.head[t.side], r = lh / 2;
        x.save(); x.beginPath(); x.arc(r, r, r, 0, 7); x.fillStyle = `hsl(${t.hue} 62% 60%)`; x.fill(); x.clip();
        if (pic) { const pw = lh * (t.side === 'banker' ? 0.88 : 0.96), ph = pw * pic.naturalHeight / pic.naturalWidth, small = shrink(pic, pw * d, ph * d); x.drawImage(small, r - pw / 2, r - ph / 2 + 0.5, pw, ph); }
        x.restore();
      }
      x.fillStyle = FELT.cream;
      if (who) { x.font = thin; x.fillText(who, pad, lh / 2 + 0.5); }
      x.font = bold; x.fillText(sum, lead, lh / 2 + 0.5);
    }
    this.tags.set(key, out);
    return out;
  }
}
