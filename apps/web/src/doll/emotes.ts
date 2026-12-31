import type { EmoteKind } from "@somewhere/shared";
import type { Pose } from "./Doll.ts";
import type { Expression } from "./face.ts";

/** Everything friends can send, and a head tilt that only the dressing room uses. */
export type Emote = EmoteKind | "tilt";

type Timing = {
  /** The best moment, where the gesture is held for a photo. */
  peak: number;
  /** How long it plays. Moods that go on until you walk away have no end of their own. */
  seconds: number;
};
const ON = Infinity;
export const TIMING: Record<Emote, Timing> = {
  wave: { peak: 0.72, seconds: 2.2 }, laugh: { peak: 0.7, seconds: 2.4 }, heart: { peak: 1.3, seconds: 3.4 }, point: { peak: 0.8, seconds: 2.4 }, peace: { peak: 0.9, seconds: 3 },
  cheer: { peak: 0.99, seconds: 2 }, blow: { peak: 0.9, seconds: 1.7 }, tilt: { peak: 0.7, seconds: 1.6 },
  happy: { peak: 0.76, seconds: 2.8 }, surprise: { peak: 0.7, seconds: 1.9 }, blush: { peak: 1.2, seconds: 3.6 }, sad: { peak: 1.3, seconds: ON }, rain: { peak: 1.3, seconds: ON },
  angry: { peak: 0.98, seconds: 3 }, sleepy: { peak: 1.95, seconds: ON }, think: { peak: 1.35, seconds: ON }, idea: { peak: 1.1, seconds: 2.7 }, sing: { peak: 1.25, seconds: ON }, starry: { peak: 1.1, seconds: 3 },
};
/** A mood without an end still finishes in this long when it was begun on the move. */
export const ONCE = 3;

/** Shoulder x, y, z and elbow for the left arm. The right one mirrors it. */
type Reach = readonly [number, number, number, number];
const CHEEK: Reach = [-1.61, -0.48, 0.3, -0.77];
const CHIN: Reach = [-2.01, 0, -0.4, -0.02];
const CHEST: Reach = [-1.14, -1.07, -0.09, -0.86];
const FISTS: Reach = [-1.46, -0.91, 0.03, -0.83];
const ACROSS: Reach = [-1.12, 0, -0.65, 0];
const UP: Reach = [-0.25, 0, 2.62, -0.12];

function arm(w: Pose, side: "L" | "R", [x, y, z, bend]: Reach, k: number) {
  const m = side === "L" ? 1 : -1;
  const to = [x, y * m, z * m];
  w[`arm${side}`] = w[`arm${side}`].map((v, i) => v + (to[i] - v) * k);
  w[`elbow${side}`] += (bend - w[`elbow${side}`]) * k;
}
const arms = (w: Pose, reach: Reach, k: number) => (arm(w, "L", reach, k), arm(w, "R", reach, k));
const ramp = (e: number, from: number, to: number) => {
  const x = Math.max(0, Math.min(1, (e - from) / (to - from)));
  return x * x * (3 - 2 * x);
};
/** Up and down once between two moments. */
const hump = (e: number, from: number, to: number) => (e > from && e < to ? Math.sin(((e - from) / (to - from)) * Math.PI) : 0);

/**
 * Where every joint wants to be `e` seconds into a gesture, and the face that goes with it.
 * Each is a small wind-up, a strong pose and a settle; `k` eases it in and out. Nothing here may be random:
 * every screen has to arrive at the same picture.
 */
