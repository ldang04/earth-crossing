import * as THREE from "three";
import type { Shot } from "@somewhere/shared";
import { Pipeline } from "../world/Pipeline.ts";

export const RATIO = 16 / 9;
/** Share of the screen's height the picture takes, leaving room for the controls below it. */
export const frameShare = (w: number, h: number) => Math.min(0.8, (w * 0.94) / RATIO / h);
export const scaleFov = (fov: number, k: number) => THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * k));

/** How much of the miniature blur a postcard gets. The live frame shows the same. */
export const BLUR = 0.42;

export type Postcard = { url: string; width: number; height: number; name: string };

/** Renders the real place at full size, away from the screen, so nothing of the interface can be in it. */
export async function develop(gl: THREE.WebGLRenderer, scene: THREE.Scene, shot: Shot, label: string, small: boolean): Promise<Postcard> {
  const sizes = small ? [[1280, 720]] : [[1920, 1080], [1280, 720]];
  let picture: HTMLCanvasElement | null = null;
  for (const [w, h] of sizes) {
    picture = expose(gl, scene, shot, w, h);
    if (picture) break;
  }
  if (!picture) throw new Error("no picture");
  await document.fonts.load("700 40px 'Grandstander Variable'").catch(() => {});
  const g = picture.getContext("2d")!;
  const { width: w, height: h } = picture;
  const u = h / 1080;
  g.shadowColor = "rgba(50,28,18,.6)";
  g.fillStyle = "#FFF8EA";
  g.textBaseline = "alphabetic";
  g.shadowBlur = 5 * u;
  g.font = `700 ${Math.round(17 * u)}px "Nunito Variable", sans-serif`;
  g.textAlign = "left";
  g.fillText("© OpenStreetMap contributors, OpenFreeMap, OpenMapTiles, Overture Maps, Microsoft, Google", 30 * u, h - 24 * u);
  if (shot.stamp) {
    g.textAlign = "right";
    g.shadowBlur = 12 * u;
    g.font = `700 ${Math.round(46 * u)}px "Grandstander Variable", sans-serif`;
    g.fillText(label, w - 48 * u, h - 72 * u);
    g.font = `600 ${Math.round(27 * u)}px "Grandstander Variable", sans-serif`;
    g.fillText(new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }), w - 48 * u, h - 34 * u);
  }
  const blob = await new Promise<Blob | null>((ok) => picture!.toBlob(ok, "image/png"));
  if (!blob) throw new Error("no picture");
  const slug = label.normalize("NFD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "planet-crossing";
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  return { url: URL.createObjectURL(blob), width: w, height: h, name: `planet-crossing-${slug}-${day}.png` };
}

function expose(gl: THREE.WebGLRenderer, scene: THREE.Scene, shot: Shot, w: number, h: number): HTMLCanvasElement | null {
  const camera = new THREE.PerspectiveCamera(shot.fov, w / h, 0.12, 30000);
  camera.position.set(shot.x, shot.y, shot.z);
  camera.lookAt(shot.tx, shot.ty, shot.tz);
  camera.updateMatrixWorld();
  const pipeline = new Pipeline(gl);
  const out = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
  try {
    pipeline.setSize(w, h);
    gl.getContext().getError();
    const focus = camera.position.distanceTo(new THREE.Vector3(shot.tx, shot.ty, shot.tz));
    pipeline.render(scene, camera, { blur: BLUR, focus, filter: shot.filter }, out);
    if (gl.getContext().getError()) return null;
    const px = new Uint8Array(w * h * 4);
    gl.readRenderTargetPixels(out, 0, 0, w, h, px);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d")!;
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    g.putImageData(img, 0, 0);
    return canvas;
  } finally {
    gl.setRenderTarget(null);
    pipeline.dispose();
    out.dispose();
  }
}

/** Stands in the street while somebody frames a picture. */
export function tripod() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: "#A56A3E", roughness: 0.9 });
  const body = new THREE.MeshStandardMaterial({ color: "#D54835", roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: "#3A2A24", roughness: 0.35 });
  const legs = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 1, 8).translate(0, -0.5, 0), wood);
    leg.userData.a = a;
    leg.castShadow = true;
    legs.add(leg);
  }
  const head = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.17), body);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.13, 24).rotateX(Math.PI / 2).translate(0, 0, 0.14), dark);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.1).translate(0, 0.13, 0), dark);
  for (const m of [box, lens, top]) {
    m.castShadow = true;
    head.add(m);
  }
  group.add(legs, head);
  group.visible = false;
  return {
    group,
    aim(shot: Shot, ground: number) {
      const tall = Math.min(2.4, Math.max(0.4, shot.y - ground));
      group.position.set(shot.x, ground, shot.z);
      head.position.y = tall;
      head.lookAt(shot.tx, Math.min(shot.ty, ground + tall + 1), shot.tz);
      legs.position.y = tall - 0.1;
      for (const leg of legs.children) {
        leg.rotation.set(Math.cos(leg.userData.a) * 0.32, 0, Math.sin(leg.userData.a) * 0.32);
        leg.scale.y = (tall - 0.1) / Math.cos(0.45);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const m of [wood, body, dark]) m.dispose();
    },
  };
}
