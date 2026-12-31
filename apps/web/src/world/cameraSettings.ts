/** How somebody likes to look around. Kept on their own computer and never sent to the room. */
export type CameraSettings = {
  /** Classic turns only when you turn it. Follow also swings round behind you as you walk. */
  mode: "classic" | "follow";
  /** The mouse turns the view without holding a button. */
  lock: boolean;
  /** 1 is how it comes. */
  sensitivity: number;
  invertY: boolean;
  invertX: boolean;
};

export const SENSITIVITY = { min: 0.2, max: 3, step: 0.1 } as const;
export const DEFAULTS: Readonly<CameraSettings> = { mode: "classic", lock: false, sensitivity: 1, invertY: false, invertX: false };
const KEY = "somewhere.camera";

/** Whatever was stored, made whole: anything missing or odd falls back to how it comes. */
export function sanitize(raw: unknown): CameraSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = typeof r.sensitivity === "number" && Number.isFinite(r.sensitivity) ? r.sensitivity : DEFAULTS.sensitivity;
  return {
    mode: r.mode === "follow" ? "follow" : "classic",
    lock: r.lock === true,
    sensitivity: Math.min(SENSITIVITY.max, Math.max(SENSITIVITY.min, s)),
    invertY: r.invertY === true,
    invertX: r.invertX === true,
  };
}

function load(): CameraSettings {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    // Storage can be blocked. The choices still hold for this visit.
    return { ...DEFAULTS };
  }
}

let now = load();
const heard = new Set<() => void>();

export const cameraSettings = {
  get: () => now,
  set(change: Partial<CameraSettings>) {
    now = sanitize({ ...now, ...change });
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // Nothing to do without storage.
    }
    for (const f of heard) f();
  },
  subscribe(f: () => void) {
    heard.add(f);
    return () => void heard.delete(f);
  },
};
