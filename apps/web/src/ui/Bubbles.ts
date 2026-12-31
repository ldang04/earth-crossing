import * as THREE from "three";
import { chatLength } from "@somewhere/shared";
import { calm } from "../world/Effects.ts";
import type { Markers } from "./Markers.ts";

/** Metres from the point just over a head, where the name hangs, up to the tip of the bubble. That point already clears an emote's symbol. */
export const BUBBLE_LIFT = 0.3;
/** Messages standing over one person at a time. */
const STACK = 3;
/** Between two bubbles of one person, and between two people. */
const NEXT = 5;
const APART = 10;
/** The pills along the top of the screen stay clear, and so do its sides. */
const TOP = 72;
const SIDE = 10;
/** A message that arrived while nobody was looking is still shown, unless it is this old. */
const STALE = 60_000;
const LEAVE = 380;

/** Long enough to read, never long enough to be in the way: 4 to 10 seconds. */
export const bubbleLife = (text: string) => 1000 * THREE.MathUtils.clamp(3.2 + chatLength(text) * 0.062, 4, 10);

type Line = { ref: number; el: HTMLElement; paper: HTMLElement; life: number; came: number; shown: number; left: number; w: number; h: number; x: number; y: number | null };
type Speaker = {
  id: string; root: HTMLElement; lines: Line[]; size: number; screen: string; below: boolean; placed: boolean;
  /** Where the tip wants to be, where the stack is drawn from there, and how much room it takes. */
  tip: { x: number; y: number }; off: { x: number; y: number }; want: { x: number; y: number }; w: number; h: number; metres: number;
};
/** `tall` is how far `at` is off the ground. `inside` is our own head with the lens in it, or looking up past it: there is nothing to hang a bubble over. */
type Head = { id: string; at: THREE.Vector3; tall: number; inside?: boolean };

/** What people say, over their heads. Kept apart, kept on the screen, and gone again after a few seconds. */
export class Bubbles {
  private speakers = new Map<string, Speaker>();
  private last = 0;
  private v = new THREE.Vector3();
  constructor(private host: HTMLElement) {}

  say(id: string, text: string, ref = 0) {
    let s = this.speakers.get(id);
    if (!s) {
      const root = document.createElement("div");
      root.className = "talk";
      // The words are read out by the live region beside the field. These come and go too quickly to be read twice.
      root.setAttribute("aria-hidden", "true");
      root.style.display = "none";
      this.host.append(root);
      s = { id, root, lines: [], size: 0, screen: "", below: false, placed: false, tip: { x: 0, y: 0 }, off: { x: 0, y: 0 }, want: { x: 0, y: 0 }, w: 0, h: 0, metres: 0 };
      this.speakers.set(id, s);
    }
    const el = document.createElement("div");
    const paper = document.createElement("div");
    const words = document.createElement("span");
    el.className = "talk-line";
    paper.className = "talk-paper";
    paper.dir = "auto";
    words.textContent = text;
    paper.append(words);
    el.append(paper);
    s.root.append(el);
    s.lines.push({ ref, el, paper, life: bubbleLife(text), came: performance.now(), shown: 0, left: 0, w: 0, h: 0, x: 0, y: null });
    // Frames stop in a hidden tab, and messages do not.
    while (s.lines.length > STACK + 3) s.lines.shift()!.el.remove();
  }

  /** Take back one that did not get through. */
  unsay(id: string, ref: number) {
    const s = this.speakers.get(id);
    const line = s?.lines.find((l) => l.ref === ref);
    if (!s || !line) return;
    line.el.remove();
    s.lines.splice(s.lines.indexOf(line), 1);
  }

  /** Out of sight while a picture is being framed. */
  hide() {
    for (const s of this.speakers.values()) s.root.style.display = "none";
  }

  clear(id?: string) {
    for (const s of [...this.speakers.values()]) {
      if (id !== undefined && s.id !== id) continue;
      s.root.remove();
      this.speakers.delete(s.id);
    }
  }

  private project(at: THREE.Vector3, lift: number, camera: THREE.PerspectiveCamera, w: number, h: number) {
    this.v.set(at.x, at.y + lift, at.z).project(camera);
    return { x: (this.v.x * 0.5 + 0.5) * w, y: (0.5 - this.v.y * 0.5) * h };
  }

