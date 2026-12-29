import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { CATALOG, visitLabel, type Destination, type LauncherSlot } from "@somewhere/shared";
import { outline } from "./outline.ts";

/** The warm-white outline, in design pixels. */
const RIM = 5;
const MORPH_MS = 320;

type Props = {
  dest: Destination;
  slot: LauncherSlot;
  pending: boolean;
  onVisit: (dest: Destination) => void;
};

/** One hand-cut window onto a destination: a semantic button holding a picture in its own outline, and a caption. */
export function DestinationButton({ dest, slot, pending, onVisit }: Props) {
  const clip = useId();
  const [alive, setAlive] = useState(false);
  const [lost, setLost] = useState(false);
  const cut = useRef<SVGPathElement>(null);
  const rim = useRef<SVGPathElement>(null);
  const sway = useRef(0);
  const shape = CATALOG.launcher.silhouettes[dest.id];

  // The outline is moved by hand, because not every browser can transition a path inside a clip.
  useEffect(() => {
    const goal = alive ? 1 : 0;
    const from = sway.current;
    if (from === goal) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / MORPH_MS));
      sway.current = from + (goal - from) * (1 - (1 - t) ** 3);
      const d = outline(shape, sway.current);
      cut.current?.setAttribute("d", d);
      rim.current?.setAttribute("d", d);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [alive, shape]);

  const rest = outline(shape);
  const [w, h] = [shape.w + RIM * 2, shape.h + RIM * 2];
  // A square picture covering the box, slid to its focal point. Always uniform, so nothing in it is ever stretched.
  const side = Math.max(shape.w, shape.h) * 1.03;
  const [fx, fy] = dest.thumbnail.objectPositionPct;
  return (
    <button
      type="button"
      className="pc-dest"
      style={{ "--x": slot.x, "--y": slot.y, "--w": w * slot.scale, "--h": h * slot.scale, "--tilt": `${slot.tiltDeg}deg` } as CSSProperties}
      aria-label={visitLabel(dest)}
      disabled={pending}
      onClick={() => onVisit(dest)}
      onPointerEnter={() => setAlive(true)}
      onPointerLeave={() => setAlive(false)}
      onFocus={() => setAlive(true)}
      onBlur={() => setAlive(false)}
    >
      <span className="pc-dest-pic">
        <svg viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} aria-hidden="true">
          <defs><clipPath id={clip}><path ref={cut} d={rest} /></clipPath></defs>
          <path ref={rim} className="pc-dest-rim" strokeWidth={RIM * 2} d={rest} />
          {!lost && (
            <g clipPath={`url(#${clip})`}>
              <image
                href={dest.thumbnail.src}
                x={-shape.w / 2 - ((side - shape.w) * fx) / 100}
                y={-shape.h / 2 - ((side - shape.h) * fy) / 100}
                width={side}
                height={side}
                onError={() => setLost(true)}
              />
            </g>
          )}
        </svg>
        {lost && <span className="pc-dest-lost">Picture unavailable</span>}
      </span>
      <span className="pc-dest-name">{dest.label}</span>
    </button>
  );
}
