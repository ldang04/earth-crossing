import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BRAND, CATALOG, cleanCode, launcherPlaces, type Destination, type PlaceHit } from "@somewhere/shared";
import { Arrow, Plane } from "../ui/icons.tsx";
import { PlaceSearch } from "../entry/PlaceSearch.tsx";
import { DestinationButton } from "./DestinationButton.tsx";
import "./launcher.css";

/** Destinations whose art may be shown: everything in development, only approved entries for the public. */
const showable = (d: Destination) => import.meta.env.DEV || d.status === "ready";

function Wordmark() {
  // A friendly tilt per letter, steady across visits.
  const tilt = (i: number) => ((i * 37 + 11) % 7) - 3;
  const lift = (i: number) => (((i * 23 + 5) % 9) - 4) * 0.6;
  return (
    <div className="pc-wordmark">
      <svg className="pc-flight" viewBox="0 0 130 44" aria-hidden="true"><path d="M3 41C10 12 38 2 60 13s28 24 62 7" /></svg>
      <span className="pc-plane" aria-hidden="true"><Plane size={58} /></span>
      <h1 aria-label={BRAND}>
        {[...BRAND].map((c, i) =>
          c === " " ? <span key={i} className="pc-gap" aria-hidden="true" /> : <span key={i} aria-hidden="true" style={{ transform: `translateY(${lift(i)}px) rotate(${tilt(i)}deg)` }}>{c}</span>,
        )}
      </h1>
    </div>
  );
}

/** Small gold glints in the gaps between places: centre and size in design pixels. */
const SPARKLES = [[46, 62, 24], [30, 86, 11], [668, 66, 20], [650, 86, 10], [56, 590, 22], [672, 584, 19], [652, 600, 10], [462, 246, 12]];
const Sparkles = () => (
  <>
    {SPARKLES.map(([x, y, s], i) => (
      <svg key={i} className="pc-sparkle" viewBox="-10 -10 20 20" style={{ "--x": x, "--y": y, "--s": s } as CSSProperties} aria-hidden="true">
        <path d="M0-10C1.2-3 3-1.2 10 0 3 1.2 1.2 3 0 10-1.2 3-3 1.2-10 0-3-1.2-1.2-3 0-10Z" />
      </svg>
    ))}
  </>
);

type Props = {
  onHost: (place: PlaceHit) => void;
  onVisit: (dest: Destination) => void;
  onJoin: (code: string) => void;
  code: string;
  notice: string | null;
  pending: boolean;
};

/** The right half of the opening screen: the name, the search, the join code, and nine windows onto the world. */
export function Launcher({ onHost, onVisit, onJoin, code: invited, notice, pending }: Props) {
  const [code, setCode] = useState(invited);
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!invited) return;
    setCode(invited);
    const soon = window.setTimeout(() => codeInput.current?.focus(), 30);
    return () => window.clearTimeout(soon);
  }, [invited]);

  return (
    <section className="pc-panel" aria-label="Choose a place">
      <div className="pc-stage">
        <Sparkles />
        <Wordmark />

        <div className="pc-searchband">
          <PlaceSearch onGo={onHost} onVisit={onVisit} />
          <form
            className="pc-join"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 5) onJoin(code);
            }}
          >
            <label htmlFor="pc-code">Have a room code?</label>
            <input
              id="pc-code"
              ref={codeInput}
              value={code}
              onChange={(e) => setCode(cleanCode(e.target.value))}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text");
                const link = /join=([^&\s]+)/i.exec(text);
                e.preventDefault();
                setCode(cleanCode(link ? link[1] : text));
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCDE"
            />
            <button type="submit" className="pc-join-go" aria-label="Join them" disabled={code.length !== 5 || pending}><Arrow /></button>
          </form>
        </div>
        {notice && <p className="pc-notice" role="alert">{notice}</p>}

        <div className="pc-places">
          {launcherPlaces().map((d, i) => showable(d) && <DestinationButton key={d.id} dest={d} slot={CATALOG.launcher.slots[i]} pending={pending} onVisit={onVisit} />)}
        </div>

        <p className="pc-credit">Map data © OpenStreetMap contributors, Overture Maps, Microsoft, Google Open Buildings. Terrain: Mapzen, AWS.</p>
      </div>
    </section>
  );
}
