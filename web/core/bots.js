// Practice opponents, always marked as bots. They bet at random moments and know nothing.
import { SOL } from './table.js';

export const BOT_NAMES = ['Kopi', 'Bagas', 'Moss', 'Tuna', 'Rara', 'Biscuit', 'Onde', 'Pip', 'Juno', 'Salak', 'Wren', 'Tempe', 'Hugo', 'Nori', 'Dito', 'Clove'];
const SIZES = [1, 1, 2, 2, 2, 5, 5, 5, 10, 10, 20, 50]; // tenths of a SOL

export class Bots {
  constructor(table, ids, random = Math.random) {
    Object.assign(this, { table, ids, random, no: 0, plan: [] });
  }

  tick() {
    const t = this.table;
    if (t.phase !== 'bet') return;
    if (this.no !== t.no) {
      this.no = t.no;
      const lean = 0.3 + this.random() * 0.4;
      this.plan = this.ids.filter(() => this.random() < 0.7).map((id) => ({
        id, side: this.random() < lean ? 'player' : 'banker', at: t.startedAt + 500 + this.random() * (t.times.bet - 1300),
        amount: SIZES[Math.floor(this.random() * SIZES.length)] * (SOL / 10),
      }));
    }
    const due = this.plan.filter((p) => p.at <= t.now());
    this.plan = this.plan.filter((p) => p.at > t.now());
    for (const p of due) try { t.bet(p.id, p.side, p.amount); } catch { /* the hand closed first */ }
  }
}
