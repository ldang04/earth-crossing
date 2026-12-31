import * as THREE from "three";

const CONFETTI = 260;
const COLORS = ["#D54835", "#F3C15B", "#8CC7B0", "#BCD6ED", "#F2A9A0", "#FFF5E5"];
const PLANES = 9;

function planeGeometry() {
  // One folded dart: two wings and a keel.
  const g = new THREE.BufferGeometry();
  const v = [0, 0, 0.5, 0.26, 0.05, -0.4, 0.035, 0.05, -0.4, 0, 0, 0.5, -0.035, 0.05, -0.4, -0.26, 0.05, -0.4, 0, 0, 0.5, 0.035, 0.05, -0.4, 0, -0.13, -0.4, 0, 0, 0.5, 0, -0.13, -0.4, -0.035, 0.05, -0.4];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

type Portal = { group: THREE.Group; ring: THREE.ShaderMaterial; planes: THREE.InstancedMesh; t: number; burst: boolean };
type Ring = { mesh: THREE.Mesh; t: number };
type Dust = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number; size: number };

/** Short-lived paper things: arrivals, confetti and the ring under a pointed-at spot. */
export class Effects {
  readonly root = new THREE.Group();
  private portals: Portal[] = [];
  private rings: Ring[] = [];
  private dusts: Dust[] = [];
  private confettiMesh: THREE.InstancedMesh;
  private bits = Array.from({ length: CONFETTI }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), life: 0, floor: 0 }));
  private next = 0;
  private dart = planeGeometry();
  private paper = new THREE.MeshBasicMaterial({ color: "#FFF3DC", side: THREE.DoubleSide });
  private m = new THREE.Matrix4();
  private o = new THREE.Object3D();

  constructor() {
    this.confettiMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.085, 0.055), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), CONFETTI);
    this.confettiMesh.frustumCulled = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < CONFETTI; i++) {
      this.confettiMesh.setMatrixAt(i, this.m);
      this.confettiMesh.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length]));
    }
    this.root.add(this.confettiMesh);
  }

  confetti(x: number, y: number, z: number, n = 70, power = 1) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next++ % CONFETTI];
      const a = Math.random() * Math.PI * 2;
      const r = Math.random();
      b.p.set(x, y, z);
      b.v.set(Math.cos(a) * r * 2.2 * power, (2.4 + Math.random() * 2.6) * power, Math.sin(a) * r * 2.2 * power);
      b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.life = 3.2 + Math.random() * 1.6;
      b.floor = y - 1.4;
    }
  }

  /** A glowing paper oval, standing on the ground and facing `yaw`. */
  portal(x: number, y: number, z: number, yaw: number) {
    const group = new THREE.Group();
    group.position.set(x, y + 1.24, z);
    group.rotation.y = yaw;
    const ring = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: "varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `varying vec2 v; uniform float uT;
        void main(){ float open = smoothstep(0., .4, uT) * (1. - smoothstep(1.7, 2.2, uT)); vec2 q = v * 1.35 / max(vec2(open, mix(.6, 1., open)), .01); float r = length(q); float a = atan(q.y, q.x);
          float wob = sin(a * 5. + uT * 5.) * .008 + sin(a * 9. - uT * 7.) * .005; float d = abs(r - 1. + wob);
          float core = smoothstep(.055, .02, d); float glow = exp(-d * 9.) * .5; float inside = smoothstep(1., .55, r) * .0 + step(r, 1.) * (.16 + .22 * r * r);
          vec3 c = vec3(1., .74, .38) * glow * 1.7 + vec3(1.9, 1.5, .95) * core + vec3(1., .86, .62) * inside; float al = clamp(core + glow + inside, 0., 1.) * open;
          if (al < .004) discard; gl_FragColor = vec4(c / max(al, .3) * .8, al); }`,
    });
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 3.3), ring);
    disc.renderOrder = 5;
    const planes = new THREE.InstancedMesh(this.dart, this.paper, PLANES);
    planes.frustumCulled = false;
    group.add(disc, planes);
    this.root.add(group);
    this.portals.push({ group, ring, planes, t: 0, burst: false });
  }

  ping(x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.78, 40),
      new THREE.MeshBasicMaterial({ color: "#D54835", transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.05, z);
    this.root.add(mesh);
    this.rings.push({ mesh, t: 0 });
  }

  /** A low ring of dust rolling out from under somebody's feet. */
  dust(x: number, y: number, z: number, speed: number) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, uniforms: { uT: { value: 0 } },
        vertexShader: "varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `varying vec2 v; uniform float uT;
          void main(){ float r = length(v); float a = atan(v.y, v.x); float edge = .82 + sin(a * 7.) * .05 + sin(a * 11. + 2.) * .04;
            float puff = smoothstep(edge, edge - .3, r) * smoothstep(uT * .55 - .1, uT * .55 + .35, r); gl_FragColor = vec4(.93, .87, .76, puff * (1. - uT) * .6); }`,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.06, z);
    this.root.add(mesh);
    this.dusts.push({ mesh, t: 0, size: 0.7 + Math.min(1, speed / 16) * 0.8 });
  }

  update(dt: number) {
    for (const d of [...this.dusts]) {
      d.t += dt / 0.55;
      d.mesh.material.uniforms.uT.value = Math.min(1, d.t);
      d.mesh.scale.setScalar(d.size * (0.45 + (1 - (1 - Math.min(1, d.t)) ** 2) * 0.8));
      if (d.t < 1) continue;
      this.root.remove(d.mesh);
      d.mesh.geometry.dispose();
      d.mesh.material.dispose();
      this.dusts.splice(this.dusts.indexOf(d), 1);
    }
    for (const p of [...this.portals]) {
      p.t += dt;
      p.ring.uniforms.uT.value = p.t;
      const fade = Math.min(1, p.t / 0.3) * (1 - THREE.MathUtils.smoothstep(p.t, 1.8, 2.3));
      for (let i = 0; i < PLANES; i++) {
        const a = p.t * (2.6 + (i % 3) * 0.5) + (i / PLANES) * Math.PI * 2;
        const r = 1 + (i % 4) * 0.16 + p.t * 0.12;
        this.o.position.set(Math.cos(a) * r, Math.sin(a) * r * 1.2, Math.sin(a * 1.7 + i) * 0.3);
        this.o.rotation.set(0, 0, 0);
        this.o.lookAt(Math.cos(a + 0.2) * r, Math.sin(a + 0.2) * r * 1.2, Math.sin((a + 0.2) * 1.7 + i) * 0.3);
        this.o.scale.setScalar((0.2 + (i % 3) * 0.08) * fade);
        this.o.updateMatrix();
        p.planes.setMatrixAt(i, this.o.matrix);
      }
      p.planes.instanceMatrix.needsUpdate = true;
      if (!p.burst && p.t > 0.45) {
        p.burst = true;
        this.confetti(p.group.position.x, p.group.position.y + 0.5, p.group.position.z, 34, 0.7);
      }
      if (p.t > 2.4) {
        this.root.remove(p.group);
        p.ring.dispose();
        p.planes.dispose();
        this.portals.splice(this.portals.indexOf(p), 1);
      }
    }
    for (const r of [...this.rings]) {
      r.t += dt;
      const k = (r.t * 1.1) % 1;
      r.mesh.scale.setScalar(0.4 + k * 0.9);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9 * (1 - THREE.MathUtils.smoothstep(r.t, 2.6, 3));
      if (r.t > 3) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(this.rings.indexOf(r), 1);
      }
    }
    let moved = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      moved = true;
      b.life -= dt;
      // Paper falls slowly and flutters.
      b.v.multiplyScalar(Math.exp(-dt * 1.9));
      b.v.y -= 3.1 * dt;
      b.p.addScaledVector(b.v, dt);
      b.p.x += Math.sin(b.life * 5 + i) * 0.35 * dt;
      if (b.p.y < b.floor) b.p.y = b.floor;
      else {
        b.r.x += dt * 5;
        b.r.z += dt * 3.4;
      }
      this.o.position.copy(b.p);
      this.o.rotation.set(b.r.x, b.r.y, b.r.z);
      this.o.scale.setScalar(Math.max(0, Math.min(1, b.life / 0.5)));
      this.o.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.o.matrix);
    });
    if (moved) this.confettiMesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const p of this.portals) p.ring.dispose();
    this.dart.dispose();
    this.paper.dispose();
    this.confettiMesh.geometry.dispose();
    (this.confettiMesh.material as THREE.Material).dispose();
    this.confettiMesh.dispose();
  }
}

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Steps out of the portal: hidden, then a hop forward into place. */
export class Arrival {
  t = 0;
  get done() {
    return this.t > 1.25;
  }
  /** Feet are clear of the ring. */
  get free() {
    return this.t > 0.95;
  }
  get visible() {
    return this.t > 0.42;
  }
  /** Metres still to travel along the facing direction. */
  get back() {
    const k = THREE.MathUtils.clamp((this.t - 0.42) / 0.55, 0, 1);
    return (1 - k * k * (3 - 2 * k)) * 0.75;
  }
  get speed() {
    return this.visible && this.t < 0.95 ? 1.6 : 0;
  }
}
