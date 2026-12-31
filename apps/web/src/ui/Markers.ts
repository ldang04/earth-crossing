import * as THREE from "three";

export type Mark = { id: string; kind: "friend" | "ping"; text: string; at: THREE.Vector3; metres: number; faint?: boolean; visible: boolean };

const HEART = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 20.500S3 15.300 3 9.200C3 6.300 5.200 4.200 7.800 4.200c1.800 0 3.300.9 4.200 2.400.9-1.500 2.400-2.400 4.200-2.400 2.600 0 4.800 2.100 4.800 5 0 6.100-9 11.300-9 11.300Z"/></svg>';

/** Names over heads, hearts over places, and quiet arrows at the edge for whatever is out of view. */
export class Markers {
  private els = new Map<string, { root: HTMLElement; text: HTMLElement; far: HTMLElement; arrow: HTMLElement; body: HTMLElement; wide: number }>();
  private v = new THREE.Vector3();
  /** How much of the foot of the screen the interface covers, in pixels. Labels at the edge stay above it. */
  floor = 40;
  /** Where each label was last put, for whatever belongs beside it. */
  readonly spots = new Map<string, { x: number; y: number; edge: boolean; wide: number }>();
  constructor(private host: HTMLElement) {}

  update(marks: Mark[], camera: THREE.PerspectiveCamera) {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const seen = new Set<string>();
    for (const m of marks) {
      seen.add(m.id);
      let el = this.els.get(m.id);
      if (!el) {
        const root = document.createElement("div");
        root.className = `mark ${m.kind}`;
        root.innerHTML = `<i class="mark-arrow"></i><span class="mark-body">${m.kind === "ping" ? HEART : ""}<b></b><small></small></span>`;
        this.host.append(root);
        el = { root, text: root.querySelector("b")!, far: root.querySelector("small")!, arrow: root.querySelector("i")!, body: root.querySelector(".mark-body")!, wide: 0 };
        this.els.set(m.id, el);
      }
      if (el.text.textContent !== m.text) {
        el.text.textContent = m.text;
        el.wide = 0;
      }
      this.v.copy(m.at).applyMatrix4(camera.matrixWorldInverse);
      const behind = this.v.z > -0.1;
      this.v.applyMatrix4(camera.projectionMatrix);
      let nx = this.v.x;
      let ny = this.v.y;
      if (behind) {
        nx = -nx;
        ny = -Math.abs(ny) - 1.2;
      }
      const px = 1 - 104 / (w / 2);
      const py = 1 - (ny < 0 ? this.floor + 44 : 84) / (h / 2);
      const edge = behind || Math.abs(nx) > 1.01 || ny > 0.98 || ny < -1.02;
      if (edge) {
        const k = Math.max(Math.abs(nx) / px, Math.abs(ny) / py, 1e-6);
        nx /= k;
        ny /= k;
      }
      el.root.classList.toggle("edge", edge);
      el.root.classList.toggle("faint", Boolean(m.faint));
      el.root.style.display = m.visible || edge ? "" : "none";
      const far = edge || m.metres > 45 ? `${m.metres < 1000 ? `${Math.round(m.metres)} m` : `${(m.metres / 1000).toFixed(1)} km`}` : "";
      if (el.far.textContent !== far) {
        el.far.textContent = far;
        el.wide = 0;
      }
      const x = (nx * 0.5 + 0.5) * w;
      const y = (0.5 - ny * 0.5) * h;
      el.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.wide ||= el.body.offsetWidth;
      this.spots.set(m.id, { x, y, edge, wide: el.wide });
      if (edge) {
        const a = Math.atan2(-ny * h, nx * w);
        // Sit just outside the label, on the side the friend is.
        const out = Math.min((el.body.offsetWidth / 2) / Math.max(0.01, Math.abs(Math.cos(a))), (el.body.offsetHeight / 2) / Math.max(0.01, Math.abs(Math.sin(a)))) + 15;
        el.arrow.style.transform = `rotate(${a}rad) translateX(${out.toFixed(1)}px)`;
      }
    }
    for (const [id, el] of this.els) {
      if (seen.has(id)) continue;
      el.root.remove();
      this.els.delete(id);
      this.spots.delete(id);
    }
  }
  clear() {
    for (const el of this.els.values()) el.root.remove();
    this.els.clear();
    this.spots.clear();
  }
}
