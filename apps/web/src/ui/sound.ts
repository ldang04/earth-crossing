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
const hiss = (on: AudioContext) => {
  if (noise) return noise;
  noise = on.createBuffer(1, on.sampleRate * 2, on.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
};
/** A breath of muffled noise that swells and fades, with no pitch and no edge to it: a soft sole, not a tap. */
function hush(at: number, swell: number, length: number, below: number, gain: number) {
  if (!ctx || !out || muted || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  s.buffer = hiss(ctx);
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

type Breath = { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };
/** Rides that can be heard just now: the tyres on the ground, and the air going by. */
const voices = new Map<string, { tyres: Breath; air: Breath }>();
function breath(on: AudioContext, to: AudioNode, type: BiquadFilterType, q: number): Breath {
  const [source, filter, gain] = [on.createBufferSource(), on.createBiquadFilter(), on.createGain()];
  source.buffer = hiss(on);
  source.loop = true;
  filter.type = type;
  filter.Q.value = q;
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(to);
  source.start(0, Math.random() * 1.9);
  return { source, filter, gain };
}
/** Eases toward a level. Unless somebody asks again it fades by itself, so a hidden tab or a closed room never hums on. */
function swell(b: Breath, now: number, freq: number, gain: number) {
  b.filter.frequency.setTargetAtTime(freq, now, 0.12);
  b.gain.gain.cancelScheduledValues(now);
  b.gain.gain.setTargetAtTime(gain, now, 0.1);
  b.gain.gain.setTargetAtTime(0, now + 0.3, 0.1);
  b.source.stop(now + 1.5);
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
  /** A ride rolling by, asked for on every frame it moves: a low murmur and a little wind. No chain, no clicks, no motor. */
  roll: (id: string, on: Footing | "air", speed: number, small: boolean, loud = 1) => {
    if (!ctx || !out || muted || ctx.state !== "running" || speed < 0.3 || loud < 0.01) return;
    let v = voices.get(id);
    if (!v) {
      const made = { tyres: breath(ctx, out, "lowpass", 0.3), air: breath(ctx, out, "bandpass", 0.4) };
      made.air.source.onended = () => voices.get(id) === made && voices.delete(id);
      voices.set(id, (v = made));
    }
    const t = ctx.currentTime;
    const k = Math.min(1, speed / 16);
    // Nothing that rolls is perfectly even.
    const drift = 1 + 0.13 * Math.sin(t * 1.7) + 0.07 * Math.sin(t * 4.3 + 1);
    const [low, full] = { stone: [220, 0.44], grass: [160, 0.52], sand: [280, 0.4], air: [150, 0] }[on];
    swell(v.tyres, t, (low + 230 * k) * (small ? 1.3 : 1), full * k ** 0.8 * drift * loud);
    swell(v.air, t, 420 + 420 * k, 0.15 * k * k * (2 - drift) * loud);
  },
  /** A small round bell, when somebody climbs on. */
  bell: (loud = 1, twice = true) => {
    for (const at of twice ? [0, 0.15] : [0]) {
      note(1175, at, 0.75, 0.2 * loud);
      note(2350, at, 0.4, 0.06 * loud);
      note(3250, at, 0.16, 0.02 * loud);
    }
  },
  blow: () => { puff(0, 0.5, 700, 0.8); [880, 1109, 1319, 1760].forEach((f, i) => note(f, 0.45 + i * 0.07, 0.3, 0.35, "triangle")); },
};
