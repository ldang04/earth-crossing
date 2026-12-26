import { Rng } from "./rng.ts";

export const SKINS = ["#F9DCC2", "#F3C39B", "#EBA878", "#C98A5C", "#A0663F", "#6F4430", "#B79BD9", "#9FD0B4"] as const;
export const HAIR_COLORS = ["#2B2220", "#6A4430", "#C98F4E", "#B4532F"] as const;
export const HAIR_STYLES = ["bob", "curls", "crop", "long", "buns", "ponytail", "straight", "braids", "waves"] as const;
export const EYES = ["oval", "lashes", "sleepy", "sparkle"] as const;
export const MOUTHS = ["smile", "cat", "grin"] as const;
export const OUTFITS = ["sweater", "puffer", "raincoat", "dungarees", "all black", "dress"] as const;
export const HATS = ["none", "beanie", "straw", "party", "cat ears"] as const;

export type AvatarSpec = {
  skin: number;
  hair: number;
  hairColor: number;
  eyes: number;
  mouth: number;
  glasses: boolean;
  outfit: number;
  hat: number;
};

/** The two reproducible looks from the reference frames. */
export const PRESETS: AvatarSpec[] = [
  { skin: 1, hair: 0, hairColor: 0, eyes: 0, mouth: 0, glasses: false, outfit: 0, hat: 1 },
  { skin: 1, hair: 1, hairColor: 1, eyes: 0, mouth: 0, glasses: true, outfit: 1, hat: 0 },
];

export function randomAvatar(rng: Rng): AvatarSpec {
  return {
    skin: rng.int(0, SKINS.length - 1),
    hair: rng.int(0, HAIR_STYLES.length - 1),
    hairColor: rng.int(0, HAIR_COLORS.length - 1),
    eyes: rng.int(0, EYES.length - 1),
    mouth: rng.int(0, MOUTHS.length - 1),
    glasses: rng.chance(0.3),
    outfit: rng.int(0, OUTFITS.length - 1),
    hat: rng.chance(0.5) ? 0 : rng.int(1, HATS.length - 1),
  };
}

/** Clamp untrusted input (storage or network) to a legal doll. */
export function sanitizeAvatar(value: unknown): AvatarSpec {
  const v = (value ?? {}) as Record<string, unknown>;
  const n = (key: string, length: number) => {
    const x = Number(v[key]);
    return Number.isInteger(x) && x >= 0 && x < length ? x : 0;
  };
  return {
    skin: n("skin", SKINS.length),
    hair: n("hair", HAIR_STYLES.length),
    hairColor: n("hairColor", HAIR_COLORS.length),
    eyes: n("eyes", EYES.length),
    mouth: n("mouth", MOUTHS.length),
    glasses: v.glasses === true,
    outfit: n("outfit", OUTFITS.length),
    hat: n("hat", HATS.length),
  };
}

export function sanitizeName(value: unknown): string {
  const name = String(value ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim();
  return [...name].slice(0, 16).join("") || "Friend";
}
