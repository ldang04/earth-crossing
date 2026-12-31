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

let noise: AudioBuffer | null = null;
/** A breath of muffled noise that swells and fades, with no pitch and no edge to it: a soft sole, not a tap. */
function hush(at: number, swell: number, length: number, below: number, gain: number) {
  if (!ctx || !out || muted || ctx.state !== "running") return;
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.Q.value = 0.3;
  // It closes as it fades, the way a real footfall loses its brightness first.
  f.frequency.setValueAtTime(below, t);
  f.frequency.exponentialRampToValueAtTime(below * 0.45, t + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.setTargetAtTime(gain, t, swell / 3);
  g.gain.setTargetAtTime(0, t + swell, (length - swell) / 4);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 1.5, length + 0.1);
}

/** What a foot comes down on, as far as the ear can tell. */
export type Footing = "stone" | "grass" | "sand";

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
  /** One footfall, meant to be felt more than heard. One foot leads and the other barely sounds, so a run is a lope and not a rattle. */
  step: (on: Footing, hurry: number, foot: "left" | "right", loud = 1) => {
    const v = loud * (0.75 + Math.random() * 0.5) * (foot === "left" ? 1 : 0.3) * (1 + hurry * 0.15);
    const p = 0.85 + Math.random() * 0.3;
    // Nobody walks like a clock.
    const at = Math.random() * 0.018;
    if (on === "grass") { hush(at, 0.022, 0.13, 420 * p, 0.42 * v); hush(at + 0.012, 0.035, 0.15, 1900 * p, 0.05 * v); }
    else if (on === "sand") { hush(at, 0.03, 0.16, 520 * p, 0.38 * v); hush(at + 0.01, 0.04, 0.17, 1500 * p, 0.05 * v); }
    else hush(at, 0.014, 0.11, 480 * p, 0.55 * v);
  },
  blow: () => { puff(0, 0.5, 700, 0.8); [880, 1109, 1319, 1760].forEach((f, i) => note(f, 0.45 + i * 0.07, 0.3, 0.35, "triangle")); },
};
