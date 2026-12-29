import * as THREE from "three";
import { FAR_SEGS, REGIONS, landscapeAt, lightAt } from "@somewhere/scenes";
import { CHUNK_SIZE, GROUND_SEGS, GROUND_STEP, GROUND_TEX, PLACEMENT_CELLS, chunkCoord, chunkKey, type ChunkPayload, type SurfaceBuffers } from "@somewhere/shared";
import { insideOrNear } from "./footprint.ts";
import { PROPS } from "./kit.ts";
import { Mirror } from "./Mirror.ts";
import { farTerrainMaterial, instancedMaterial, skyMaterial, surfaceMaterial, terrainMaterial, uniforms, waterMaterial } from "./materials.ts";
import { Night, type Glow } from "./Night.ts";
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

/** What shines after dark: homes, shops and lamps, each in its own way. */
const SHINES: Record<string, 1 | 2 | 3> = { window: 1, door: 1, shopfront: 2, vending: 2, lampPost: 3, lampLantern: 3 };
/** Where the bulb is on each kind of street lamp: how high, and how far out over the street. */
const BULBS: Record<string, [up: number, out: number]> = { lampPost: [3.35, 0.55], lampLantern: [2.9, 0] };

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
    const { material, depth } = instancedMaterial(range, Boolean(prop.foliage), SHINES[kind] ?? 0);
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

/** The horizon, and a finer ring inside it where the country itself is the sight. */
export type Relief = "far" | "mid";

