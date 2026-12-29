// The scoreboard baccarat players read: the bead plate, the big road and the three roads made from it.
// The roads are pure functions. The drawing is one inline SVG per screen, without a library.
const NAMES = { player: 'Ram', banker: 'Bull', tie: 'Tie' };
const ROWS = 6;

/** Puts marks on a six row grid. The same `key` goes down, a new one starts a column, and a run that is blocked turns right (the dragon tail). */
function lay(marks, key) {
  const taken = new Set();
  let start = -1, x = 0, y = 0, last = null;
  for (const m of marks) {
    if (!last || last[key] !== m[key]) { while (taken.has(`${++start},0`)); x = start; y = 0; }
    else if (x === start && y < ROWS - 1 && !taken.has(`${x},${y + 1}`)) y++;
    else x++;
    taken.add(`${x},${y}`);
    last = Object.assign(m, { x, y });
  }
  return marks;
}

/** [{ x, y, winner, ties, pair, natural }]. Ties count on the hand before them. Ties before the first win wait for it, as a cell of their own (winner 'tie') until it comes. */
export function bigRoad(history) {
  const marks = [];
  let early = 0;
  for (const h of history) {
    if (h.winner !== 'tie') { marks.push({ winner: h.winner, ties: early, pair: h.pair ?? 0, natural: Boolean(h.natural) }); early = 0; }
    else if (marks.length) marks.at(-1).ties++;
    else early++;
  }
  if (early) marks.push({ winner: 'tie', ties: early, pair: 0, natural: false });
  return lay(marks, 'winner');
}

/**
 * Big Eye Boy, Small Road and Cockroach Pig: [{ x, y, red }] each. They compare the newest column of
 * the big road, as it is before any right turn, with the ones 1, 2 or 3 further back. Red means the
 * shoe repeats itself and blue that it does not. The colours say nothing about Ram or Bull.
 */
export function derived(history) {
  const roads = { eye: [], small: [], pig: [] }, h = [0]; // h[c]: how long column c is, counted from 1
  let last = null;
  for (const { winner } of history) {
    if (winner === 'tie') continue;
    if (winner !== last) { h.push(0); last = winner; }
    const c = h.length - 1, r = ++h[c];
    Object.values(roads).forEach((road, i) => {
      const k = i + 1;
      if (c >= k + (r === 1 ? 2 : 1)) road.push({ red: r === 1 ? h[c - 1] === h[c - 1 - k] : h[c - k] !== r - 1 });
    });
  }
  for (const road of Object.values(roads)) lay(road, 'red');
  return roads;
}

/* --- drawing --------------------------------------------------------------------------- */
const INK = {
  bg: 'var(--r-bg,light-dark(#FFFBEF,#140D0A))', line: 'var(--r-line,light-dark(#EADFC6,#33261F))', ink: 'var(--r-ink,light-dark(#2A1C15,#FFF3D6))',
  player: 'var(--r-ram,light-dark(#1F55E0,#5B93FF))', banker: 'var(--r-bull,light-dark(#D5301F,#FF5F50))', tie: 'var(--r-tie,light-dark(#0B7F4C,#2BD596))',
};
INK.now = `color-mix(in srgb,${INK.ink} 15%,${INK.bg})`;
const n = (v) => +v.toFixed(2);
const circle = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
/** A path given as numbers between letters, scaled by r around x, y. */
const shape = (d, x, y, r, flip = 1) => d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, a, b) => `${n(x + a * r * flip)} ${n(y + b * r)}`);
// Bull: two horns that bend up and out. Ram: one horn that rolls in, seen from the side.
const HORN = 'M.22,-.9C.62,-1,.86,-1.1,.88,-1.52C1.26,-1.1,1.12,-.72,.74,-.5Z', CURL = 'M.62,-.72C1.1,-.98,1.42,-.42,1.2,-.05C1.08,.12,.88,.04,.95,-.18';

