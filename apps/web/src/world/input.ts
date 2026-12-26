/** Held movement keys. Released on blur so nobody walks away while the window is in the background. */
const down = new Set<string>();
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    if (typing(e.target) || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    down.add(e.code);
    if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
  });
  window.addEventListener("keyup", (e) => down.delete(e.code));
  window.addEventListener("blur", () => down.clear());
  document.addEventListener("focusin", (e) => typing(e.target) && down.clear());
}

/** Touch stick, -1..1. */
export const stick = { x: 0, y: 0 };

export function readMove(): { forward: number; strafe: number; jog: boolean } {
  const k = (...codes: string[]) => (codes.some((c) => down.has(c)) ? 1 : 0);
  return {
    forward: k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown") - stick.y,
    strafe: k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft") + stick.x,
    jog: down.has("ShiftLeft") || down.has("ShiftRight") || Math.hypot(stick.x, stick.y) > 0.92,
  };
}
export { typing };