export const GESTURES: Record<Emote, (w: Pose, e: number, k: number, side: number) => Expression> = {
  wave(w, e, k) {
    arm(w, "R", [-0.15, 0, 2.55 - Math.sin(e * 11) * 0.1, Math.sin(e * 11) * 0.45 - 0.2], k);
    w.headZ += 0.12 * k;
    return "happy";
  },
  laugh(w, e, k) {
    const b = Math.abs(Math.sin(e * 11));
    w.hipY += b * 0.02 * k;
    w.headX -= (0.16 + b * 0.06) * k;
    arms(w, [-0.95, 0, -0.25, -1.35], k);
    return "laugh";
  },
  heart(w, e, k) {
    // Hands to the heart, and a lift with each one that gets away.
    const beat = Math.max(0, Math.sin(e * 5.2));
    w.hipY += (beat * 0.022 - hump(e, 0, 0.22) * 0.03) * k;
    arms(w, CHEST, k);
    w.roll += Math.sin(e * 2.6) * 0.09 * k;
    w.headZ += (0.1 + Math.sin(e * 2.6) * 0.1) * k;
    w.headX -= 0.06 * k;
    return "love";
  },
  point(w, e, k) {
    arm(w, "R", [-1.62, 0, 0.08, -0.02], k);
    w.lean += 0.07 * k;
    w.hipY += Math.max(0, Math.sin(e * 9)) * 0.016 * k;
    return e < 1.6 ? "happy" : "neutral";
  },
  peace(w, _, k) {
    arm(w, "R", [-1.7, 0, 0.75, -1.5], k);
    w.headZ -= 0.2 * k;
    w.roll -= 0.05 * k;
    return "wink";
  },
  cheer(w, e, k) {
    const hop = Math.max(0, Math.sin(e * 8));
    w.hipY += hop * 0.1 * k;
    arms(w, [-0.1, 0, 2.5, w.elbowL], k);
    w.legL -= hop * 0.2 * k;
    w.legR += hop * 0.2 * k;
    return "laugh";
  },
  tilt(w, _, k, side) {
    w.headZ += 0.38 * k * side;
    w.headY += 0.16 * k * side;
    w.headX -= 0.06 * k;
    return "happy";
  },
  blow(w, e, k) {
    w.lean += 0.26 * k;
    w.headX += (e < 0.6 ? -0.2 : 0.14) * k;
    return e < 0.6 ? "surprise" : "blow";
  },
  happy(w, e, k) {
    const swing = Math.sin(e * 6.2);
    w.hipY += (Math.abs(swing) * 0.05 - hump(e, 0, 0.16) * 0.03) * k;
    arm(w, "L", [-0.35, 0, 1.75 + swing * 0.35, -0.55], k);
    arm(w, "R", [-0.35, 0, 1.75 - swing * 0.35, -0.55], k);
    w.headZ += swing * 0.14 * k;
    w.headX -= 0.08 * k;
    w.roll += swing * 0.07 * k;
    return "beam";
  },
  surprise(w, e, k) {
    // Down for a blink, then up and back in one start, and frozen there.
    w.hipY += (hump(e, 0.08, 0.4) * 0.15 - hump(e, 0, 0.1) * 0.04) * k;
    w.hipZ -= ramp(e, 0.08, 0.32) * 0.14 * k;
    w.lean -= ramp(e, 0.06, 0.2) * 0.3 * k;
    w.headX -= 0.06 * k;
    arms(w, [-0.75, 0, 1.35, -0.75], ramp(e, 0.05, 0.2) * k);
    w.legL += 0.2 * k;
    w.kneeL += 0.12 * k;
    return e < 0.07 ? "blink" : "shock";
  },
  blush(w, e, k) {
    const sway = Math.sin(e * 2.6);
    arms(w, CHEEK, k);
    w.twist += sway * 0.2 * k;
    w.roll += sway * 0.09 * k;
    w.headZ += (0.1 - sway * 0.1) * k;
    w.headX += 0.06 * k;
    w.legL += 0.1 * k;
    w.kneeL += 0.2 * k;
    return "blush";
  },
  sad(w, e, k) {
    // Sobs come in twos, with a breath between.
    const sob = Math.max(0, Math.sin(e * 2.4)) * Math.sin(e * 15);
    w.lean += (0.14 + sob * 0.03) * k;
    w.headX += (0.16 + sob * 0.05) * k;
    w.hipY += (sob * 0.008 - 0.012) * k;
    arms(w, [-0.3, 0, 0.1, -0.12], k);
    return "sad";
  },
  rain(w, e, k) {
    w.lean += (0.22 + Math.sin(e * 1.5) * 0.02) * k;
    w.headX += 0.2 * k;
    w.headY += Math.sin(e * 0.9) * 0.1 * k;
    w.headZ -= 0.07 * k;
    w.hipY -= 0.016 * k;
    arms(w, [-0.42, 0, 0.06, -0.06], k);
    w.legL += 0.12 * k;
    w.legR += 0.12 * k;
    w.kneeL += 0.24 * k;
    w.kneeR += 0.24 * k;
    return "gloomy";
  },
  angry(w, e, k) {
    // One foot stamps, twice a second.
    const stamp = Math.max(0, Math.sin(e * 12.6));
    w.legR += stamp * 0.5 * k;
    w.kneeR += stamp * 0.9 * k;
    w.hipY -= (1 - stamp) * 0.012 * k;
    w.lean += 0.12 * k;
    w.headX += 0.04 * k;
    w.twist += Math.sin(e * 25) * 0.05 * k;
    arms(w, [0.3, 0, 0.62, -1.25], k);
    return "angry";
  },
  sleepy(w, e, k) {
    // Nods lower and lower, then catches itself.
    const u = (e / 2.7) % 1;
    const nod = u < 0.8 ? ramp(u, 0, 0.8) : 1 - ramp(u, 0.8, 1);
    w.headX += (0.04 + nod * 0.24) * k;
    w.headZ += 0.2 * k;
    w.roll += Math.sin(e * 1.16) * 0.05 * k;
    w.lean += (0.03 + nod * 0.06) * k;
    arms(w, [-0.08, 0, 0.14, -0.1], k);
    return "sleepy";
  },
  think(w, e, k) {
    arm(w, "R", CHIN, k);
    arm(w, "L", ACROSS, k);
    w.headZ += (0.15 + Math.sin(e * 1.4) * 0.04) * k;
    w.headY += 0.16 * k;
    w.headX -= 0.06 * k;
    w.legL += Math.max(0, Math.sin(e * 7)) * 0.09 * k;
    return "think";
  },
  idea(w, e, k) {
    // Half a second of wondering makes the answer land.
    const on = ramp(e, 0.38, 0.58);
    arm(w, "R", CHIN, k * (1 - on));
    arm(w, "R", UP, k * on);
    arm(w, "L", [0.2, 0, 0.7, -1.3], k * on);
    w.headZ += (0.14 - on * 0.2) * k;
    w.headX -= on * 0.12 * k;
    w.hipY += hump(e, 0.44, 0.78) * 0.09 * k;
    return e < 0.42 ? "think" : "beam";
  },
  sing(w, e, k) {
    const sway = Math.sin(e * 2.5);
    arm(w, "L", CHEST, k);
    arm(w, "R", [-0.7, 0, 1.5 + sway * 0.2, -0.35], k);
    w.roll += sway * 0.11 * k;
    w.headZ += sway * 0.12 * k;
    w.headX -= 0.13 * k;
    w.hipY += Math.abs(Math.sin(e * 2.5)) * 0.014 * k;
    return Math.sin(e * 6.4) > -0.35 ? "sing" : "love";
  },
  starry(w, e, k) {
    const b = Math.abs(Math.sin(e * 6.5));
    arms(w, FISTS, k);
    w.hipY += (b * 0.026 - hump(e, 0, 0.18) * 0.03) * k;
    w.lean += 0.08 * k;
    w.headX -= 0.14 * k;
    return "starry";
  },
};
