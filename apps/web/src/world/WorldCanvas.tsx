import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { AvatarSpec } from "@somewhere/shared";
import type { RoomClient } from "../net/RoomClient.ts";
import { Game, type GameEvents } from "./Game.ts";

type Props = {
  room: RoomClient;
  avatar: AvatarSpec;
  events: GameEvents;
  onGame: (game: Game | null) => void;
  /** A click or tap that was not a drag. */
  onTap: (game: Game, x: number, y: number) => void;
  onHover: (game: Game, x: number, y: number) => void;
};

function Runner({ overlay, ...props }: Props & { overlay: HTMLElement }) {
  const gl = useThree((s) => s.gl);
  const [game, setGame] = useState<Game | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const g = new Game(gl, latest.current.room, latest.current.room.welcome!, latest.current.avatar, overlay, {
      onReady: (i) => latest.current.events.onReady(i),
      onFail: (m, r) => latest.current.events.onFail(m, r),
      onStreet: (n) => latest.current.events.onStreet(n),
      onHeld: (h) => latest.current.events.onHeld(h),
      onReach: (a) => latest.current.events.onReach(a),
      onSay: (t) => latest.current.events.onSay(t),
      onPostcard: (c) => latest.current.events.onPostcard(c),
    });
    setGame(g);
    latest.current.onGame(g);
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = g;
    const el = gl.domElement;
    const points = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let tap: { x: number; y: number; at: number } | null = null;
    const down = (e: PointerEvent) => {
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      tap = points.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
      el.setPointerCapture(e.pointerId);
      g.rig.dragging = true;
    };
    const move = (e: PointerEvent) => {
      const p = points.get(e.pointerId);
      if (!p) return latest.current.onHover(g, e.clientX, e.clientY);
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 5) tap = null;
      if (points.size === 2) {
        const [a, b] = [...points.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) g.rig.dolly(pinch / d);
        pinch = d;
      } else if (!tap) {
        if ((e.buttons & 2 || e.shiftKey) && g.rig.mode === "postcard") g.rig.slide(e.clientX - p.x, e.clientY - p.y);
        else g.rig.orbit(e.clientX - p.x, e.clientY - p.y);
      }
      p.x = e.clientX;
      p.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      points.delete(e.pointerId);
      pinch = 0;
      g.rig.dragging = points.size > 0;
      if (tap && e.type === "pointerup" && performance.now() - tap.at < 350) latest.current.onTap(g, e.clientX, e.clientY);
      tap = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      g.rig.dolly(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0016));
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", menu);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", menu);
      latest.current.onGame(null);
      g.dispose();
    };
  }, [gl, overlay]);

  // A positive priority hands the frame to the game's own render pipeline.
  useFrame((_, dt) => game?.frame(dt), 1);
  return null;
}

export function WorldCanvas(props: Props) {
  const [overlay, setOverlay] = useState<HTMLElement | null>(null);
  return (
    <div className="world">
      <Canvas gl={{ antialias: false, powerPreference: "high-performance", stencil: false }} dpr={[1, 1.5]} style={{ touchAction: "none" }}>
        {overlay && <Runner {...props} overlay={overlay} />}
      </Canvas>
      <div ref={setOverlay} className="marks" />
    </div>
  );
}
