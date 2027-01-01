import { useEffect, useRef } from "react";
import { RIDES, RIDE_KINDS, type RideKind } from "@somewhere/shared";
import { Bike, HopOff } from "../ui/rideIcons.tsx";
import { sound } from "../ui/sound.ts";
import type { Game } from "./Game.ts";
import { ridePortraits } from "./Rides.ts";
import "./rides.css";

/** What we are on, and what stands close enough to climb onto. */
export type Riding = { on: RideKind | null; near: RideKind | null; behind: boolean; mine: boolean };
export const AFOOT: Riding = { on: null, near: null, behind: false, mine: false };
/** Opens the picker, or gets off. */
export const RIDE_KEY = "KeyF";

export const hopWords = ({ near, behind }: Riding) => (behind ? "Hop on the back" : `Hop on the ${near === "scooter" ? "scooter" : near === "tandem" ? "bike for two" : "bike"}`);

/** The bicycle button and the three things it can bring out. Once on one, the same button gets off again. */
export function RidePicker({ game, riding, open, onOpen }: { game: Game; riding: Riding; open: boolean; onOpen: (open: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = () => [...root.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
  useEffect(() => {
    if (!open) return;
    items()[0].focus({ preventScroll: true });
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && onOpen(false);
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  const pick = (kind: RideKind) => {
    game.callRide(kind);
    onOpen(false);
    // Shift and the space bar belong to riding now, and not to a button.
    (document.activeElement as HTMLElement | null)?.blur();
  };
  if (riding.on) return <button type="button" className="round on" aria-label="Hop off" title="Hop off (F)" onClick={(e) => { e.currentTarget.blur(); game.hopOff(); }}><HopOff /></button>;
  const pictures = open ? ridePortraits(game.gl) : null;
  return (
    <div
      ref={root}
      className="rides"
      onKeyDown={(e) => {
        if (!open) return;
        // Setting off closes it, and the step still counts.
        if (/^Key[WASD]$/.test(e.code) || e.key === "Tab") return onOpen(false);
        if (e.key === "Enter" || e.key === " ") return e.stopPropagation();
        if (e.key === "Escape") {
          e.stopPropagation();
          onOpen(false);
          return button.current?.focus({ preventScroll: true });
        }
        const n = Number(e.key);
        if (n >= 1 && n <= RIDE_KINDS.length) {
          e.stopPropagation();
          return pick(RIDE_KINDS[n - 1]);
        }
        const all = items();
        const at = all.indexOf(document.activeElement as HTMLElement);
        const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to === undefined) return;
        e.stopPropagation();
        e.preventDefault();
        all[(to + all.length) % all.length].focus();
      }}
    >
      {pictures && (
        <div className="card ride-sheet" role="menu" aria-label="Rides">
          <div className="ride-grid" role="presentation">
            {RIDE_KINDS.map((kind, i) => (
              <button key={kind} type="button" role="menuitem" aria-keyshortcuts={String(i + 1)} title={`${RIDES[kind].label} (${i + 1})`} onClick={() => pick(kind)}>
                <img src={pictures[i]} alt="" draggable={false} />
                {RIDES[kind].label}
              </button>
            ))}
          </div>
          {riding.mine && <button type="button" role="menuitem" className="ride-away" onClick={() => { game.putRideAway(); onOpen(false); }}>Put mine away</button>}
        </div>
      )}
      <button ref={button} type="button" className="round" aria-label="Rides" title="Rides (F)" aria-haspopup="menu" aria-expanded={open} onClick={() => { onOpen(!open); sound.tap(); }}><Bike /></button>
    </div>
  );
}
