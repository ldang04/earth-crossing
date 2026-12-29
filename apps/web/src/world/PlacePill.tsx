import { useEffect, useRef, useState } from "react";
import { launcherPlaces, visitLabel, type Destination, type PlaceHit } from "@somewhere/shared";
import { PlaceSearch } from "../entry/PlaceSearch.tsx";
import { Chevron, Pin } from "../ui/icons.tsx";
import { sound } from "../ui/sound.ts";
import "./place.css";

type Props = {
  label: string;
  street: string | null;
  /** What picking a place means for the friends who are here, or null when there are none. */
  company: string | null;
  onGo: (place: PlaceHit) => void;
  onVisit: (dest: Destination) => void;
};

/** Where we are, and the way to somewhere else: search for anywhere, or pick one of our own places. */
export function PlacePill({ label, street, company, onGo, onVisit }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  const go = (leave: () => void) => {
    setOpen(false);
    leave();
  };
  return (
    <div
      ref={root}
      className="where"
      onKeyDown={(e) => {
        if (!open) return;
        // While the panel is up, keys belong to it and not to walking or decorating.
        e.stopPropagation();
        if (e.key !== "Escape") return;
        setOpen(false);
        button.current?.focus({ preventScroll: true });
      }}
    >
      <button ref={button} type="button" className="pill place where-pill" aria-expanded={open} aria-label={`${label}. Go somewhere else`} onClick={() => { setOpen((v) => !v); sound.tap(); }}>
        <Pin size={20} />
        <span>{label}</span>
        {street && !label.includes(street) && <small>{street}</small>}
        <i className="where-chevron" aria-hidden="true"><Chevron /></i>
      </button>
      {open && (
        <div className="card where-panel" role="dialog" aria-label="Go somewhere else">
          <PlaceSearch onGo={(p) => go(() => onGo(p))} onVisit={(d) => go(() => onVisit(d))} />
          {company && <p className="where-company">{company}</p>}
          <ul className="where-list" aria-label="Suggested places">
            {launcherPlaces().map((d) => (
              <li key={d.id}>
                <button type="button" aria-label={visitLabel(d)} disabled={d.label === label} onClick={() => go(() => onVisit(d))}>
                  <img src={d.thumbnail.src} alt="" draggable={false} style={{ objectPosition: d.thumbnail.objectPositionPct.map((v) => `${v}%`).join(" ") }} />
                  <span>{d.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