/** Collects path data per pen, so a full shoe is a dozen elements and not a thousand. */
class Sheet {
  constructor(w, h) { Object.assign(this, { w, h, pens: new Map(), text: '' }); }
  /** z orders the pens. No width means fill. */
  put(z, color, width, d, glow = false) {
    const id = `${z}|${color}|${width}`;
    const pen = this.pens.get(id) ?? { z, color, width, glow, d: '' };
    pen.d += d;
    this.pens.set(id, pen);
  }
  print(x, y, size, text, color, halo = 0) {
    this.text += `<text x="${n(x)}" y="${n(y + size * 0.35)}" style="font-size:${n(size)}px;fill:${INK[color]}${halo ? `;stroke:${INK.bg};stroke-width:${n(halo)};paint-order:stroke` : ''}">${text}</text>`;
  }
  out(label) {
    const pens = [...this.pens.values()].sort((a, b) => a.z - b.z);
    const one = ({ color, width, d }, more = '') => `<path d="${d}" style="${width ? `fill:none;stroke:${INK[color]};stroke-width:${n(width)};stroke-linecap:round` : `fill:${INK[color]}`}${more}"/>`;
    // The light of the screen, in the dark only: on paper these are transparent.
    const glow = pens.filter((p) => p.glow).map(({ color, width, d }) => `<path d="${d}" style="fill:${width ? 'none' : 'inherit'};stroke:light-dark(transparent,${INK[color]});stroke-width:${n((width || 0) + this.h / 40)};opacity:.16"/>`).join('');
    return `<svg ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} width="${n(this.w)}" height="${n(this.h)}" viewBox="0 0 ${n(this.w)} ${n(this.h)}" style="display:block;background:${INK.bg}">`
      + pens.filter((p) => p.z < 0).map((p) => one(p, ';shape-rendering:crispEdges')).join('') + glow + pens.filter((p) => p.z >= 0).map((p) => one(p)).join('')
      + `<g text-anchor="middle" style="font-family:Figtree,system-ui,sans-serif;font-weight:800">${this.text}</g></svg>`;
  }
}

/** A six row grid in a box of the sheet. at(col, row) is the middle of a cell. */
function grid(sheet, { x, y, w, h, cols }, line = 1) {
  const cw = w / cols, ch = h / ROWS;
  let d = '';
  for (let i = 0; i <= cols; i++) d += `M${n(x + i * cw)} ${n(y)}v${n(h)}`;
  for (let i = 0; i <= ROWS; i++) d += `M${n(x)} ${n(y + i * ch)}h${n(w)}`;
  sheet.put(-2, 'line', line, d);
  return { cols, s: Math.min(cw, ch), at: (c, r) => [x + (c + 0.5) * cw, y + (r + 0.5) * ch], light: (c, r) => sheet.put(-3, 'now', 0, `M${n(x + c * cw)} ${n(y + r * ch)}h${n(cw)}v${n(ch)}h${n(-cw)}z`) };
}

/** How many columns to leave out on the left: the newest mark always shows, and as much of a long tail as fits beside it. */
export function skip(road, cols) {
  if (!road.length) return 0;
  const last = road.at(-1).x, end = Math.max(...road.map((m) => m.x));
  return Math.max(0, last - (cols - 2), Math.min(end - (cols - 1), last - 4));
}

function pairs(sheet, pair, x, y, r, size) {
  // Casinos put the red one top left. There it would hide a horn, so here it is bottom left.
  for (const [bit, side, s] of [[2, 'banker', -1], [1, 'player', 1]]) if (pair & bit) {
    const px = x + s * r * 0.78, py = y + r * 0.78;
    sheet.put(5, 'bg', 0, circle(px, py, size * 1.5));
    sheet.put(6, side, 0, circle(px, py, size));
  }
}

function drawBeads(sheet, box, history) {
  const g = grid(sheet, box), from = Math.max(0, Math.ceil(history.length / ROWS) - box.cols) * ROWS;
  history.slice(from).forEach((h, i, all) => {
    const c = Math.floor(i / ROWS), row = i % ROWS, r = g.s * 0.35, [x, cy] = g.at(c, row), y = cy + r * 0.14;
    if (i === all.length - 1) g.light(c, row);
    sheet.put(1, h.winner, 0, circle(x, y, r), true);
    if (h.winner === 'banker') sheet.put(2, 'banker', 0, shape(HORN, x, y, r) + shape(HORN, x, y, r, -1), true);
    if (h.winner === 'player') for (const s of [1, -1]) { sheet.put(3, 'bg', r * 0.44, shape(CURL, x, y, r, s)); sheet.put(4, 'player', r * 0.24, shape(CURL, x, y, r, s)); }
    pairs(sheet, h.pair ?? 0, x, y, r, r * 0.3);
    // Under 9 px nobody can read the number. The scorecard has it.
    if (r * 1.45 >= 8) sheet.print(x, y, r * 1.45, h.winner === 'banker' ? h.b : h.p, 'bg');
  });
}