  update(heads: Head[], camera: THREE.PerspectiveCamera, markers: Markers) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.speakers.size) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const bottom = h - markers.floor - 12;
    const still = calm();
    const ease = still ? 1 : 1 - Math.exp(-dt / 0.09);
    const out: Speaker[] = [];

    for (const s of [...this.speakers.values()]) {
      const head = heads.find((q) => q.id === s.id);
      for (const l of [...s.lines]) {
        const over = l.left ? now - l.left > LEAVE : !l.shown && now - l.came > STALE;
        if (!over) continue;
        l.el.remove();
        s.lines.splice(s.lines.indexOf(l), 1);
      }
      if (!s.lines.length) {
        this.clear(s.id);
        continue;
      }
      s.root.style.display = head ? "" : "none";
      if (!head) continue;
      this.lay(s, head, camera, markers, w, h, bottom, now, ease);
      out.push(s);
    }

    this.part(out, markers, w, bottom);
    for (const s of out) {
      // The first word appears where it belongs. Only later moves are eased.
      if (!s.placed) s.off = { ...s.want };
      s.placed = true;
      s.off.x += (s.want.x - s.off.x) * ease;
      s.off.y += (s.want.y - s.off.y) * ease;
      const half = s.w / 2 + SIDE;
      const x = THREE.MathUtils.clamp(s.tip.x + s.off.x, half, Math.max(half, w - half));
      const y = s.tip.y + s.off.y;
      s.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const near = s.lines.filter((l) => !l.left).at(-1) ?? s.lines[s.lines.length - 1];
      for (const l of s.lines) {
        // A short line under a long one leans toward whoever is speaking.
        const play = Math.max(0, (s.w - l.w) / 2);
        const lean = THREE.MathUtils.clamp(s.tip.x - x, -play, play);
        l.x += (lean - l.x) * (l.shown === now ? 1 : ease);
        l.el.style.transform = `translate(-50%, 0) translate(${l.x.toFixed(1)}px, ${((s.below ? 1 : -1) * (l.y ?? 0)).toFixed(1)}px)`;
      }
      const reach = Math.max(0, near.w / 2 - 22);
      s.root.style.setProperty("--tip", `${THREE.MathUtils.clamp(s.tip.x - x - near.x, -reach, reach).toFixed(1)}px`);
    }
    // Whoever is nearest is in front.
    out.sort((a, b) => b.metres - a.metres).forEach((s, i) => (s.root.style.zIndex = String(i + 1)));
  }

  /** One person's stack: which messages stand, how large, and whether they go over the head or under the feet. */
  private lay(s: Speaker, head: Head, camera: THREE.PerspectiveCamera, markers: Markers, w: number, h: number, bottom: number, now: number, ease: number) {
    s.metres = head.at.distanceTo(camera.position);
    const spot = markers.spots.get(s.id);
    const edge = Boolean(spot?.edge);
    // Text grows and shrinks far less than the dolls do, so it is never a speck and never a billboard.
    const metre = h / (2 * s.metres * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const size = edge ? 15 : THREE.MathUtils.clamp(16 * (metre / 60) ** 0.3, 14, 19);
    const resized = Math.abs(size - s.size) > 0.8 || s.screen !== `${w}x${h}`;
    if (resized) {
      s.size = Math.round(size);
      s.screen = `${w}x${h}`;
      s.root.style.fontSize = `${s.size}px`;
    }
    for (const l of s.lines) {
      if (!resized && l.w) continue;
      this.fit(l);
    }

    const live = s.lines.filter((l) => !l.left);
    live.forEach((l, i) => {
      l.shown ||= now;
      if (now - l.shown > l.life || i < live.length - STACK) l.left = now;
    });
    const standing = live.filter((l) => !l.left).reverse();
    const first = standing[0]?.h ?? s.h;

    let x: number, over: number, under: number;
    if (head.inside) {
      x = w / 2;
      over = under = bottom;
    } else if (spot && edge) {
      // Beside the arrow. The label is about thirty pixels tall.
      x = spot.x;
      over = spot.y - 24;
      under = spot.y + 24;
    } else {
      const tip = this.project(head.at, BUBBLE_LIFT, camera, w, h);
      const name = spot?.y ?? this.project(head.at, 0, camera, w, h).y;
      x = tip.x;
      over = Math.min(tip.y, name - (spot ? 42 : 14));
      under = this.project(head.at, -head.tall, camera, w, h).y + 16;
    }
    // Someone near the top of the screen speaks from under their feet, so the words never cover them.
    const was = s.below ? under : over;
    const fits = over - first > TOP + (s.below ? 24 : 0);
    const below = !fits && under + first < bottom;
    if (below !== s.below && s.placed) s.off.y += was - (below ? under : over);
    s.below = below;
    s.root.classList.toggle("below", below);
    s.tip.x = x;
    s.tip.y = below ? Math.max(under, TOP) : THREE.MathUtils.clamp(over, Math.min(TOP + first, bottom), bottom);

    // The last one to fade keeps the place it had.
    if (standing.length) s.w = s.h = 0;
    let y = 0;
    standing.forEach((l, i) => {
      // An older message with no room left on the screen waits out of sight.
      const crowded = i > 0 && (below ? s.tip.y + y + l.h > bottom : s.tip.y - y - l.h < TOP);
      l.y = l.y === null ? y : l.y + (y - l.y) * ease;
      l.el.style.opacity = crowded ? "0" : i === 2 ? "0.8" : i === 1 ? "0.94" : "1";
      l.el.classList.toggle("near", i === 0);
      if (crowded) return;
      s.w = Math.max(s.w, l.w);
      s.h = y + l.h;
      y += l.h + NEXT;
    });
    for (const l of s.lines) {
      if (!l.left) continue;
      l.el.style.opacity = "0";
      if (standing.length) l.el.classList.remove("near");
      l.y = (l.y ?? 0) + ease * 2;
    }
  }

  /** Paper cut to the words. A browser leaves a wrapped line's box as wide as it was allowed to be. */
  private fit(l: Line) {
    l.paper.style.width = "";
    const words = document.createRange();
    words.selectNodeContents(l.paper.firstChild!);
    // Both are measured mid-pop, so only their proportion is to be trusted.
    const full = l.paper.offsetWidth;
    const pad = 2 * parseFloat(getComputedStyle(l.paper.firstChild as Element).paddingLeft);
    const text = (words.getBoundingClientRect().width / Math.max(1, l.paper.getBoundingClientRect().width)) * full;
    if (text + pad < full - 6) l.paper.style.width = `${Math.ceil(text + pad) + 2}px`;
    l.w = l.paper.offsetWidth;
    l.h = l.paper.offsetHeight;
  }

  /** Nobody's words cover anybody else's: side by side when the screen is wide enough, one above the other when it is not. */
  private part(all: Speaker[], markers: Markers, w: number, bottom: number) {
    for (const s of all) s.want = { x: 0, y: 0 };
    const list = all.filter((s) => s.h > 0);
    if (!list.length) return;
    const box = new Map(list.map((s) => [s, { x: 0, y: 0 }]));
    const keep = (s: Speaker, x: number) => THREE.MathUtils.clamp(x, s.w / 2 + SIDE, Math.max(s.w / 2 + SIDE, w - s.w / 2 - SIDE));
    for (const s of list) Object.assign(box.get(s)!, { x: keep(s, s.tip.x), y: s.below ? s.tip.y : s.tip.y - s.h });
    const tall = (a: Speaker, b: Speaker) => {
      const p = box.get(a)!;
      const q = box.get(b)!;
      return Math.min(p.y + a.h, q.y + b.h) - Math.max(p.y, q.y) + APART;
    };
    const across = (a: Speaker, b: Speaker) => (a.w + b.w) / 2 + APART - Math.abs(box.get(a)!.x - box.get(b)!.x);
    const names = [...markers.spots.values()].map((n) => ({ x: n.x, y: n.y - (n.edge ? 15 : 30), w: n.wide, h: 30 }));
    const beside = (y: number, h: number, o: { y: number; h: number }) => y + h + 7 > o.y && y < o.y + o.h + 7;
    for (let round = 0; round < 12; round++) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]];
        const over = across(a, b);
        if (over <= 0.5 || tall(a, b) <= APART * 0.5) continue;
        // Leaning on where they already are keeps two people who cross from swapping sides every frame.
        const lean = a.tip.x + a.off.x * 0.5 - b.tip.x - b.off.x * 0.5 || (a.id < b.id ? -1 : 1);
        const push = (Math.sign(lean) * over) / 2;
        const p = box.get(a)!;
        const q = box.get(b)!;
        p.x = keep(a, p.x + push);
        q.x = keep(b, q.x - push);
      }
      // Step off names too, a friend's or, where the screen is short, the speaker's own. Not when that only lands on another.
      for (const s of list) for (const n of names) {
        const p = box.get(s)!;
        const over = (s.w + n.w) / 2 + 6 - Math.abs(p.x - n.x);
        if (over <= 0.5 || !beside(p.y, s.h, n)) continue;
        const side = s.tip.x + s.off.x * 0.5 - n.x;
        const to = keep(s, p.x + (Math.abs(side) > 1 ? Math.sign(side) : n.x < w / 2 ? 1 : -1) * over);
        if (!names.some((m) => m !== n && beside(p.y, s.h, m) && Math.abs(to - m.x) < (s.w + m.w) / 2 + 5)) p.x = to;
      }
    }
    // Whoever is still in the way takes the nearest free place higher up, or failing that lower down. The nearest person chooses first.
    const taken = [...names];
    for (const s of [...list].sort((a, b) => a.metres - b.metres)) {
      const p = box.get(s)!;
      const near = taken.filter((o) => Math.abs(p.x - o.x) < (s.w + o.w) / 2 + 5);
      const free = (y: number) => y >= TOP && y + s.h <= bottom && !near.some((o) => beside(y, s.h, o));
      if (near.some((o) => beside(p.y, s.h, o))) {
        const higher = near.map((o) => o.y - s.h - 8).filter((y) => y < p.y && free(y));
        const lower = near.map((o) => o.y + o.h + 8).filter((y) => y > p.y && free(y));
        const [first, second] = s.below ? [lower, higher] : [higher, lower];
        const best = first.length ? first : second;
        if (best.length) p.y = best.reduce((a, b) => (Math.abs(b - p.y) < Math.abs(a - p.y) ? b : a));
      }
      taken.push({ x: p.x, y: p.y, w: s.w, h: s.h });
    }
    for (const s of list) {
      const at = box.get(s)!;
      s.want = { x: at.x - s.tip.x, y: at.y - (s.below ? s.tip.y : s.tip.y - s.h) };
    }
  }
}
