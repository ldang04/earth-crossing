import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LookAround } from "../ui/cameraIcons.tsx";
import { sound } from "../ui/sound.ts";
import type { Game } from "./Game.ts";
import { SENSITIVITY, cameraSettings, type CameraSettings } from "./cameraSettings.ts";
import { typing } from "./input.ts";
import { mouseLock } from "./mouseLock.ts";
import "./camera.css";

const MODES: Array<{ id: CameraSettings["mode"]; label: string; what: string }> = [
  { id: "classic", label: "Classic", what: "Turns only when you turn it." },
  { id: "follow", label: "Follow", what: "Swings round behind you as you walk." },
];

/** How you look around: a small button, the choices under it, and the locked mouse. */
export function CameraPanel({ game, walking }: { game: Game; walking: boolean }) {
  const s = useSyncExternalStore(cameraSettings.subscribe, cameraSettings.get);
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const lock = useRef<ReturnType<typeof mouseLock> | null>(null);
  // A finger has no mouse to lock.
  const touch = window.matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    lock.current = mouseLock(game, middle.current!, setLocked);
    return () => lock.current?.dispose();
  }, [game]);
  const ready = walking && s.lock && !touch;
  useEffect(() => {
    if (!ready || open) lock.current?.free();
  }, [ready, open]);
  useEffect(() => {
    if (!ready || open) return;
    // While mouse lock is on, a click on the world catches the mouse again. It is not also a click on what was under it.
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !(e.target instanceof HTMLCanvasElement) || !e.target.closest(".world")) return;
      e.stopPropagation();
      lock.current?.take();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [ready, open]);
  useEffect(() => {
    if (!walking || touch) return;
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyL" || typing(e.target) || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const on = !cameraSettings.get().lock;
      cameraSettings.set({ lock: on });
      setOpen(false);
      if (on) lock.current?.take();
      sound.tap();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [walking]);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("input:checked")?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);

  const toggle = (key: "lock" | "invertX" | "invertY", label: string, extra?: React.ReactNode) => (
    <label className="row switch">
      <span>{label} {extra}</span>
      <input type="checkbox" checked={s[key]} onChange={(e) => cameraSettings.set({ [key]: e.target.checked })} />
    </label>
  );
  return (
    <>
      <div
        ref={root}
        className="look"
        onKeyDown={(e) => {
          if (!open) return;
          // While the card is open, keys belong to it and not to walking or decorating.
          e.stopPropagation();
          if (e.key !== "Escape") return;
          setOpen(false);
          button.current?.focus({ preventScroll: true });
        }}
      >
        <button ref={button} type="button" className="round look-button" aria-label="Camera settings" title="Camera settings" aria-expanded={open} onClick={() => { setOpen((v) => !v); sound.tap(); }}><LookAround /></button>
        {open && (
          <div className="card look-card" role="dialog" aria-label="Camera settings">
            <fieldset className="look-modes">
              <legend>Camera</legend>
              {MODES.map((m) => (
                <label key={m.id}>
                  <input type="radio" name="camera-mode" checked={s.mode === m.id} aria-describedby="camera-mode-what" onChange={() => cameraSettings.set({ mode: m.id })} />
                  <span>{m.label}</span>
                </label>
              ))}
            </fieldset>
            <p id="camera-mode-what" className="look-what">{MODES.find((m) => m.id === s.mode)!.what}</p>
            <label className="look-speed">
              <span>Turning speed</span>
              <span aria-hidden="true">{s.sensitivity.toFixed(1)}×</span>
              <input type="range" aria-label="Turning speed" {...SENSITIVITY} value={s.sensitivity} aria-valuetext={`${s.sensitivity.toFixed(1)} times`} onChange={(e) => cameraSettings.set({ sensitivity: Number(e.target.value) })} />
            </label>
            {toggle("invertY", "Invert up and down")}
            {toggle("invertX", "Invert left and right")}
            {!touch && toggle("lock", "Mouse lock", <kbd>L</kbd>)}
            {!touch && <p className="look-what">{s.lock ? "Click the world and the mouse turns the view by itself. Esc lets it go." : "Turn the view without holding a button."}</p>}
          </div>
        )}
      </div>
      <div ref={middle} className="look-middle" data-locked={locked} aria-hidden="true" />
      {ready && !open && <div key={String(locked)} className="look-hint" role="status">{locked ? <><kbd>Esc</kbd> frees the mouse</> : <>Click to lock the mouse, <kbd>L</kbd> turns it off</>}</div>}
    </>
  );
}