/** Seconds that wind, water and clouds run on, from the room's shared clock. Kept small enough for a shader to count finely. */
const skyClock = (ms: number) => (ms / 1000) % 21600;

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
  private mirror = new Mirror();
  /** What nearer, finer terrain already covers, for each ring of relief. */
  private holes = { far: { value: new THREE.Vector4() }, mid: { value: new THREE.Vector4() } };
  private relief: Partial<Record<Relief, THREE.Mesh>> = {};
  private reliefData: Partial<Record<Relief, { x: number; z: number; size: number; heights: Float32Array }>> = {};
  private reliefMaterial = { far: farTerrainMaterial(this.holes.far), mid: farTerrainMaterial(this.holes.mid, 70) };
  private gridIndex: THREE.BufferAttribute;
  private gathered: { x: number; z: number } | null = null;
  private dirty = true;
  private themed = false;
  readonly night: Night;
  /** Lights people brought with them. */
  glows: Glow[] = [];
  /** Where lamps matter most, when that is not where the walker stands. */
  lampsAt: THREE.Vector3 | null = null;
  private lamps: Glow[] = [];

  constructor(private streamer: ChunkStreamer) {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMaterial());
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.root.add(sky);
    const air = new THREE.HemisphereLight("#DDE8F5", "#E3BE98", 2.75);
    this.night = new Night(this.sun, air, streamer.origin.lat);
    this.root.add(air, this.night.stars);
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
    streamer.onRelief = (ring, x, z, size, h) => this.setRelief(ring, x, z, size, h);
    uniforms.uElevation.value = streamer.origin.elevation0;
    // Permanent snow sits lower toward the poles.
    const lat = Math.abs(streamer.origin.lat);
    uniforms.uSnowline.value = Math.max(150, 5200 - Math.max(0, lat - 15) * 92);
    this.lightFor(streamer.origin.lat, streamer.origin.lon);
  }

  /** Sun and air for the place the room opened at. Both come from what stands there, never from how people arrived. */
  private lightFor(lat: number, lon: number) {
    const { sun, haze } = lightAt(lat, lon);
    const [bearing, altitude] = [((sun?.bearing ?? 310) * Math.PI) / 180, ((sun?.altitude ?? 54.7) * Math.PI) / 180];
    if (sun) uniforms.uSunDir.value.set(Math.sin(bearing) * Math.cos(altitude), Math.sin(altitude), -Math.cos(bearing) * Math.cos(altitude));
    else uniforms.uSunDir.value.set(-0.5, 0.92, -0.42).normalize();
    const land = landscapeAt(lat, lon);
    uniforms.uHaze.value = haze ?? land?.haze ?? 0.0006;
    uniforms.uStrata.value?.dispose();
    uniforms.uStrata.value = null;
    uniforms.uStrataRange.value.set(0, 1, 0);
    if (!land) return;
    const n = 256;
    const lo = land.strata[0].to - 120;
    const hi = land.strata[land.strata.length - 1].to;
    const data = new Float32Array(n * 4);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const y = lo + ((hi - lo) * (i + 0.5)) / n;
      const at = land.strata.findIndex((s) => y < s.to);
      const here = land.strata[at < 0 ? land.strata.length - 1 : at];
      c.set(here.color);
      // One formation grades into the next over a dozen metres of fallen rock.
      const next = land.strata[at + 1];
      if (at >= 0 && next && here.to - y < 14) c.lerp(new THREE.Color(next.color), (1 - (here.to - y) / 14) * 0.5);
      data.set([c.r, c.g, c.b, 1], i * 4);
    }
    const strip = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.FloatType);
    strip.needsUpdate = true;
    uniforms.uStrata.value = strip;
    uniforms.uStrataRange.value.set(lo, hi, 1);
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
    return mesh;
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
    const water = this.surface(p.waterMesh, this.water, view, false);
    if (water && p.still !== undefined) {
      const level = p.still;
      water.onBeforeRender = (gl, scene, camera) => this.mirror.look(gl, scene, camera as THREE.PerspectiveCamera, level, water);
    }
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

  /** The coarse ring's own surface at a world point, following the very triangles it is drawn with. */
  private farHeight(x: number, z: number): number | null {
    const f = this.reliefData.far;
    if (!f) return null;
    const u = ((x - f.x) / f.size + 0.5) * FAR_SEGS, v = ((z - f.z) / f.size + 0.5) * FAR_SEGS;
    const ix = Math.floor(u), iz = Math.floor(v);
    if (ix < 0 || iz < 0 || ix >= FAR_SEGS || iz >= FAR_SEGS) return null;
    const at = (a: number, b: number) => f.heights[(iz + b) * (FAR_SEGS + 1) + ix + a];
    const fu = u - ix, fv = v - iz;
    return fu + fv <= 1
      ? at(0, 0) + (at(1, 0) - at(0, 0)) * fu + (at(0, 1) - at(0, 0)) * fv
      : at(1, 1) + (at(0, 1) - at(1, 1)) * (1 - fu) + (at(1, 0) - at(1, 1)) * (1 - fv);
  }

  private setRelief(ring: Relief, x: number, z: number, size: number, heights: Float32Array) {
    this.reliefData[ring] = { x, z, size, heights };
    this.drawRelief(ring);
    // The finer ring's edge is bent to meet the coarser one, so it follows whenever that changes.
    if (ring === "far" && this.reliefData.mid) this.drawRelief("mid");
  }

  private drawRelief(ring: Relief) {
    const { x, z, size, heights } = this.reliefData[ring]!;
    const n = FAR_SEGS + 1;
    const rim = [...Array.from({ length: n }, (_, i) => i), ...Array.from({ length: n }, (_, i) => i * n + n - 1), ...Array.from({ length: n }, (_, i) => n * n - 1 - i), ...Array.from({ length: n }, (_, i) => (n - 1 - i) * n)];
    const pos = new Float32Array((n * n + rim.length) * 3);
    const step = size / FAR_SEGS;
    for (let i = 0; i < n * n; i++) {
      pos[i * 3] = ((i % n) - FAR_SEGS / 2) * step;
      pos[i * 3 + 1] = heights[i] - (ring === "far" ? 4 : 2);
      pos[i * 3 + 2] = (Math.floor(i / n) - FAR_SEGS / 2) * step;
      if (ring !== "mid") continue;
      const inward = Math.min(i % n, Math.floor(i / n), n - 1 - (i % n), n - 1 - Math.floor(i / n)) / 12;
      const far = inward < 1 ? this.farHeight(x + pos[i * 3], z + pos[i * 3 + 2]) : null;
      if (far !== null) pos[i * 3 + 1] += (far - heights[i]) * (1 - inward * inward * (3 - 2 * inward));
    }
    const idx: number[] = [];
    for (let iz = 0; iz < FAR_SEGS; iz++) for (let ix = 0; ix < FAR_SEGS; ix++) {
      const a = iz * n + ix;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    // A skirt hangs from the edge, so two rings of different fineness never show sky between them.
    rim.forEach((from, i) => {
      const at = n * n + i;
      pos.set([pos[from * 3], pos[from * 3 + 1] - 260, pos[from * 3 + 2]], at * 3);
      if (i + 1 < rim.length) idx.push(from, at, rim[i + 1], rim[i + 1], at, at + 1, from, rim[i + 1], at, rim[i + 1], at + 1, at);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // The skirt is wound both ways, which would cancel its normals to nothing; it borrows the edge's instead.
    const normal = g.getAttribute("normal") as THREE.BufferAttribute;
    const edge = rim.map((from) => {
      const [i, j] = [Math.min(n - 2, Math.max(1, from % n)), Math.min(n - 2, Math.max(1, Math.floor(from / n)))];
      return [normal.getX(j * n + i), normal.getY(j * n + i), normal.getZ(j * n + i)] as const;
    });
    rim.forEach((from, i) => { normal.setXYZ(from, ...edge[i]); normal.setXYZ(n * n + i, ...edge[i]); });
    const had = !!this.relief[ring];
    this.relief[ring]?.geometry.dispose();
    this.relief[ring]?.removeFromParent();
    const mesh = new THREE.Mesh(g, this.reliefMaterial[ring]);
    mesh.position.set(x, 0, z);
    mesh.frustumCulled = false;
    this.relief[ring] = mesh;
    if (ring === "mid") {
      if (!had) this.holes.mid.value.copy(this.holes.far.value);
      this.holes.far.value.set(x - size / 2 + 30, x + size / 2 - 30, z - size / 2 + 30, z + size / 2 - 30);
      this.dirty = true;
    }
    this.root.add(mesh);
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

  private lampsNear(x: number, z: number): Glow[] {
    const found: Glow[] = [];
    for (const c of this.streamer.chunks.values()) for (const [kind, [up, out]] of Object.entries(BULBS)) {
      const data = c.placements[kind]?.data;
      if (!data) continue;
      for (let i = 0; i < data.length; i += STRIDE) {
        const [px, py, pz, turn] = data.subarray(i, i + 4);
        const [wx, wz] = [c.cx * CHUNK_SIZE + px, c.cz * CHUNK_SIZE + pz];
        if (Math.hypot(wx - x, wz - z) < 90) found.push({ x: wx + Math.sin(turn) * out, y: py + up * data[i + 5], z: wz + Math.cos(turn) * out, reach: 13, tint: [3.3, 2.0, 0.92] });
      }
    }
    return found;
  }

  /** Compose for a postcard: everything sharpest around the picture, nothing cut away. */
  compose(focus: THREE.Vector3, eye: THREE.Vector3, now: number) {
    this.dirty = true;
    this.update(0, focus, eye, 48, false, now);
    uniforms.uHole.value = 0;
    // The clouds, the water and the leaves are caught at the click, the same for everyone in the picture.
    uniforms.uTime.value = skyClock(now);
  }

  update(dt: number, focus: THREE.Vector3, eye: THREE.Vector3, reach: number, cutaway: boolean, now: number) {
    // Everyone in a room sees the same clouds. Small disagreements about the time are eased away unseen.
    const late = skyClock(now) - uniforms.uTime.value - dt;
    uniforms.uTime.value += dt + (Math.abs(late) > 1 ? late : late * 0.05);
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
      this.lamps = this.lampsNear(focus.x, focus.z);
      const [cx, cz] = [chunkCoord(focus.x), chunkCoord(focus.z)];
      const whole = (x: number, z: number) => [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => this.views.has(chunkKey(x + i, z + j))));
      // Rooms open on the corner of four chunks, where a hair's breadth decides which one the walker is in. Any whole block
      // around them will do, the one they stand in the middle of before all others.
      const block = [0, 1, -1].flatMap((i) => [0, 1, -1].map((j) => [cx + i, cz + j] as const)).find(([x, z]) => whole(x, z));
      // Steep country needs the coarser ground to reach a little way in under the finer.
      const lap = this.relief.mid ? 34 : 2;
      if (block) (this.relief.mid ? this.holes.mid : this.holes.far).value.set((block[0] - 1) * 1000 + lap, (block[0] + 2) * 1000 - lap, (block[1] - 1) * 1000 + lap, (block[1] + 2) * 1000 - lap);
    }
    this.updatePorthole(dt, focus, eye, cutaway);
    this.night.update(now, this.lampsAt ?? focus, [...this.glows, ...this.lamps]);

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
    this.night.dispose();
    this.mirror.dispose();
    for (const key of [...this.views.keys()]) this.drop(key);
    for (const p of this.pools.values()) p.dispose();
    this.sun.shadow.dispose();
    this.sun.dispose();
    for (const m of Object.values(this.relief)) m.geometry.dispose();
    this.root.removeFromParent();
  }
}