/** One mark of the big road in a cell of size s. */
function ring(sheet, m, x, cy, s) {
  const r = s * 0.32, pen = s * 0.12, y = cy + r * 0.12;
  if (m.winner !== 'tie') sheet.put(1, m.winner, pen, circle(x, y, r), true);
  if (m.winner === 'banker') sheet.put(2, 'banker', 0, shape(HORN, x, y, r) + shape(HORN, x, y, r, -1));
  if (m.winner === 'player') sheet.put(2, 'player', pen * 0.8, shape('M1,0C1,.7,.1,.6,.2,.05C.25,-.2,.5,-.2,.5,0', x, y, r));
  if (m.ties) {
    const slash = shape('M-1.25,1.25L1.25,-1.25', x, y, r);
    sheet.put(3, 'bg', pen * 1.9, slash);
    sheet.put(4, 'tie', pen, slash);
    if (m.ties > 1) sheet.print(x, y, r * 1.6, m.ties, 'ink', pen * 1.4);
  }
  pairs(sheet, m.pair, x, y, r, r * 0.3);
}

function drawBig(sheet, box, road, from = skip(road, box.cols)) {
  const g = grid(sheet, box);
  road.forEach((m, i) => {
    const c = m.x - from;
    if (c < 0 || c >= box.cols) return;
    if (i === road.length - 1) g.light(c, m.y);
    ring(sheet, m, ...g.at(c, m.y), g.s);
  });
}

function drawSmall(sheet, box, road, kind, from = skip(road, box.cols)) {
  const g = grid(sheet, box, 0.5), r = g.s * 0.31;
  for (const m of road) {
    const c = m.x - from, [x, y] = g.at(c, m.y), color = m.red ? 'banker' : 'player';
    if (c < 0 || c >= box.cols) continue;
    if (kind === 'eye') sheet.put(1, color, g.s * 0.17, circle(x, y, r));
    else if (kind === 'small') sheet.put(1, color, 0, circle(x, y, r * 1.15));
    else sheet.put(1, color, g.s * 0.2, `M${n(x - r)} ${n(y + r)}L${n(x + r)} ${n(y - r)}`);
  }
}

const countOf = (history) => history.reduce((c, h) => (c[h.winner]++, c), { player: 0, banker: 0, tie: 0 });
function say(history) {
  const c = countOf(history), last = history.at(-1);
  return last ? `Last ${history.length} hands: Ram ${c.player}, Bull ${c.banker}, tie ${c.tie}. The newest is ${last.winner === 'tie' ? `a tie at ${last.p}` : `${NAMES[last.winner]}, ${Math.max(last.p, last.b)} to ${Math.min(last.p, last.b)}`}.` : 'Scoreboard, no hands yet';
}

/** The room inside an element's padding. The fallback is for one that is not on screen yet. */
function room(el, w, h) {
  const s = getComputedStyle(el), px = (side) => parseFloat(s[`padding${side}`]) || 0;
  return [el.clientWidth - px('Left') - px('Right') || w, el.clientHeight - px('Top') - px('Bottom') || h];
}

/** The display on the wall. It fills el, always shows the newest hands and never scrolls. Draw it again when el changes size. */
export function drawWall(el, history, { derived: more = true } = {}) {
  const [w, h] = room(el, 480, 130), sheet = new Sheet(w, h), bead = h / ROWS;
  const beads = Math.max(3, Math.min(ROWS * 3.5, Math.round((w * 0.24) / bead))), left = beads * bead;
  const top = more ? (h * 2) / 3 : h, cols = Math.max(6, Math.round((w - left) / (top / ROWS)));
  drawBeads(sheet, { x: 0, y: 0, w: left, h, cols: beads }, history);
  drawBig(sheet, { x: left, y: 0, w: w - left, h: top, cols }, bigRoad(history));
  let rules = `M${n(left)} 0v${n(h)}`;
  if (more) {
    // Two small columns to a big one, so the lines of the small roads run on from those above.
    const small = (w - left) / cols / 2;
    let from = 0;
    Object.entries(derived(history)).forEach(([kind, road], i) => {
      const to = Math.round((cols * 2 * (i + 1)) / 3);
      drawSmall(sheet, { x: left + from * small, y: top, w: (to - from) * small, h: h - top, cols: to - from }, road, kind);
      if (i) rules += `M${n(left + from * small)} ${n(top)}v${n(h - top)}`;
      from = to;
    });
    rules += `M${n(left)} ${n(top)}h${n(w - left)}`;
  }
  sheet.put(-1, 'line', 2, rules);
  el.innerHTML = sheet.out(say(history));
}

