import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, GROUND_STEP, JOG_SPEED, pointInRing, type BuildingCollider, type CollisionPayload } from "@somewhere/shared";
import { CameraRig, FAR, NEAR, STEEPEST, lensAt } from "./CameraRig.ts";
import { DEFAULTS, cameraSettings, sanitize } from "./cameraSettings.ts";

const DT = 1 / 60;
const box = (id: number, minX: number, minZ: number, maxX: number, maxZ: number, height: number): BuildingCollider => ({ id, minX, minZ, maxX, maxZ, height, top: height, ring: new Float32Array([minX, minZ, maxX, minZ, maxX, maxZ, minX, maxZ]) });

/** One square kilometre around (500, 500), flat unless told otherwise. */
function place({ buildings = [], covers, ground = () => 0 }: { buildings?: BuildingCollider[]; covers?: number[]; ground?: (x: number, z: number) => number } = {}) {
  const n = GROUND_SEGS + 1;
  const empty = new Float32Array();
  const world = new CollisionWorld();
  world.add({
    cx: 0, cz: 0, heights: Float32Array.from({ length: n * n }, (_, i) => ground((i % n) * GROUND_STEP, Math.floor(i / n) * GROUND_STEP)), waterHeights: null, buildings, waters: [],
    circles: empty, decks: empty, covers: covers && new Float32Array(covers), maxSlope: 0, doors: empty, bridges: empty, roads: [],
  } satisfies CollisionPayload);
  return world;
}

function stand(world: CollisionWorld, x = 500, z = 500) {
  const rig = new CameraRig();
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.12, 30000);
  const me = { x, y: world.height(x, z), z, vx: 0, vz: 0 };
  rig.snapTo(me.x, me.y, me.z, 0);
  rig.setMode("walk");
  const tick = (seconds = DT, each?: () => void) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      me.x += me.vx * DT;
      me.z += me.vz * DT;
      me.y = world.height(me.x, me.z);
      rig.update(DT, camera, me.x, me.y, me.z, me.vx, me.vz, world);
      each?.();
    }
  };
  tick(15);
  return { rig, camera, me, tick, looks: () => camera.getWorldDirection(new THREE.Vector3()) };
}
const drag = (rig: CameraRig, dx: number, dy: number) => { for (let i = 0; i < 40; i++) rig.orbit(dx / 40, dy / 40); };

beforeEach(() => cameraSettings.set(DEFAULTS));

describe("turning", () => {
  it("shows the whole of a turn in the very next frame", () => {
    const { rig, tick, looks } = stand(place());
    const from = looks();
    rig.orbit(200, 0);
    tick();
    const to = looks();
    const turned = Math.atan2(from.x, from.z) - Math.atan2(to.x, to.z);
    expect(turned).toBeCloseTo(-rig.yaw, 4);
    expect(turned, "right looks right").toBeGreaterThan(1);
    const after = looks();
    tick(1);
    expect(looks().distanceTo(after), "and nothing drifts on afterwards").toBeLessThan(1e-6);
  });
  it("goes all the way round, and from nearly straight down to nearly straight up without flipping", () => {
    const { rig, camera, tick, looks } = stand(place());
    for (const [dy, pitch] of [[2000, STEEPEST], [-4000, -STEEPEST]]) {
      for (let i = 0; i < 80; i++) {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        rig.orbit(0, dy / 80);
        tick();
        expect(new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).angleTo(up)).toBeLessThan(0.3);
      }
      expect(rig.pitch).toBe(pitch);
      expect((Math.asin(looks().y) * 180) / Math.PI).toBeCloseTo(-pitch, 1);
    }
    const seen = new Set<number>();
    for (let i = 0; i < 100; i++) {
      rig.orbit(10, 0);
      tick();
      seen.add(Math.floor(((Math.atan2(looks().x, looks().z) + Math.PI) / (Math.PI * 2)) * 12));
    }
    expect(seen.size).toBeGreaterThanOrEqual(12);
  });
  it("listens to sensitivity and both inversions", () => {
    const { rig } = stand(place());
    const by = () => { const was = [rig.yaw, rig.pitch]; rig.orbit(10, 10); return [rig.yaw - was[0], rig.pitch - was[1]]; };
    const [yaw, pitch] = by();
    cameraSettings.set({ sensitivity: 2 });
    expect(by()[0]).toBeCloseTo(yaw * 2, 6);
    cameraSettings.set({ sensitivity: 1, invertX: true, invertY: true });
    const [y, p] = by();
    expect(y).toBeCloseTo(-yaw, 6);
    expect(p).toBeCloseTo(-pitch, 6);
  });
});

