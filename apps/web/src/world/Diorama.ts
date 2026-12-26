import * as THREE from "three";
import { FAR_SEGS, FAR_SIZE, REGIONS } from "@somewhere/scenes";
import { CHUNK_SIZE, GROUND_SEGS, GROUND_STEP, GROUND_TEX, PLACEMENT_CELLS, chunkCoord, chunkKey, type ChunkPayload, type SurfaceBuffers } from "@somewhere/shared";
import { insideOrNear } from "./footprint.ts";
import { PROPS } from "./kit.ts";
import { farTerrainMaterial, instancedMaterial, skyMaterial, surfaceMaterial, terrainMaterial, uniforms, waterMaterial } from "./materials.ts";
import type { ChunkStreamer } from "./streaming.ts";

const STRIDE = 12;
const CELL = CHUNK_SIZE / PLACEMENT_CELLS;
/** Beyond this a tree is a few pixels tall and drops to its lightest shape. */
const LOW_REACH = 260;

function instanced(base: THREE.BufferGeometry, data: Float32Array, count: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const name of ["position", "normal", "color", "aFx"]) g.setAttribute(name, base.getAttribute(name));
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
  g.setAttribute("iPos", new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  g.setAttribute("iScl", new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  g.setAttribute("iCol", new THREE.InterleavedBufferAttribute(buffer, 4, 8));
  g.instanceCount = count;
  return { g, buffer };
}

/** Everything near the walker of one kind, gathered from the loaded chunks into a single draw. */
class Pool {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(STRIDE * 64);
  private base: THREE.BufferGeometry;
  private reach: number;
  constructor(readonly kind: string, low = false) {
    const prop = PROPS[kind];
    this.base = low ? prop.low!() : prop.geometry();
    this.reach = (low ? LOW_REACH : prop.far) + 14;
    // Trees hand over to a simpler crown only once that crown has already grown in, so nothing pops.
    const range: [number, number, number, number] = low
      ? [prop.far * 0.62, prop.far * 0.8, LOW_REACH * 0.88, LOW_REACH]
      : [-2, -1, prop.far * (prop.low ? 0.86 : 0.74), prop.far];
    const { material, depth } = instancedMaterial(range, Boolean(prop.foliage));
    this.mesh = new THREE.Mesh(instanced(this.base, this.data, 0).g, material);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = !low && prop.shadow !== false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  gather(streamer: ChunkStreamer, x: number, z: number, anchorX: number, anchorZ: number) {
    const r = this.reach;
    let n = 0;
    const runs: Array<{ data: Float32Array; from: number; to: number; ox: number; oz: number }> = [];
    for (let cx = chunkCoord(x - r); cx <= chunkCoord(x + r); cx++) {
      for (let cz = chunkCoord(z - r); cz <= chunkCoord(z + r); cz++) {
        const p = streamer.chunks.get(chunkKey(cx, cz))?.placements[this.kind];
        if (!p) continue;
        const ox = cx * CHUNK_SIZE;
        const oz = cz * CHUNK_SIZE;
        const c = (v: number) => Math.max(0, Math.min(PLACEMENT_CELLS - 1, Math.floor(v / CELL)));
        for (let iz = c(z - r - oz); iz <= c(z + r - oz); iz++) {
          const from = p.cells[iz * PLACEMENT_CELLS + c(x - r - ox)];
          const to = p.cells[iz * PLACEMENT_CELLS + c(x + r - ox) + 1];
          if (to > from) {
            runs.push({ data: p.data, from, to, ox: ox - anchorX, oz: oz - anchorZ });
            n += to - from;
          }
        }
      }
    }
    const grow = n * STRIDE > this.data.length;
    if (grow) this.data = new Float32Array(Math.ceil(n * 1.4) * STRIDE);
    let at = 0;
    for (const run of runs) {
      this.data.set(run.data.subarray(run.from * STRIDE, run.to * STRIDE), at);
      for (let i = at; i < at + (run.to - run.from) * STRIDE; i += STRIDE) {
        this.data[i] += run.ox;
        this.data[i + 2] += run.oz;
      }
      at += (run.to - run.from) * STRIDE;
    }
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    if (grow) {
      this.mesh.geometry = instanced(this.base, this.data, n).g;
      g.dispose();
    } else {
      ((g.getAttribute("iPos") as THREE.InterleavedBufferAttribute).data as THREE.InstancedInterleavedBuffer).needsUpdate = true;
      g.instanceCount = n;
    }
    this.mesh.visible = n > 0;
    this.mesh.position.set(anchorX, 0, anchorZ);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.base.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

type View = { group: THREE.Group; disposables: Array<{ dispose(): void }> };

export class Diorama {
  readonly root = new THREE.Group();
  readonly sun = new THREE.DirectionalLight("#FFE6C4", 2.75);
  private views = new Map<string, View>();
  private pools = new Map<string, Pool>();
  private speckGeometry = new Map<string, THREE.BufferGeometry>();
  private speckMaterial = new Map<string, THREE.Material>();
  private wall = surfaceMaterial(false);
  private street = surfaceMaterial(true);
  private water = waterMaterial();
  private farMaterial = farTerrainMaterial();
  private far: THREE.Mesh | null = null;
  private gridIndex: THREE.BufferAttribute;
  private gathered: { x: number; z: number } | null = null;
  private dirty = true;
  private themed = false;

  constructor(private streamer: ChunkStreamer) {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMaterial());
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.root.add(sky);
    this.root.add(new THREE.HemisphereLight("#DDE8F5", "#E3BE98", 2.75));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 2.2;
    this.root.add(this.sun, this.sun.target);

    const n = GROUND_SEGS + 1;
    const idx = new Uint32Array(GROUND_SEGS * GROUND_SEGS * 6);
    let at = 0;
    for (let z = 0; z < GROUND_SEGS; z++) {
      for (let x = 0; x < GROUND_SEGS; x++) {
        const a = z * n + x;
        idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], at);
        at += 6;
      }
    }
    this.gridIndex = new THREE.BufferAttribute(idx, 1);
    streamer.onChunk = (p) => this.add(p);
    streamer.onDrop = (key) => this.drop(key);
    streamer.onFar = (x, z, h) => this.setFar(x, z, h);
    uniforms.uElevation.value = streamer.origin.elevation0;
    // Permanent snow sits lower toward the poles.
    const lat = Math.abs(streamer.origin.lat);
    uniforms.uSnowline.value = Math.max(150, 5200 - Math.max(0, lat - 15) * 92);
    uniforms.uFarHole.value.set(0, 0, 0, 0);
  }

  private surface(b: SurfaceBuffers, material: THREE.Material, view: View, cast: boolean) {
    if (b.indices.length === 0) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(b.positions, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(b.normals, 4, true));
    g.setAttribute("aColor", new THREE.BufferAttribute(b.colors, 4, true));
    g.setAttribute("aUv", new THREE.BufferAttribute(b.uv, 2));
    g.setAttribute("aKind", new THREE.BufferAttribute(b.kinds, 4));
    g.setIndex(new THREE.BufferAttribute(b.indices, 1));
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    view.group.add(mesh);
    view.disposables.push(g);
  }

  private add(p: ChunkPayload) {
    if (!this.themed) {
      this.themed = true;
      const region = Object.values(REGIONS).find((r) => r.id === p.regionId) ?? REGIONS.temperate;
      uniforms.uLawn.value.set(region.lawn);
      uniforms.uDry.value.set(region.dry);
      uniforms.uPaving.value.set(region.paving);
    }
    this.drop(chunkKey(p.cx, p.cz));
    const view: View = { group: new THREE.Group(), disposables: [] };
    view.group.position.set(p.cx * CHUNK_SIZE, 0, p.cz * CHUNK_SIZE);

    const n = GROUND_SEGS + 1;
    const pos = new Float32Array(n * n * 3);
    for (let i = 0; i < n * n; i++) {
      pos[i * 3] = (i % n) * GROUND_STEP;
      pos[i * 3 + 1] = p.heights[i];
      pos[i * 3 + 2] = Math.floor(i / n) * GROUND_STEP;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(p.groundNormals, 3));
    g.setIndex(this.gridIndex);
    const tex = new THREE.DataTexture(p.groundTex, GROUND_TEX, GROUND_TEX, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const material = terrainMaterial(tex);
    const terrain = new THREE.Mesh(g, material);
    terrain.receiveShadow = true;
    view.group.add(terrain);
    view.disposables.push(g, tex, material);

    this.surface(p.roadMesh, this.street, view, false);
    this.surface(p.waterMesh, this.water, view, false);
    this.surface(p.buildingMesh, this.wall, view, true);

    for (const [kind, placement] of Object.entries(p.placements)) {
      const prop = PROPS[kind];
      if (!prop?.speck) continue;
      let base = this.speckGeometry.get(kind);
      if (!base) this.speckGeometry.set(kind, (base = prop.speck()));
      let mat = this.speckMaterial.get(kind);
      if (!mat) this.speckMaterial.set(kind, (mat = instancedMaterial([LOW_REACH * 0.7, LOW_REACH * 0.86, 2200, 2600], true).material));
      const { g: speck } = instanced(base, placement.data, placement.data.length / STRIDE);
      speck.boundingSphere = new THREE.Sphere(new THREE.Vector3(CHUNK_SIZE / 2, 0, CHUNK_SIZE / 2), CHUNK_SIZE);
      view.group.add(new THREE.Mesh(speck, mat));
      view.disposables.push(speck);
    }
    this.root.add(view.group);
    this.views.set(chunkKey(p.cx, p.cz), view);
    this.dirty = true;
  }

  private drop(key: string) {
    const view = this.views.get(key);
    if (!view) return;
    this.root.remove(view.group);
    view.disposables.forEach((d) => d.dispose());
    this.views.delete(key);
    this.dirty = true;
  }

  private setFar(x: number, z: number, heights: Float32Array) {
    const n = FAR_SEGS + 1;
    const step = FAR_SIZE / FAR_SEGS;
    const pos = new Float32Array(n * n * 3);
    for (let i = 0; i < n * n; i++) {
      pos[i * 3] = ((i % n) - FAR_SEGS / 2) * step;
      pos[i * 3 + 1] = heights[i] - 4;
      pos[i * 3 + 2] = (Math.floor(i / n) - FAR_SEGS / 2) * step;
    }
    const idx: number[] = [];
    for (let iz = 0; iz < FAR_SEGS; iz++) for (let ix = 0; ix < FAR_SEGS; ix++) {
      const a = iz * n + ix;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.far?.geometry.dispose();
    this.far?.removeFromParent();
    this.far = new THREE.Mesh(g, this.farMaterial);
    this.far.position.set(x, 0, z);
    this.far.frustumCulled = false;
    this.root.add(this.far);
  }

  /** Open the porthole while a wall or roof stands between the lens and the walker. */
  private updatePorthole(dt: number, focus: THREE.Vector3, eye: THREE.Vector3, cutaway: boolean) {
    const dx = eye.x - focus.x;
    const dz = eye.z - focus.z;
    const flat = Math.hypot(dx, dz);
    let hidden = false;
    if (cutaway && flat > 0.5) {
      const sx = -dz / flat;
      const sz = dx / flat;
      for (const b of this.streamer.collision.buildingsNear((eye.x + focus.x) / 2, (eye.z + focus.z) / 2, flat / 2 + 3)) {
        const roof = b.top + (b.height < 16 ? 1.9 : 0.9);
        for (let t = 0.03; t <= 1 && !hidden; t += 0.35 / flat) {
          if (focus.y - 0.4 + (eye.y - focus.y + 0.4) * t > roof) break;
          for (const w of [-0.55, 0, 0.55]) {
            const x = focus.x + dx * t + sx * w;
            const z = focus.z + dz * t + sz * w;
            if (x < b.minX - 0.4 || x > b.maxX + 0.4 || z < b.minZ - 0.4 || z > b.maxZ + 0.4) continue;
            if (insideOrNear(x, z, b.ring)) hidden = true;
          }
        }
        if (hidden) break;
      }
    }
    uniforms.uHole.value += ((hidden ? 1 : 0) - uniforms.uHole.value) * (1 - Math.exp(-dt / (hidden ? 0.13 : 0.22)));
  }

  /** Compose for a postcard: everything sharpest around the picture, nothing cut away. */
  compose(focus: THREE.Vector3, eye: THREE.Vector3) {
    this.dirty = true;
    this.update(0, focus, eye, 48, false);
    uniforms.uHole.value = 0;
    uniforms.uTime.value = 12;
  }

  update(dt: number, focus: THREE.Vector3, eye: THREE.Vector3, reach: number, cutaway: boolean) {
    uniforms.uTime.value += dt;
    uniforms.uFocus.value.copy(focus);
    if (this.dirty || !this.gathered || Math.hypot(this.gathered.x - focus.x, this.gathered.z - focus.z) > 9) {
      this.dirty = false;
      this.gathered = { x: focus.x, z: focus.z };
      const kinds = new Set<string>();
      for (const c of this.streamer.chunks.values()) for (const k of Object.keys(c.placements)) if (PROPS[k]) kinds.add(k);
      const ax = Math.round(focus.x / 100) * 100;
      const az = Math.round(focus.z / 100) * 100;
      for (const kind of kinds) {
        for (const low of PROPS[kind].low ? [false, true] : [false]) {
          const key = low ? `${kind} low` : kind;
          let pool = this.pools.get(key);
          if (!pool) {
            this.pools.set(key, (pool = new Pool(kind, low)));
            this.root.add(pool.mesh);
          }
          pool.gather(this.streamer, focus.x, focus.z, ax, az);
        }
      }
      const cx = chunkCoord(focus.x);
      const cz = chunkCoord(focus.z);
      let full = true;
      for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) if (!this.views.has(chunkKey(cx + x, cz + z))) full = false;
      if (full) uniforms.uFarHole.value.set((cx - 1) * 1000 + 2, (cx + 2) * 1000 - 2, (cz - 1) * 1000 + 2, (cz + 2) * 1000 - 2);
    }
    this.updatePorthole(dt, focus, eye, cutaway);

    // Shadows follow the walker, snapped to texels so edges never crawl.
    const half = Math.max(24, Math.min(90, reach));
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - half) > half * 0.06) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.near = 1;
      cam.far = 700;
      cam.updateProjectionMatrix();
    }
    const ahead = new THREE.Vector3().subVectors(focus, eye).setY(0).normalize().multiplyScalar(half * 0.45);
    const texel = (cam.right * 2) / 2048;
    const dir = uniforms.uSunDir.value;
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right);
    const c = focus.clone().add(ahead);
    const a = Math.round(c.dot(right) / texel) * texel;
    const b = Math.round(c.dot(up) / texel) * texel;
    c.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(dir, focus.dot(dir));
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(dir, 400);
  }

  dispose() {
    for (const key of [...this.views.keys()]) this.drop(key);
    for (const p of this.pools.values()) p.dispose();
    this.sun.shadow.dispose();
    this.sun.dispose();
    this.far?.geometry.dispose();
    this.root.removeFromParent();
  }
}
