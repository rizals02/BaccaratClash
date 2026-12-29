// The sounds of the table, made in the browser: clay chips, stiff cards, felt and wood. Nothing plays until the first click.
let ctx = null, on = true, out = null, hiss = null;

export const setSound = (v) => { on = v; if (out) out.gain.setTargetAtTime(v ? 1 : 0, ctx.currentTime, 0.02); };
export const wake = () => {
  try {
    if (!ctx) { ctx = new AudioContext(); build(); }
    ctx.resume()?.catch?.(() => {});
  } catch { ctx = null; /* no sound here */ }
};

function build() {
  const { sampleRate: rate } = ctx, node = (kind, set) => Object.assign(ctx[`create${kind}`](), set);
  hiss = ctx.createBuffer(1, rate * 2, rate);
  const h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
  out = node('Gain'); out.gain.value = on ? 1 : 0;
  // Takes the edge off, and holds the peaks down when many sounds fall together.
  const soft = node('BiquadFilter', { type: 'lowpass' }), limit = node('DynamicsCompressor');
  soft.frequency.value = 9000; soft.Q.value = 0.3;
  limit.threshold.value = -12; limit.ratio.value = 12; limit.attack.value = 0.002; limit.release.value = 0.12;
  // A small furnished room: a third of a second of dark, quiet echo.
  const echo = ctx.createBuffer(2, rate * 0.35, rate), wet = node('Gain'), room = node('Convolver');
  for (const c of [0, 1]) { const d = echo.getChannelData(c); let low = 0; for (let i = 0; i < d.length; i++) { low += (Math.random() * 2 - 1 - low) * 0.25; d[i] = low * (1 - i / d.length) ** 4; } }
  room.buffer = echo; wet.gain.value = 0.22;
  out.connect(soft); soft.connect(limit); soft.connect(wet).connect(room).connect(limit); limit.connect(ctx.destination);
}

const some = (from, to) => from + Math.random() * (to - from);
/** Up in `rise` seconds, then dying away until `time`. */
function shape(t, gain, rise, time) {
  const g = ctx.createGain();
  g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + time); g.gain.setValueAtTime(0, t + time);
  g.connect(out);
  return g;
}
function tone(t, freq, time, gain, { to = freq, rise = 0.002, type = 'sine' } = {}) {
  const o = ctx.createOscillator();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + time);
  o.connect(shape(t, gain, rise, time)); o.start(t); o.stop(t + time + 0.02);
}
/** Noise through a filter that can move from one pitch to another: a rub, a knock, a rustle. */
function rub(t, freq, time, gain, { to = freq, rise = 0.002, q = 1, type = 'bandpass' } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = hiss; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
  if (to !== freq) f.frequency.exponentialRampToValueAtTime(to, t + time);
  s.connect(f).connect(shape(t, gain, rise, time)); s.start(t, some(0, 2 - time - 0.05)); s.stop(t + time + 0.02);
}
/** One clay chip hitting another: a knock, three short tones that don't fit together, and a little weight. */
function clack(t, gain, v) {
  rub(t, 2600 * v, 0.018, gain * 1.6, { q: 0.8 });
  for (const [f, time, g] of [[1650, 0.055, 0.5], [2730, 0.04, 0.32], [4180, 0.022, 0.12]]) tone(t, f * v, time, gain * g);
  tone(t, 320 * v, 0.05, gain * 0.45, { to: 210 * v });
}
/** A wooden bar struck with a soft mallet. */
function bar(t, freq, gain, time = 0.5) {
  tone(t, freq, time, gain, { rise: 0.004 });
  tone(t, freq * 3.93, time * 0.22, gain * 0.22);
  rub(t, freq * 2, 0.02, gain * 0.35);
}

