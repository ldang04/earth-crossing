/** Tiny original interface sounds, synthesised on the spot. Silent until the first real gesture. */
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let muted = false;

if (typeof window !== "undefined") {
  const wake = () => {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = 0.16;
      out.connect(ctx.destination);
    }
    void ctx.resume();
  };
  window.addEventListener("pointerdown", wake, { capture: true });
  window.addEventListener("keydown", wake, { capture: true });
}

function note(freq: number, at = 0, length = 0.12, gain = 1, type: OscillatorType = "sine", slide = 1) {
  if (!ctx || !out || muted || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + length + 0.02);
}

function puff(at = 0, length = 0.2, freq = 900, gain = 0.6) {
  if (!ctx || !out || muted || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = gain;
  s.connect(f).connect(g).connect(out);
  s.start(t);
}

export const sound = {
  get muted() {
    return muted;
  },
  set muted(v: boolean) {
    muted = v;
  },
  pop: () => note(520, 0, 0.09, 0.7, "sine", 1.5),
  chat: () => { note(620, 0, 0.09, 0.32); note(830, 0.07, 0.14, 0.26); },
  tap: () => note(380, 0, 0.06, 0.5, "triangle", 0.8),
  place: () => { note(300, 0, 0.1, 0.8, "sine", 0.6); note(780, 0.05, 0.12, 0.35); },
  nope: () => { note(240, 0, 0.1, 0.5, "triangle", 0.85); note(190, 0.09, 0.14, 0.5, "triangle", 0.85); },
  arrive: () => { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.085, 0.3, 0.5, "triangle")); puff(0, 0.4, 1400, 0.35); },
  leave: () => [659, 494].forEach((f, i) => note(f, i * 0.1, 0.22, 0.4, "triangle")),
  ping: () => { note(988, 0, 0.16, 0.5); note(1319, 0.08, 0.26, 0.45); },
  tick: () => note(740, 0, 0.09, 0.7, "triangle"),
  shutter: () => { puff(0, 0.05, 3200, 1.2); puff(0.07, 0.07, 2100, 1); },
  /** Feet landing from a height: a soft thump, fuller the faster it was. */
  land: (speed: number) => { const k = Math.min(1, speed / 16); note(120 - k * 30, 0, 0.14, 0.35 + k * 0.5, "sine", 0.55); puff(0, 0.12 + k * 0.1, 420, 0.3 + k * 0.5); },
  blow: () => { puff(0, 0.5, 700, 0.8); [880, 1109, 1319, 1760].forEach((f, i) => note(f, 0.45 + i * 0.07, 0.3, 0.35, "triangle")); },
};
