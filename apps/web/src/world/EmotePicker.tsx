import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as Key } from "react";
import type { EmoteKind } from "@somewhere/shared";
import { EMOTE_ICONS } from "../ui/emoteIcons.tsx";
import { Smile } from "../ui/icons.tsx";
import { sound } from "../ui/sound.ts";
import "./emotes.css";

/** Everything that can be picked, in the order it is laid out: four to a row. The first ten have a key of their own. */
export const EMOTES: ReadonlyArray<{ kind: EmoteKind; key?: string; label: string }> = [
  { kind: "wave", key: "E", label: "Wave" },
  { kind: "happy", key: "1", label: "Happy" },
  { kind: "heart", key: "2", label: "Heart" },
  { kind: "surprise", key: "3", label: "Surprised" },
  { kind: "blush", key: "4", label: "Blushing" },
  { kind: "sad", key: "5", label: "Sad" },
  { kind: "rain", key: "6", label: "Rain cloud" },
  { kind: "angry", key: "7", label: "Angry" },
  { kind: "sleepy", key: "8", label: "Sleepy" },
  { kind: "laugh", key: "9", label: "Laugh" },
  { kind: "think", label: "Thinking" },
  { kind: "idea", label: "Idea" },
  { kind: "sing", label: "Singing" },
  { kind: "starry", label: "Amazed" },
  { kind: "cheer", label: "Cheer" },
  { kind: "peace", label: "Peace" },
];
const ACROSS = 4;
/** The key that opens and closes the picker. */
export const PICKER_KEY = "KeyG";
export const emoteFor = (key: string) => EMOTES.find((x) => x.key === key.toUpperCase())?.kind;

/** The smile button and the sheet of faces above it. The postcard camera uses the same one for poses. */
export function EmotePicker({ open, onOpen, onPick, camera = false }: { open: boolean; onOpen: (open: boolean) => void; onPick: (kind: EmoteKind) => void; camera?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState(0);
  const items = () => [...root.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
  useEffect(() => {
    if (!open) return;
    setAt(0);
    items()[0].focus({ preventScroll: true });
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && onOpen(false);
    // Caught before anyone else, so Escape closes this and not the camera behind it.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const steer = (e: Key) => {
    if (!open) return;
    // Setting off closes it, and the step still counts.
    if (/^Key[WASD]$/.test(e.code) || e.key === "Tab") return onOpen(false);
    if (e.key === "Enter" || e.key === " ") return e.stopPropagation();
    const n = EMOTES.length;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + ACROSS, ArrowUp: at - ACROSS, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.stopPropagation();
    e.preventDefault();
    items()[(to + n) % n].focus();
  };
  const { label, key } = EMOTES[at];
  return (
    <div ref={root} className={camera ? "emotes in-camera" : "emotes"} onKeyDown={steer}>
      {open && (
        <div className="card emote-sheet">
          <p className="emote-name" aria-hidden="true"><span>{label}</span>{key && <kbd>{key}</kbd>}</p>
          <div className="emote-grid" role="menu" aria-label={camera ? "Poses" : "Emotes"}>
            {EMOTES.map((x, i) => (
              <button
                key={x.kind}
                type="button"
                role="menuitem"
                tabIndex={i === at ? 0 : -1}
                aria-label={x.label}
                aria-keyshortcuts={x.key}
                style={{ "--i": Math.floor(i / ACROSS) + (i % ACROSS) } as CSSProperties}
                onFocus={() => setAt(i)}
                // Only a mouse that really moved. A sheet that opens under a resting one should not take the keyboard's place away.
                onPointerMove={(e) => (e.movementX || e.movementY) && e.currentTarget !== document.activeElement && e.currentTarget.focus({ preventScroll: true })}
                onClick={() => onPick(x.kind)}
              >
                {EMOTE_ICONS[x.kind]}
                <small aria-hidden="true">{x.label}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <button ref={button} type="button" className="round" aria-label={camera ? "Poses" : "Emotes"} title={camera ? "Poses (G)" : "Emotes (G)"} aria-haspopup="menu" aria-expanded={open} onClick={() => { onOpen(!open); sound.tap(); }}><Smile /></button>
    </div>
  );
}
