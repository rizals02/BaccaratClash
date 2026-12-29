// The scorecard baccarat players keep: a grid of six rows.
const COLOR = { player: '#1f45d8', banker: '#c9241a', tie: '#0b7a4d' };

/** Same winner goes down, a new winner starts a new column. A long run turns right at the bottom. */
export function bigRoad(history) {
  const cells = [], taken = new Set();
  let last = null, start = -1, x = 0, y = 0, early = 0;
  for (const h of history) {
    if (h.winner === 'tie') { if (last) last.ties++; else early++; continue; }
    if (last && last.winner === h.winner) {
      if (y < 5 && !taken.has(`${x},${y + 1}`) && last.y === y && !last.turned) y++;
      else { x++; h.turned = true; }
    } else {
      start++;
      while (taken.has(`${start},0`)) start++;
      x = start; y = 0;
    }
    last = { x, y, winner: h.winner, ties: early, turned: Boolean(last && last.winner === h.winner && (last.turned || x !== last.x)) };
    early = 0;
    taken.add(`${x},${y}`);
    cells.push(last);
  }
  return cells;
}

export function drawRoads(el, history) {
  const S = 28, wide = el.clientWidth || 800;
  const beadCols = Math.max(6, Math.min(12, Math.floor(wide / S / 3)));
  const beads = history.slice(-(beadCols * 6 - ((history.length > beadCols * 6 - 1) ? 6 - (history.length % 6 || 6) : 0)));
  const road = bigRoad(history.map((h) => ({ winner: h.winner })));
  const cols = Math.max(Math.ceil(wide / S) - beadCols, (road.length ? Math.max(...road.map((c) => c.x)) : 0) + 3);
  const W = (beadCols + cols) * S, H = 6 * S;
  let grid = '';
  for (let i = 1; i < beadCols + cols; i++) grid += `M${i * S} 0V${H}`;
  for (let i = 1; i < 6; i++) grid += `M0 ${i * S}H${W}`;
  const at = (n) => n * S + S / 2;
  const bead = beads.map((h, i) => `<circle cx="${at(Math.floor(i / 6))}" cy="${at(i % 6)}" r="11.500" fill="${COLOR[h.winner]}"/><text x="${at(Math.floor(i / 6))}" y="${at(i % 6) + 5}">${{ player: 'R', banker: 'B', tie: 'T' }[h.winner]}</text>`).join('');
  const ring = road.map((c) => {
    const cx = at(c.x + beadCols), cy = at(c.y);
    return `<circle cx="${cx}" cy="${cy}" r="9.500" fill="none" stroke="${COLOR[c.winner]}" stroke-width="4"/>` + (c.ties ? `<path d="M${cx - 9} ${cy + 9}L${cx + 9} ${cy - 9}" stroke="${COLOR.tie}" stroke-width="4"/>` : '');
  }).join('');
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><path d="${grid}" stroke="#d9d7e6" fill="none"/><path d="M${beadCols * S} 0V${H}" stroke="#17143a" stroke-width="2"/><g fill="#fff" text-anchor="middle" font-family="Figtree,sans-serif" font-weight="700" font-size="14">${bead}</g>${ring}</svg>`;
  if (el.scrollWidth > wide + S && road.length) el.scrollLeft = Math.max(0, at(road.at(-1).x + beadCols) - wide + 3 * S);
}
