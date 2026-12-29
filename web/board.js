// The live board: one column of boxes for each moment of betting. The line between blue and red is
// how the SOL is split, so the side with more holds more boxes. Drawn on a canvas, 60 times a second.
const PLAYER = [61, 123, 255], BANKER = [255, 86, 72], TIE = [32, 201, 133];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const hueOf = (id) => { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (Math.imul(h, 2654435761) >>> 0) % 360; };

export class Board {
  constructor(canvas, head) {
    Object.assign(this, { canvas, head, ctx: canvas.getContext('2d'), round: null, cols: [], path: [], pops: [], bits: [], share: 0.5, y: 0.5, v: 0, last: 0 });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.size = new ResizeObserver(() => this.fit());
    this.size.observe(canvas);
    this.fit();
  }

  fit() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * d); this.canvas.height = Math.round(r.height * d);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    const css = getComputedStyle(this.canvas);
    const n = (name) => parseFloat(css.getPropertyValue(name)) || 0;
    this.box = { x: n('--pad'), y: n('--top'), w: this.w * n('--gate') - n('--pad'), h: this.h - n('--top') - n('--bottom') };
    this.colour();
  }

  /** The canvas cannot read CSS colours by itself. Called again when the theme changes. */
  colour() {
    const css = getComputedStyle(this.canvas);
    this.empty = css.outlineColor; this.ink = css.color; this.dark = css.getPropertyValue('--night').trim() === '1';
  }

  /** The newest state of the table, and who just bet. */
  set(t, bets) {
    if (this.round !== `${t.run}:${t.no}`) { this.round = `${t.run}:${t.no}`; this.cols = []; this.path = []; this.pops = []; this.won = null; this.y = this.share = 0.5; this.v = 0; }
    const all = t.pools.player + t.pools.banker;
    this.share = all ? clamp(t.pools.player / all, 0.07, 0.93) : 0.5;
    this.t = t;
    for (const b of bets) this.pops.push({ ...b, at: performance.now(), when: null });
    if (this.pops.length > 60) this.pops.splice(0, this.pops.length - 60);
  }

  win(side) {
    this.won = { side, at: performance.now() };
    if (this.calm.matches || side === 'cancelled') return;
    const c = { player: PLAYER, banker: BANKER, tie: TIE }[side], { x, y, w, h } = this.box;
    for (let i = 0; i < 90; i++) this.bits.push({ x: x + w / 2 + (Math.random() - 0.5) * w * 0.3, y: y + h * 0.5, vx: (Math.random() - 0.5) * 760, vy: -260 - Math.random() * 520, s: 5 + Math.random() * 8, a: Math.random() * 6, va: (Math.random() - 0.5) * 14, c: Math.random() < 0.65 ? c : [255, 207, 92], life: 1.5 + Math.random() * 0.7 });
  }

  draw(now) {
    const { ctx, t, box } = this;
    if (!t || box.w < 40 || box.h < 40) return;
    const clockNow = performance.now(), dt = Math.min(0.05, (clockNow - this.last) / 1000); this.last = clockNow;
    if (this.calm.matches) this.y = this.share;
    else { this.v += ((this.share - this.y) * 26 - this.v * 8.5) * dt; this.y = clamp(this.y + this.v * dt, 0.03, 0.97); }
    ctx.clearRect(0, 0, this.w, this.h);

    const n = clamp(Math.round(box.w / (this.w < 640 ? 28 : 46)), 6, 15), cw = box.w / n, rows = clamp(Math.round(box.h / (cw * 0.8)), 7, 17), ch = box.h / rows, gap = Math.min(6, cw * 0.12);
    const done = t.phase === 'bet' ? clamp((now - t.startedAt) / (t.endsAt - t.startedAt), 0, 1) : 1;
    const at = done * n, col = Math.min(n - 1, Math.floor(at));
    this.cols[col] = this.y;
    const sweep = this.won ? (this.calm.matches ? 1 : clamp((clockNow - this.won.at) / 650, 0, 1)) : 0;
    const winC = this.won && { player: PLAYER, banker: BANKER, tie: TIE }[this.won.side];

    for (let c = 0; c < n; c++) for (let r = 0; r < rows; r++) {
      const x = box.x + c * cw + gap / 2, y = box.y + r * ch + gap / 2, mid = (r + 0.5) / rows, s = c <= col ? this.cols[c] : undefined;
      let fill = this.empty;
      if (s !== undefined) {
        const near = Math.exp(-Math.abs(mid - s) * 5), now1 = c === col && done < 1 ? 1 : 0;
        fill = rgba(mid < s ? PLAYER : BANKER, (this.dark ? 0.16 : 0.12) + near * 0.62 + now1 * 0.12);
      }
      if (winC && (n - c) / n <= sweep) fill = rgba(winC, 0.42 + 0.36 * Math.abs(Math.sin(c * 1.7 + r * 2.3 + clockNow / 420)));
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.roundRect(x, y, cw - gap, ch - gap, Math.min(11, ch * 0.28)); ctx.fill();
    }

    const tip = { x: box.x + done * box.w, y: box.y + this.y * box.h }, big = this.w < 640 ? 17 : 25;
    if (t.phase === 'bet') {
      const p = this.path.at(-1);
      if (!p || (done - p.d) * box.w > 2) this.path.push({ d: done, s: this.y });
    }
    if (!this.won) {
      const trace = (dy) => {
        ctx.beginPath();
        this.path.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](box.x + p.d * box.w, box.y + p.s * box.h + dy));
        ctx.lineTo(tip.x, tip.y + dy);
      };
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const [dy, width, style] of [[-3, 7, rgba(PLAYER, 1)], [3, 7, rgba(BANKER, 1)], [0, 5, '#fff']]) { trace(dy); ctx.lineWidth = width; ctx.strokeStyle = style; ctx.stroke(); }
      this.people(done, box, big);
      this.orb(tip, big, t, now);
    }
    this.confetti(dt);
  }

  /** Whoever bets drops onto the line, on their own side of it. */
  people(done, box, big) {
    const { ctx } = this, now = performance.now(), size = big * 0.72;
    for (const p of this.pops) {
      p.when ??= done;
      const age = (now - p.at) / 1000, up = p.side === 'player' ? -1 : 1, near = this.path.findLast?.((q) => q.d <= p.when) ?? { s: this.y };
      const s = this.calm.matches ? 1 : Math.min(1, age * 5) * (1 + 0.35 * Math.max(0, 0.35 - age));
      const x = clamp(box.x + p.when * box.w, box.x + size, box.x + box.w - size), y = clamp(box.y + near.s * box.h + up * (big + size + 6 + (p.id.length * 7 + hueOf(p.id)) % 26), box.y + size, box.y + box.h - size);
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      ctx.beginPath(); ctx.arc(0, 0, size, 0, 7); ctx.fillStyle = `hsl(${hueOf(p.id)} 80% 62%)`; ctx.fill();
      ctx.lineWidth = p.mine ? 4 : 2.5; ctx.strokeStyle = p.mine ? '#ffcf5c' : '#fff'; ctx.stroke();
      const pic = this.head[p.side], w = size * (p.side === 'player' ? 1.6 : 1.8);
      if (pic.complete && pic.naturalWidth) ctx.drawImage(pic, -w / 2, -size * (p.side === 'player' ? 0.58 : 0.64), w, w * pic.naturalHeight / pic.naturalWidth);
      ctx.restore();
      if (age < 1.5) {
        ctx.globalAlpha = clamp(3 - age * 2, 0, 1); ctx.font = `800 ${this.w < 640 ? 14 : 17}px Figtree, sans-serif`; ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = this.dark ? '#12142e' : '#fff'; ctx.fillStyle = this.ink;
        const ly = clamp(y + up * (size + 14 + age * 12), box.y + 12, box.y + box.h - 4);
        ctx.strokeText(`+${p.label}`, x, ly); ctx.fillText(`+${p.label}`, x, ly); ctx.globalAlpha = 1;
      }
    }
  }

  /** The glossy ball at the end of the line, with the seconds left. */
  orb({ x, y }, r, t, now) {
    const { ctx } = this, left = Math.ceil((t.endsAt - now) / 1000), hurry = t.phase === 'bet' && left <= 5 && !this.calm.matches;
    const s = r * (hurry ? 1 + 0.12 * Math.max(0, Math.sin((now % 1000) / 1000 * Math.PI)) : 1);
    ctx.beginPath(); ctx.arc(x, y, s + 5, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fill();
    const g = ctx.createRadialGradient(x - s * 0.4, y - s * 0.5, s * 0.1, x, y, s * 1.1);
    g.addColorStop(0, '#fff'); g.addColorStop(0.45, '#fff3cf'); g.addColorStop(1, '#ffb52e');
    ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = '#2a1a00';
    if (t.phase === 'bet' && left > 0) {
      ctx.font = `900 ${Math.round(s * 0.92)}px Anybody, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(left, x, y + s * 0.06); ctx.textBaseline = 'alphabetic';
    } else {
      ctx.lineWidth = s * 0.15; ctx.beginPath(); ctx.arc(x, y - s * 0.12, s * 0.24, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(x - s * 0.38, y - s * 0.12, s * 0.76, s * 0.56, s * 0.12); ctx.fill();
    }
  }

  confetti(dt) {
    const { ctx } = this;
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bits) {
      b.vy += 1100 * dt; b.vx *= 0.99; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.globalAlpha = Math.min(1, b.life * 2); ctx.fillStyle = rgba(b.c, 1);
      ctx.beginPath(); ctx.roundRect(-b.s / 2, -b.s / 3, b.s, b.s * 0.66, 2); ctx.fill(); ctx.restore();
    }
  }
}
