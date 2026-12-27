// Small sounds made in the browser. Nothing plays until the first click.
let ctx = null, on = true;
export const setSound = (v) => { on = v; };
export const wake = () => { try { ctx ??= new AudioContext(); ctx.resume(); } catch { /* no sound here */ } };
function tone(freq, to, time, gain, type = 'sine', delay = 0) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + time);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + time);
}
function noise(time, gain, cut) {
  const b = ctx.createBuffer(1, ctx.sampleRate * time, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = cut; g.gain.value = gain;
  s.connect(f).connect(g).connect(ctx.destination); s.start();
}
const SOUNDS = {
  chip: () => { tone(2400, 1700, 0.05, 0.05, 'triangle'); tone(3100, 2300, 0.05, 0.04, 'triangle', 0.045); },
  card: () => noise(0.09, 0.16, 3800),
  clash: () => { noise(0.35, 0.5, 900); tone(150, 42, 0.4, 0.4); },
  win: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.22, 0.09, 'triangle', 0.25 + i * 0.09)),
};
export function play(name) { if (on && ctx?.state === 'running' && !document.hidden) SOUNDS[name](); }
