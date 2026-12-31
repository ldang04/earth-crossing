import type { Game } from "./Game.ts";

/** A mouse can report one wild leap as it is caught. No hand moves this far between two frames. */
const LEAP = 300;

/**
 * Mouse lock: the pointer is caught on an element of its own, so the world's drag and tap handling never hears of it.
 * `onChange` is told whenever the mouse is caught or let go, by us, by Escape or by the browser.
 */
export function mouseLock(game: Game, el: HTMLElement, onChange: (on: boolean) => void) {
  const held = () => document.pointerLockElement === el;
  const change = () => {
    game.rig.locked = held();
    onChange(held());
  };
  const move = (e: MouseEvent) => {
    if (!held() || Math.abs(e.movementX) > LEAP || Math.abs(e.movementY) > LEAP) return;
    game.rig.orbit(e.movementX, e.movementY);
  };
  const wheel = (e: WheelEvent) => {
    if (!held()) return;
    e.preventDefault();
    game.rig.dolly(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0016));
  };
  // With no pointer to aim, a click points at whatever is in the middle.
  const click = () => {
    const at = held() && game.pick(window.innerWidth / 2, window.innerHeight / 2);
    if (at) game.point(at);
  };
  const free = () => {
    if (held()) document.exitPointerLock();
  };
  const key = (e: KeyboardEvent) => e.key === "Escape" && free();
  // Anything in the interface that takes the keyboard needs the mouse back too.
  const focus = (e: FocusEvent) => e.target instanceof HTMLElement && e.target !== document.body && !e.target.closest(".world") && free();
  document.addEventListener("pointerlockchange", change);
  el.addEventListener("mousemove", move);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("click", click);
  window.addEventListener("blur", free);
  window.addEventListener("keydown", key);
  document.addEventListener("focusin", focus);
  return {
    free,
    take() {
      if (held()) return;
      (document.activeElement as HTMLElement | null)?.blur();
      // Browsers refuse for a second after Escape. The next click asks again.
      void Promise.resolve(el.requestPointerLock()).catch(() => {});
    },
    dispose() {
      free();
      game.rig.locked = false;
      document.removeEventListener("pointerlockchange", change);
      el.removeEventListener("mousemove", move);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("click", click);
      window.removeEventListener("blur", free);
      window.removeEventListener("keydown", key);
      document.removeEventListener("focusin", focus);
    },
  };
}