describe("following", () => {
  it("stays exactly over a jogging walker, and does not slide when they stop", () => {
    const { rig, me, tick } = stand(place());
    let worst = 0;
    const off = () => (worst = Math.max(worst, Math.hypot(rig.focus.x - me.x, rig.focus.z - me.z)));
    me.vx = JOG_SPEED;
    tick(2, off);
    me.vx = 0;
    tick(1, off);
    expect(worst).toBeLessThan(0.01);
  });
  it("softens a step, and keeps up with a fall", () => {
    const { rig, me, camera } = stand(place());
    const empty = new CollisionWorld();
    const go = (y: number) => rig.update(DT, camera, me.x, y, me.z, 0, 0, empty);
    const from = rig.focus.y;
    go(0.3);
    expect(rig.focus.y - from, "a step is not a jolt").toBeLessThan(0.1);
    for (let i = 0; i < 60; i++) go(0.3);
    let y = 0.3;
    let [v, last, jolt] = [0, rig.focus.y, 0];
    for (let i = 0; i < 90; i++) {
      v += 20 * DT;
      y -= v * DT;
      go(y);
      expect(Math.abs(rig.focus.y - from - y)).toBeLessThan(0.52);
      jolt = Math.max(jolt, Math.abs(rig.focus.y - last) - v * DT);
      last = rig.focus.y;
    }
    expect(jolt, "and never by a leap").toBeLessThan(0.05);
  });
  it("swings round behind only in Follow, and not just after a hand has turned it", () => {
    const { rig, me, tick } = stand(place());
    rig.jump();
    tick(3);
    // Walking to the right of the view.
    me.vx = -5;
    tick(2);
    expect(rig.yaw).toBe(0);
    cameraSettings.set({ mode: "follow" });
    rig.orbit(0, 1);
    tick(1.5);
    expect(rig.yaw).toBe(0);
    tick(4);
    expect(rig.yaw).toBeLessThan(-0.7);
    expect(rig.yaw).toBeGreaterThan(-Math.PI / 2);
  });
});

describe("zoom", () => {
  it("runs from first person to high above in one go, and hides the doll only when it is in the way", () => {
    const { rig, camera, me, tick } = stand(place());
    for (let i = 0; i < 60; i++) rig.dolly(0.908);
    tick(2);
    expect(rig.first).toBe(true);
    expect(rig.veil).toBe(1);
    expect(Math.hypot(camera.position.x - me.x, camera.position.z - me.z)).toBeLessThan(0.02);
    expect(camera.position.y).toBeGreaterThan(1.2);
    expect(camera.fov).toBeGreaterThan(60);
    let last = rig.distance;
    let leap = 0;
    for (let i = 0; i < 60; i++) {
      rig.dolly(1.1);
      tick(0.1, () => { leap = Math.max(leap, Math.abs(rig.distance - last) / Math.max(2, last)); last = rig.distance; });
    }
    tick(2);
    expect(leap, "no jump anywhere on the way out").toBeLessThan(0.2);
    expect(rig.distance).toBeGreaterThan(60);
    expect(rig.veil).toBe(0);
    expect(camera.fov).toBeLessThan(26);
  });
  it("does not fall in or out of first person by a trembling finger", () => {
    const { rig } = stand(place());
    for (let i = 0; i < 60; i++) rig.dolly(0.9);
    rig.dolly(1.01);
    expect(rig.first).toBe(true);
    rig.dolly(1.1);
    expect(rig.first).toBe(false);
  });
  it("jumps between near and far", () => {
    const { rig, tick } = stand(place());
    rig.jump();
    tick(1.5);
    expect(rig.distance).toBeCloseTo(NEAR.distance, 1);
    rig.jump();
    tick(1.5);
    expect(rig.distance).toBeCloseTo(FAR.distance, 1);
    expect(lensAt(FAR.distance)).toBeCloseTo(28, 0);
  });
});

