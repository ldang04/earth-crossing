import { PRESETS, sanitizeAvatar, sanitizeName, type AvatarSpec } from "@somewhere/shared";

export type Profile = { name: string; avatar: AvatarSpec };
const KEY = "somewhere.me";

/** Only the nickname and the doll are remembered. Places and room codes never are. */
export function loadProfile(): Profile {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { name?: unknown; avatar?: unknown } | null;
    if (raw) return { name: raw.name ? sanitizeName(raw.name) : "", avatar: sanitizeAvatar(raw.avatar) };
  } catch {
    // Storage can be blocked. The studio still works for this visit.
  }
  return { name: "", avatar: PRESETS[0] };
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name: p.name, avatar: p.avatar }));
  } catch {
    // Nothing to do without storage.
  }
}
