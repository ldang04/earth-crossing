import * as THREE from "three";

export type Expression =
  | "neutral" | "half" | "blink" | "happy" | "laugh" | "surprise" | "blow" | "wink"
  | "love" | "beam" | "shock" | "blush" | "sad" | "gloomy" | "angry" | "sleepy" | "think" | "sing" | "starry";

/** How far the upper lid comes down over an open eye, at its inner and outer corner. */
const LIDS: Partial<Record<Expression, readonly [number, number]>> = { half: [0.55, 0.55], angry: [0.52, 0.1], sad: [0.06, 0.36], gloomy: [0.4, 0.56], blush: [0.02, 0.24] };
/** How far each brow is lifted at its inner and outer end. Fringes hide much of them, so lids and mouths tell the same story. */
const BROWS: Partial<Record<Expression, readonly [number, number]>> = {
  surprise: [0.022, 0.0154], shock: [0.034, 0.026], happy: [0.012, 0.0084], laugh: [0.012, 0.0084], love: [0.012, 0.0084], sing: [0.014, 0.008], beam: [0.018, 0.012], starry: [0.02, 0.012],
  angry: [-0.024, 0.006], sad: [0.012, -0.012], gloomy: [0.006, -0.014], blush: [0.02, -0.004], sleepy: [0.004, -0.004],
};
/** Eyes squeezed shut in a smile, or resting shut. */
const SMILING: readonly Expression[] = ["happy", "laugh", "love"];
const RESTING: readonly Expression[] = ["blink", "blow", "sleepy", "sing"];

const SIZE = 512;
/** The face canvas covers this square of head space, projected from the front. */
export const FACE = { size: 0.42, y: 0.2 };
const cache = new Map<string, THREE.CanvasTexture>();