// t: when it starts. v: a slightly different pitch every time.
const SOUNDS = {
  chip(t, v) { clack(t, 0.26, v); clack(t + some(0.05, 0.065), 0.08, v * 1.05); },
  stack(t, v) { for (let i = 0, at = t; i < 5; i++, at += some(0.038, 0.06)) clack(at, 0.22 * some(0.6, 1) * (1 - i * 0.1), v * (1 + i * 0.025) * some(0.98, 1.02)); },
  slide(t, v) { rub(t, 1300 * v, 0.27, 0.2, { to: 3000 * v, rise: 0.07, q: 0.7 }); rub(t + 0.21, 900 * v, 0.07, 0.15, { rise: 0.01, q: 0.6 }); },
  flip(t, v) { rub(t, 2100 * v, 0.05, 0.13, { to: 3600 * v, rise: 0.02 }); rub(t + 0.07, 1500 * v, 0.045, 0.3, { q: 0.7 }); tone(t + 0.07, 190 * v, 0.07, 0.16, { to: 120 * v }); },
  // Stiff paper gives in small steps, closer together as it bends further.
  peel(t, v) {
    rub(t, 1100 * v, 1.25, 0.036, { to: 2100 * v, rise: 0.6, q: 0.8 });
    for (let at = 0.05, step = 0.13; at < 1.2; at += step * some(0.5, 1.4), step *= 0.93) rub(t + at, some(1500, 3400) * v, some(0.012, 0.03), some(0.03, 0.09), { q: 2 });
  },
  bell(t, v) { for (const [f, time, g] of [[1, 1.5, 0.12], [2.01, 0.9, 0.035], [2.76, 0.55, 0.03], [5.4, 0.16, 0.012]]) tone(t, 932 * v * f, time, g, { rise: 0.004 }); rub(t, 2400, 0.012, 0.05); },
  tick(t, v) { rub(t, 1500 * v, 0.02, 0.22, { q: 2 }); tone(t, 880 * v, 0.045, 0.12, { to: 760 * v }); },
  natural(t, v) { [392, 587, 784].forEach((f, i) => bar(t + i * 0.075, f * v, 0.13 + i * 0.02, 0.5 + i * 0.2)); tone(t + 0.15, 1568 * v, 0.7, 0.025, { rise: 0.05 }); },
  // Two heads meet: horn on horn, and the weight behind it.
  clash(t, v) {
    tone(t, 130 * v, 0.34, 0.42, { to: 52, rise: 0.004 }); rub(t, 420 * v, 0.16, 0.42, { q: 0.7, type: 'lowpass' });
    for (const [f, time, g] of [[540, 0.09, 0.2], [815, 0.06, 0.12], [1290, 0.035, 0.05]]) { tone(t, f * v, time, g); tone(t + 0.028, f * v * 1.12, time, g * 0.5); }
  },
  win(t, v) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bar(t + [0, 0.1, 0.2, 0.34][i], f * v, 0.15, i === 3 ? 0.9 : 0.4)); bar(t + 0.34, 659.25 * v, 0.07, 0.8); },
  lose(t, v) { [[0, 233.08], [0.2, 174.61]].forEach(([at, f]) => { tone(t + at, f * v, 0.55, 0.17, { rise: 0.02, to: f * v * 0.985 }); tone(t + at, f * v * 2, 0.25, 0.03, { rise: 0.02 }); }); },
  sweep(t, v) {
    rub(t, 700 * v, 0.62, 0.18, { to: 1500 * v, rise: 0.22, q: 0.5 });
    for (let at = 0.06; at < 0.58; at += some(0.03, 0.09)) clack(t + at, some(0.015, 0.05), v * some(0.92, 1.1));
    clack(t + 0.62, 0.09, v);
  },
  coins(t, v) {
    for (let i = 0, at = 0; i < 11; i++, at += some(0.04, 0.1)) {
      const f = some(1900, 3100) * v, g = 0.07 * (1 - i * 0.055);
      for (const [m, time, k] of [[1, 0.3, 1], [1.53, 0.2, 0.5], [2.32, 0.09, 0.25]]) tone(t + at, f * m, time, g * k);
      rub(t + at, f, 0.008, g);
    }
  },
};

/** Plays a sound now or delayMs from now. The delay is kept by the audio clock, so a busy page does not make it late. */
export function play(name, delayMs = 0) {
  if (!on || ctx?.state !== 'running' || document.hidden || !Object.hasOwn(SOUNDS, name)) return;
  SOUNDS[name](ctx.currentTime + 0.005 + Math.max(0, delayMs || 0) / 1000, some(0.96, 1.04));
}
