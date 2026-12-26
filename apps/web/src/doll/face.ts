import * as THREE from "three";

export type Expression = "neutral" | "half" | "blink" | "happy" | "laugh" | "surprise" | "blow" | "wink";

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

  for (const s of [-1, 1]) {
    const grad = g.createRadialGradient(X(s * 0.138), Y(0.128), 0, X(s * 0.138), Y(0.128), 0.044 * u);
    grad.addColorStop(0, `${blush}D8`);
    grad.addColorStop(0.55, `${blush}98`);
    grad.addColorStop(1, `${blush}00`);
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(X(s * 0.138), Y(0.128), 0.045 * u, 0.036 * u, 0, 0, 7);
    g.fill();
  }

  const ink = "#2A1B18";
  const smiling = expression === "happy" || expression === "laugh";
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
    const x = X(s * 0.083);
    const y = Y(0.198);
    const closed = expression === "blink" || smiling || (expression === "wink" && s === 1) || expression === "blow";
    if (closed) {
      g.strokeStyle = ink;
      g.lineWidth = 0.0098 * u;
      g.beginPath();
      if (expression === "blink" || expression === "blow") g.arc(x, y - 0.008 * u, 0.029 * u, 0.25 * Math.PI, 0.75 * Math.PI);
      else g.arc(x, y + 0.022 * u, 0.033 * u, 1.17 * Math.PI, 1.83 * Math.PI);
      g.stroke();
      continue;
    }
    const wide = expression === "surprise" ? 1.12 : 1;
    const rx = [0.0225, 0.024, 0.0245, 0.03][eyes] * u * wide;
    const ry = [0.035, 0.034, 0.033, 0.0385][eyes] * u * wide;
    g.save();
    if (expression === "half" || eyes === 2) {
      const lid = expression === "half" ? 0.55 : 0.3;
      g.beginPath();
      g.rect(x - rx * 2, y - ry + ry * 2 * lid, rx * 4, ry * 3);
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
    g.fillStyle = "#FFFFFF";
    g.beginPath();
    g.ellipse(x - rx * 0.28, y - ry * 0.42, rx * 0.34, ry * 0.25, 0, 0, 7);
    g.fill();
    g.globalAlpha = 0.75;
    g.beginPath();
    g.arc(x + rx * 0.3, y + ry * 0.42, rx * (eyes === 3 ? 0.24 : 0.15), 0, 7);
    g.fill();
    g.restore();
    g.strokeStyle = ink;
    if (expression === "half" || eyes === 2) {
      const lid = expression === "half" ? 0.55 : 0.3;
      g.lineWidth = 0.0078 * u;
      g.beginPath();
      g.moveTo(x - rx * 1.2, y - ry + ry * 2 * lid + 2);
      g.quadraticCurveTo(x, y - ry + ry * 2 * lid - 6, x + rx * 1.2, y - ry + ry * 2 * lid + 2);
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
  g.lineWidth = 0.0072 * u;
  const lift = expression === "surprise" ? 0.022 : smiling ? 0.012 : 0;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(X(s * 0.062), Y(0.262 + lift));
    g.quadraticCurveTo(X(s * 0.085), Y(0.272 + lift), X(s * 0.108), Y(0.262 + lift * 0.7));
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
  if (expression === "laugh") open(0.036, 0.056);
  else if (expression === "happy") open(0.03, 0.04);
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