describe("what is in the way", () => {
  const inside = (list: BuildingCollider[], p: THREE.Vector3) => list.some((b) => p.y < b.top && pointInRing(p.x, p.z, b.ring));
  it("sinks to the ground looking up, comes close, and never goes under a hillside", () => {
    for (const ground of [() => 0, (x: number, z: number) => (x + z) * 0.35, (_: number, z: number) => Math.sin(z / 40) * 14]) {
      const world = place({ ground });
      const { rig, camera, tick } = stand(world);
      for (let turn = 0; turn < 8; turn++) {
        drag(rig, 120, 0);
        for (const dy of [-700, 700]) for (let i = 0; i < 50; i++) {
          rig.orbit(0, dy / 50);
          tick();
          expect(camera.position.y - world.height(camera.position.x, camera.position.z)).toBeGreaterThan(0.3);
        }
      }
    }
    const { rig, camera, tick } = stand(place());
    drag(rig, 0, -2000);
    tick(1);
    expect(camera.position.y).toBeLessThan(0.7);
    expect(rig.distance).toBeLessThan(3);
    expect(rig.veil).toBe(1);
  });
  it("is never in a wall while walking and turning between houses, near or far", () => {
    const row = Array.from({ length: 24 }, (_, i) => box(i, i % 2 ? 505 : 485, 440 + Math.floor(i / 2) * 10, i % 2 ? 515 : 495, 449.6 + Math.floor(i / 2) * 10, 7 + ((i * 5) % 14)));
    for (const near of [true, false]) {
      const { rig, camera, me, tick } = stand(place({ buildings: row }), 504, 445);
      if (near) rig.jump();
      me.vz = 5;
      let bad = 0;
      tick(16, () => {
        rig.orbit(4, Math.sin(me.z) * 6);
        if (inside(row, camera.position)) bad++;
      });
      expect(bad).toBe(0);
    }
  });
  it("comes in at once, waits, and eases back out", () => {
    const wall = [box(1, 480, 490, 520, 492, 12)];
    const { rig, me, tick } = stand(place({ buildings: wall }), 540, 500);
    rig.jump();
    tick(2);
    drag(rig, 0, -30);
    tick(1);
    const clear = rig.distance;
    const slide = (x: number) => { me.x = x; tick(); };
    me.z = 494;
    slide(500);
    tick(0.1);
    expect(rig.distance, "in front of the wall within a blink").toBeLessThan(2);
    const held = rig.distance;
    slide(540);
    tick(0.15);
    expect(rig.distance).toBeCloseTo(held, 1);
    tick(2.5);
    expect(rig.distance).toBeCloseTo(clear, 1);
  });
  it("does not twitch along an uneven row", () => {
    const row = Array.from({ length: 30 }, (_, i) => box(i, 490, 400 + i * 7, 498 + (i % 3) * 0.15, 406.9 + i * 7, 9));
    const { rig, me, tick } = stand(place({ buildings: row }), 499.1, 430);
    rig.jump();
    drag(rig, 30, 0);
    tick(2);
    me.vz = 5;
    let [turns, way, last] = [0, 0, rig.distance];
    tick(12, () => {
      const v = rig.distance - last;
      last = rig.distance;
      if (Math.abs(v) < 0.02) return;
      if (way && Math.sign(v) !== way) turns++;
      way = Math.sign(v);
    });
    expect(turns).toBeLessThan(5);
  });
  it("stays beneath a roof over the walk", () => {
    const { rig, camera, tick } = stand(place({ covers: [500, 450, 500, 550, 2, 2.6, 2.6] }));
    rig.jump();
    drag(rig, 0, 40);
    tick(2);
    expect(camera.position.y).toBeLessThan(2.6);
  });
});

describe("composed views", () => {
  it("holds an arrival until the first touch, then hands over without a jump", () => {
    const world = place();
    const rig = new CameraRig();
    const camera = new THREE.PerspectiveCamera();
    const tick = () => rig.update(DT, camera, 500, 0, 500, 0, 0, world);
    rig.snapTo(500, 0, 500, 0);
    rig.open(1, { pitch: -13, fov: 52, height: 1.6 });
    for (let i = 0; i < 400; i++) tick();
    expect(camera.fov).toBeCloseTo(52, 1);
    expect(camera.position.y).toBeCloseTo(1.6 + Math.sin(THREE.MathUtils.degToRad(3)) * 7.6, 2);
    rig.orbit(1, 0);
    let last = camera.position.clone();
    let [leap, lens] = [0, camera.fov];
    for (let i = 0; i < 120; i++) {
      tick();
      leap = Math.max(leap, camera.position.distanceTo(last));
      expect(Math.abs(camera.fov - lens)).toBeLessThan(0.6);
      last = camera.position.clone();
      lens = camera.fov;
    }
    expect(leap, "never faster than a brisk walk").toBeLessThan(0.12);
    expect(rig.pitch).toBe(-13);
  });
  it("comes back from decorating and from the postcard camera to the view that was left", () => {
    const { rig, tick } = stand(place());
    rig.jump();
    drag(rig, 0, 60);
    const { pitch, zoom } = rig;
    for (const away of [() => rig.setMode("arrange"), () => rig.frame(new THREE.Vector3(501, 0, 500), 1, 0.8)]) {
      away();
      tick(2);
      expect(rig.zoom).not.toBe(zoom);
      expect(rig.veil).toBe(0);
      rig.release();
      rig.setMode("walk");
      tick(2);
      expect([rig.pitch, rig.zoom]).toEqual([pitch, zoom]);
    }
  });
  it("keeps still on its tripod", () => {
    const { rig } = stand(place());
    rig.still = true;
    const { yaw, pitch, zoom } = rig;
    rig.orbit(50, 50);
    rig.dolly(2);
    rig.jump();
    expect([rig.yaw, rig.pitch, rig.zoom]).toEqual([yaw, pitch, zoom]);
  });
});

it("makes sense of whatever settings were stored", () => {
  expect(sanitize(null)).toEqual(DEFAULTS);
  expect(sanitize({ mode: "orbital", lock: "yes", sensitivity: "fast", invertY: 1 })).toEqual(DEFAULTS);
  expect(sanitize({ mode: "follow", sensitivity: 99, invertY: true })).toEqual({ ...DEFAULTS, mode: "follow", sensitivity: 3, invertY: true });
});