/** Paints one expression. Colours keep contrast on every skin tone. */
export function faceTexture(eyes: number, mouth: number, blush: string, line: string, expression: Expression): THREE.CanvasTexture {
  const key = [eyes, mouth, blush, line, expression].join();
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d")!;
  const u = SIZE / FACE.size;
  const X = (x: number) => SIZE / 2 + x * u;
  const Y = (y: number) => SIZE / 2 - (y - FACE.y) * u;
  g.lineCap = "round";
  g.lineJoin = "round";

  const cloudy = (color: string, x: number, y: number, r: number, squash: number, alphas: readonly [string, string]) => {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r * u);
    grad.addColorStop(0, color + alphas[0]);
    grad.addColorStop(0.55, color + alphas[1]);
    grad.addColorStop(1, `${color}00`);
    g.save();
    g.translate(X(x), Y(y));
    g.scale(1, squash);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r * u, 0, 7);
    g.fill();
    g.restore();
  };
  const shy = expression === "blush";
  // Moods that colour the whole face lie under everything else, and fade out before the edge of the canvas.
  if (expression === "angry") cloudy("#D8372A", 0, 0.2, 0.2, 0.86, ["78", "60"]);
  if (expression === "gloomy") cloudy("#3E4C78", 0, 0.29, 0.2, 0.62, ["A8", "80"]);
  if (shy) cloudy(blush, 0, 0.142, 0.16, 0.42, ["90", "70"]);
  for (const s of [-1, 1]) {
    if (shy) cloudy(blush, s * 0.13, 0.136, 0.068, 0.8, ["FF", "D8"]);
    else cloudy(blush, s * 0.138, 0.128, 0.045, 0.8, expression === "love" ? ["F0", "B8"] : ["D8", "98"]);
  }

  const ink = "#2A1B18";
  const smiling = SMILING.includes(expression);
  if (shy) {
    // Three quick strokes on each cheek.
    g.strokeStyle = "#B8323A";
    g.lineWidth = 0.0058 * u;
    for (const s of [-1, 1]) for (const o of [-0.022, 0, 0.022]) {
      g.beginPath();
      g.moveTo(X(s * 0.132 + o + 0.007), Y(0.15));
      g.lineTo(X(s * 0.132 + o - 0.007), Y(0.122));
      g.stroke();
    }
  }
  if (expression === "gloomy") {
    g.strokeStyle = "#2C3760B0";
    g.lineWidth = 0.005 * u;
    for (const [x, l] of [[-0.03, 0.03], [-0.01, 0.045], [0.01, 0.036], [0.03, 0.05]]) {
      g.beginPath();
      g.moveTo(X(x), Y(0.262));
      g.lineTo(X(x), Y(0.262 - l));
      g.stroke();
    }
  }
  if (smiling) {
    g.strokeStyle = `${blush}`;
    g.lineWidth = 0.0042 * u;
    for (const s of [-1, 1]) for (const o of [-0.013, 0, 0.013]) {
      g.beginPath();
      g.moveTo(X(s * 0.138 + o + 0.004), Y(0.138));
      g.lineTo(X(s * 0.138 + o - 0.004), Y(0.12));
      g.stroke();
    }
  }
  for (const s of [-1, 1]) {
    // Thinking looks up and away; bashful looks down and aside.
    const look = expression === "think" ? [0.012, 0.014] : shy ? [0.01, -0.006] : [0, 0];
    const x = X(s * 0.083 + look[0]);
    const y = Y(0.198 + look[1]);
    const resting = RESTING.includes(expression);
    if (resting || smiling || (expression === "wink" && s === 1)) {
      g.strokeStyle = ink;
      g.lineWidth = 0.0098 * u;
      g.beginPath();
      if (resting) g.arc(x, y - 0.008 * u, 0.029 * u, 0.25 * Math.PI, 0.75 * Math.PI);
      else g.arc(x, y + 0.022 * u, 0.033 * u, 1.17 * Math.PI, 1.83 * Math.PI);
      g.stroke();
      if (expression === "sleepy") {
        // Lashes at rest.
        g.lineWidth = 0.0062 * u;
        for (const a of [0.32, 0.5, 0.68]) {
          g.beginPath();
          g.moveTo(x + Math.cos(a * Math.PI) * 0.029 * u, y - 0.008 * u + Math.sin(a * Math.PI) * 0.029 * u);
          g.lineTo(x + Math.cos(a * Math.PI) * 0.041 * u, y - 0.008 * u + Math.sin(a * Math.PI) * 0.041 * u);
          g.stroke();
        }
      }
      continue;
    }
    if (expression === "starry") {
      g.fillStyle = "#FFC93F";
      g.strokeStyle = "#8A4A12";
      g.lineWidth = 0.0075 * u;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const [r, a] = [(i % 2 ? 0.0235 : 0.045) * u, (i / 5) * Math.PI - Math.PI / 2];
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.closePath();
      g.stroke();
      g.fill();
      g.fillStyle = "#FFF8E0";
      g.beginPath();
      g.arc(x - 0.008 * u, y - 0.009 * u, 0.0075 * u, 0, 7);
      g.fill();
      continue;
    }
    const wide = expression === "surprise" ? 1.12 : expression === "beam" ? 1.08 : expression === "shock" ? 0.8 : 1;
    const rx = [0.0225, 0.024, 0.0245, 0.03][eyes] * u * wide;
    const ry = [0.035, 0.034, 0.033, 0.0385][eyes] * u * wide;
    if (expression === "shock") {
      // White all the way round.
      g.fillStyle = "#FFFDF6";
      g.strokeStyle = ink;
      g.lineWidth = 0.007 * u;
      g.beginPath();
      g.ellipse(x, y, 0.041 * u, 0.049 * u, 0, 0, 7);
      g.fill();
      g.stroke();
    }
    // Sleepy eyes open all the way when something is worth it.
    const alert = expression === "beam" || expression === "shock" || expression === "think";
    const lids = LIDS[expression] ?? (eyes === 2 && !alert ? [0.3, 0.3] : null);
    // And stay a little heavier than others in the moods that lower a lid.
    const drop = (k: number) => y - ry + ry * 2 * (eyes === 2 && expression !== "half" && LIDS[expression] ? Math.min(0.62, k + 0.08) : k);
    g.save();
    if (lids) {
      g.beginPath();
      g.moveTo(x - s * rx * 2, drop(lids[0] + (lids[0] - lids[1]) / 2));
      g.lineTo(x + s * rx * 2, drop(lids[1] - (lids[0] - lids[1]) / 2));
      g.lineTo(x + s * rx * 2, y + ry * 3);
      g.lineTo(x - s * rx * 2, y + ry * 3);
      g.closePath();
      g.clip();
    }
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, 7);
    g.fill();
    const glow = g.createLinearGradient(x, y - ry, x, y + ry);
    glow.addColorStop(0.45, "#00000000");
    glow.addColorStop(1, eyes === 3 ? "#8A5A3CE0" : "#6B4636A8");
    g.fillStyle = glow;
    g.beginPath();
    g.ellipse(x, y, rx * 0.84, ry * 0.88, 0, 0, 7);
    g.fill();
    if (expression === "sad") {
      // Tears about to spill.
      g.fillStyle = "#A9D3F7";
      g.beginPath();
      g.ellipse(x, y + ry * 0.98, rx * 0.95, ry * 0.42, 0, 0, 7);
      g.fill();
    }
    g.fillStyle = "#FFFFFF";
    g.beginPath();
    g.ellipse(x - rx * 0.28, y - ry * 0.42, rx * 0.34, ry * 0.25, 0, 0, 7);
    g.fill();
    g.globalAlpha = 0.75;
    g.beginPath();
    g.arc(x + rx * 0.3, y + ry * 0.42, rx * (eyes === 3 || expression === "beam" ? 0.24 : 0.15), 0, 7);
    g.fill();
    g.restore();
    g.strokeStyle = ink;
    if (lids) {
      const [a, b] = [drop(lids[0]), drop(lids[1])];
      g.lineWidth = (expression === "angry" ? 0.0115 : 0.0078) * u;
      g.beginPath();
      g.moveTo(x - s * rx * 1.2, a + 2);
      g.quadraticCurveTo(x, (a + b) / 2 - 6, x + s * rx * 1.2, b + 2);
      g.stroke();
    }
    if (eyes === 1) {
      g.lineWidth = 0.0056 * u;
      for (const [a, l] of [[-0.35, 0.013], [-0.75, 0.015]]) {
        g.beginPath();
        g.moveTo(x + s * Math.cos(a) * rx, y + Math.sin(a) * ry);
        g.lineTo(x + s * (Math.cos(a) * rx + l * u), y + Math.sin(a) * ry - 0.008 * u);
        g.stroke();
      }
    }
  }
  // Brows lift with the mood.
  g.strokeStyle = line;
  g.lineWidth = (expression === "angry" ? 0.0115 : 0.0072) * u;
  for (const s of [-1, 1]) {
    // One brow up is a question.
    const [inner, outer] = expression === "think" ? (s > 0 ? [0.022, 0.018] : [-0.004, 0]) : (BROWS[expression] ?? [0, 0]);
    g.beginPath();
    g.moveTo(X(s * 0.062), Y(0.262 + inner));
    g.quadraticCurveTo(X(s * 0.085), Y(0.272 + Math.max(inner, (inner + outer) / 2)), X(s * 0.108), Y(0.262 + outer));
    g.stroke();
  }

  const my = Y(0.121);
  g.strokeStyle = "#4A2520";
  g.lineWidth = 0.0072 * u;
  const open = (w: number, h: number) => {
    g.fillStyle = "#7E2A28";
    g.beginPath();
    g.moveTo(X(-w), my - 4);
    g.quadraticCurveTo(X(0), my + 3, X(w), my - 4);
    g.bezierCurveTo(X(w * 0.92), my + h * u, X(-w * 0.92), my + h * u, X(-w), my - 4);
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = "#EE8A7C";
    g.beginPath();
    g.ellipse(X(0), my + h * 0.72 * u, w * 0.62 * u, h * 0.4 * u, 0, 0, 7);
    g.fill();
    g.restore();
    g.stroke();
  };
  const curve = (...at: number[][]) => {
    g.beginPath();
    g.moveTo(X(at[0][0]), my + at[0][1] * u);
    for (let i = 1; i < at.length; i += 2) g.quadraticCurveTo(X(at[i][0]), my + at[i][1] * u, X(at[i + 1][0]), my + at[i + 1][1] * u);
    g.stroke();
  };
  if (expression === "laugh") open(0.036, 0.056);
  else if (expression === "beam" || expression === "starry") open(0.036, 0.05);
  else if (expression === "happy" || expression === "love") open(0.03, 0.04);
  else if (expression === "sad") {
    // A wail: the smile turned over.
    g.save();
    g.translate(0, my * 2 + 0.031 * u);
    g.scale(1, -1);
    open(0.034, 0.042);
    g.restore();
    // Two streams, from the eyes to the chin.
    for (const s of [-1, 1]) {
      g.lineCap = "round";
      for (const [color, width] of [["#5FA6E6", 0.021], ["#BFE0FA", 0.011]] as const) {
        g.strokeStyle = color;
        g.lineWidth = width * u;
        g.beginPath();
        g.moveTo(X(s * 0.09), Y(0.158));
        g.quadraticCurveTo(X(s * 0.104), Y(0.12), X(s * 0.1), Y(0.076));
        g.stroke();
      }
    }
  } else if (expression === "angry") {
    // Gritted teeth.
    const [w, h] = [0.034 * u, 0.026 * u];
    g.fillStyle = "#FFF8EA";
    g.beginPath();
    g.moveTo(X(0) - w * 0.72, my - h * 0.25);
    g.quadraticCurveTo(X(0), my - h * 0.62, X(0) + w * 0.72, my - h * 0.25);
    g.quadraticCurveTo(X(0) + w * 1.15, my + h * 0.75, X(0) + w * 0.8, my + h * 0.8);
    g.quadraticCurveTo(X(0), my + h * 0.42, X(0) - w * 0.8, my + h * 0.8);
    g.quadraticCurveTo(X(0) - w * 1.15, my + h * 0.75, X(0) - w * 0.72, my - h * 0.25);
    g.fill();
    g.stroke();
    g.lineWidth = 0.004 * u;
    for (const x of [-0.4, 0, 0.4]) {
      g.beginPath();
      g.moveTo(X(0) + x * w, my - h * 0.4);
      g.lineTo(X(0) + x * w, my + h * 0.6);
      g.stroke();
    }
  } else if (expression === "gloomy") curve([-0.026, 0.014], [0, -0.012], [0.026, 0.014]);
  else if (shy) curve([-0.027, -0.006], [-0.02, 0.013], [-0.009, 0.003], [0, -0.008], [0.009, 0.003], [0.02, 0.013], [0.027, -0.006]);
  else if (expression === "think") curve([-0.006, 0.004], [0.01, -0.006], [0.03, 0]);
  else if (expression === "shock" || expression === "sing" || expression === "sleepy") {
    const [w, h] = expression === "shock" ? [0.021, 0.03] : expression === "sing" ? [0.024, 0.027] : [0.0115, 0.0105];
    const cy = my + (expression === "sleepy" ? 0.006 : 0.012) * u;
    g.fillStyle = "#7E2A28";
    g.beginPath();
    g.ellipse(X(0), cy, w * u, h * u, 0, 0, 7);
    g.fill();
    g.save();
    g.clip();
    if (expression !== "sleepy") {
      g.fillStyle = "#EE8A7C";
      g.beginPath();
      g.ellipse(X(0), cy + h * 0.75 * u, w * 0.8 * u, h * 0.5 * u, 0, 0, 7);
      g.fill();
    }
    g.restore();
    g.stroke();
  }
  else if (expression === "surprise" || expression === "blow") {
    g.fillStyle = "#7E2A28";
    g.beginPath();
    g.ellipse(X(0), my + 6, (expression === "blow" ? 0.0095 : 0.014) * u, (expression === "blow" ? 0.0095 : 0.019) * u, 0, 0, 7);
    g.fill();
  } else if (mouth === 2) open(0.024, 0.028);
  else {
    g.beginPath();
    if (mouth === 1) {
      g.moveTo(X(-0.026), my - 3);
      g.quadraticCurveTo(X(-0.014), my + 0.014 * u, X(0), my - 1);
      g.quadraticCurveTo(X(0.014), my + 0.014 * u, X(0.026), my - 3);
    } else {
      g.moveTo(X(-0.023), my - 3);
      g.quadraticCurveTo(X(0), my + 0.017 * u, X(0.023), my - 3);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.premultiplyAlpha = true;
  cache.set(key, t);
  return t;
}