/** The big scorecard. Call it when el is on screen (after showModal), so that it can scroll to the newest hands. */
export function drawCard(el, history) {
  const [w] = room(el, 900, 0), wide = w >= 640, gap = wide ? 18 : 12, road = bigRoad(history), more = derived(history);
  const S = wide ? 28 : 24, D = wide ? 15 : 13, small = wide ? (w - 2 * gap) / 3 : (w - gap) / 2, out = [], ends = [];
  const beads = Math.ceil(history.length / ROWS), plate = wide ? Math.max(6, Math.min(beads, 9)) * S : w;
  /** One road in its own strip. Whole columns fill it, and it scrolls if the road has more of them. newest: how many it takes to show the last mark. */
  const strip = (name, width, size, need, newest, draw) => {
    const fit = Math.round(width / size), cols = Math.max(fit, need), cell = width / fit, sheet = new Sheet(cols * cell, cell * ROWS);
    draw(sheet, { x: 0, y: 0, w: sheet.w, h: sheet.h, cols });
    ends.push((newest - fit) * cell);
    out.push(`<section class="road" style="width:${n(width)}px"><h3 style="margin:0 0 6px;font-size:15px;line-height:1.3">${name}</h3><div class="road-strip" tabindex="0" role="group" aria-label="${name}" style="overflow:auto hidden;overscroll-behavior-x:contain;border-radius:6px;box-shadow:0 0 0 1px ${INK.line}">${sheet.out()}</div></section>`);
  };
  const line = (name, width, size, marks, draw) => strip(name, width, size, Math.max(0, ...marks.map((m) => m.x + 2)), (marks.at(-1)?.x ?? 0) + 2, draw);
  strip('Bead plate', plate, S, beads, beads, (s, box) => drawBeads(s, box, history));
  line('Big road', wide ? w - plate - gap : w, S, road, (s, box) => drawBig(s, box, road, 0));
  line('Big eye boy', wide ? small : w, D, more.eye, (s, box) => drawSmall(s, box, more.eye, 'eye', 0));
  line('Small road', small, D, more.small, (s, box) => drawSmall(s, box, more.small, 'small', 0));
  line('Cockroach pig', small, D, more.pig, (s, box) => drawSmall(s, box, more.pig, 'pig', 0));

  // The counts are the key to the marks as well.
  const c = countOf(history), key = (label, count, mark) => {
    const icon = new Sheet(20, 20);
    mark(icon);
    return `<span style="display:inline-flex;align-items:center;gap:6px">${icon.out().replace(`background:${INK.bg}`, 'flex:none')}${label} <b>${count}</b></span>`;
  };
  const wins = ['player', 'banker', 'tie'].map((k) => key(NAMES[k], c[k], (s) => ring(s, { winner: k, ties: k === 'tie' ? 1 : 0, pair: 0 }, 10, 10, 20)));
  const pair = [['player', 1], ['banker', 2]].map(([k, bit]) => key(`${NAMES[k]} pair`, history.filter((h) => h.pair & bit).length, (s) => s.put(1, k, 0, circle(10, 10, 3.5))));
  el.innerHTML = `<p class="road-count" style="display:flex;flex-wrap:wrap;gap:4px 18px;margin:0 0 ${gap}px;font-variant-numeric:tabular-nums">${[...wins, ...pair].join('')}</p>`
    + `<div style="display:flex;flex-wrap:wrap;gap:${gap}px">${out.join('')}</div>`
    + `<p class="road-note" style="margin:${gap}px 0 0;font-size:14px;opacity:.8">In the last three roads, red means the board repeats a pattern and blue means it breaks one. They don’t stand for Bull and Ram.</p>`;
  el.querySelectorAll('.road-strip').forEach((s, i) => { s.scrollLeft = Math.max(0, ends[i]); });
}
