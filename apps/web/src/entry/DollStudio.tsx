import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EYES, HAIR_COLORS, HAIR_STYLES, HATS, MOUTHS, OUTFITS, Rng, SKINS, randomAvatar, type AvatarSpec } from "@somewhere/shared";
import type { Profile } from "../profile.ts";
import { Chevron, EyesIcon, FaceIcon, HairIcon, Pencil, ShirtIcon, Shuffle, TurnLeft } from "../ui/icons.tsx";
import { sound } from "../ui/sound.ts";
import { Studio, type Framing } from "./Studio.ts";

function Runner({ spec, onStudio }: { spec: AvatarSpec; onStudio: (s: Studio | null) => void }) {
  const gl = useThree((s) => s.gl);
  const studio = useRef<Studio | null>(null);
  useEffect(() => {
    const s = new Studio(gl, spec);
    studio.current = s;
    onStudio(s);
    const wave = window.setTimeout(() => s.greet(), 700);
    return () => {
      window.clearTimeout(wave);
      onStudio(null);
      studio.current = null;
      s.dispose();
    };
  }, [gl]);
  useFrame((_, dt) => studio.current?.frame(dt), 1);
  return null;
}

type Choice = { key: string; label: string; patch: Partial<AvatarSpec>; on: boolean; color?: string; framing?: Framing };

function Option({ choice, spec, studio, pick }: { choice: Choice; spec: AvatarSpec; studio: Studio | null; pick: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const look = JSON.stringify({ ...spec, ...choice.patch });
  useEffect(() => {
    if (!studio || !choice.framing) return;
    let live = true;
    studio.thumb(JSON.parse(look) as AvatarSpec, choice.framing, (u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [studio, look, choice.framing]);
  return (
    <button type="button" role="radio" aria-checked={choice.on} aria-label={choice.label} title={choice.label} className={choice.color ? "swatch" : "option"} style={choice.color ? { background: choice.color } : undefined} onClick={pick}>
      {url && <img src={url} alt="" draggable={false} />}
    </button>
  );
}

/** A row holds six choices; anything longer is turned a page at a time. */
const PER_PAGE = 6;

function Group({ choices, spec, studio, wear }: { choices: Choice[]; spec: AvatarSpec; studio: Studio | null; wear: (patch: Partial<AvatarSpec>) => void }) {
  // Colour swatches are small enough to share one row; the picture rows are turned a page at a time.
  const per = choices[0].framing ? PER_PAGE : choices.length;
  const pages = Math.ceil(choices.length / per);
  const [page, setPage] = useState(0);
  const at = Math.min(page, pages - 1);
  const turn = (step: number) => (
    <button type="button" className={step < 0 ? "page left" : "page"} aria-label={step < 0 ? "Previous options" : "More options"} disabled={step < 0 ? at === 0 : at === pages - 1} onClick={() => setPage(at + step)}>
      <Chevron />
    </button>
  );
  return (
    <div className="group">
      {pages > 1 && turn(-1)}
      <div role="radiogroup" className={pages > 1 ? "picks paged" : "picks"}>
        {choices.slice(at * per, (at + 1) * per).map((c) => {
          const { hat: _thumbOnly, ...patch } = c.patch;
          const real = c.key.startsWith("t") ? c.patch : patch;
          return <Option key={c.key} choice={c} spec={spec} studio={studio} pick={() => wear(real)} />;
        })}
      </div>
      {pages > 1 && turn(1)}
    </div>
  );
}

const TABS = [
  { id: "face", label: "Skin", icon: <FaceIcon /> },
  { id: "hair", label: "Hair", icon: <HairIcon /> },
  { id: "eyes", label: "Face", icon: <EyesIcon /> },
  { id: "wear", label: "Clothes", icon: <ShirtIcon /> },
] as const;

const NAMES = {
  skin: ["Porcelain", "Peach", "Honey", "Caramel", "Chestnut", "Espresso", "Lilac", "Mint"],
  hairColor: ["Black", "Brown", "Honey", "Copper"],
};

function choicesFor(tab: (typeof TABS)[number]["id"], a: AvatarSpec): Choice[][] {
  if (tab === "face") return [SKINS.map((color, skin) => ({ key: `s${skin}`, label: NAMES.skin[skin], patch: { skin }, on: a.skin === skin, color }))];
  if (tab === "hair")
    return [
      HAIR_STYLES.map((label, hair) => ({ key: `h${hair}`, label, patch: { hair, hat: 0 }, on: a.hair === hair, framing: "head" as const })),
      HAIR_COLORS.map((color, hairColor) => ({ key: `c${hairColor}`, label: `${NAMES.hairColor[hairColor]} hair`, patch: { hairColor }, on: a.hairColor === hairColor, color })),
    ];
  if (tab === "eyes")
    return [
      EYES.map((label, eyes) => ({ key: `e${eyes}`, label: `${label} eyes`, patch: { eyes, hat: 0 }, on: a.eyes === eyes, framing: "face" as const })),
      MOUTHS.map((label, mouth) => ({ key: `m${mouth}`, label: `${label} mouth`, patch: { mouth, hat: 0 }, on: a.mouth === mouth, framing: "face" as const })),
      [{ key: "g", label: a.glasses ? "Take off glasses" : "Wear glasses", patch: { glasses: !a.glasses }, on: a.glasses, framing: "face" as const }],
    ];
  return [
    OUTFITS.map((label, outfit) => ({ key: `o${outfit}`, label, patch: { outfit }, on: a.outfit === outfit, framing: "body" as const })),
    HATS.map((label, hat) => ({ key: `t${hat}`, label: hat === 0 ? "no hat" : label === "cat ears" ? "cat ears" : `${label} hat`, patch: { hat }, on: a.hat === hat, framing: "head" as const })),
  ];
}

export function DollStudio({ profile, onChange }: { profile: Profile; onChange: (p: Profile) => void }) {
  const [studio, setStudio] = useState<Studio | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("face");
  const drag = useRef<number | null>(null);
  const tap = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const a = profile.avatar;

  const wear = (patch: Partial<AvatarSpec>) => {
    const avatar = { ...a, ...patch };
    onChange({ ...profile, avatar });
    studio?.setSpec(avatar);
    sound.pop();
  };

  return (
    <section className="studio" aria-label="Your doll">
      <div
        className="studio-stage"
        onPointerDown={(e) => {
          drag.current = e.clientX;
          tap.current = { x: e.clientX, y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (studio) studio.dragging = true;
        }}
        onPointerMove={(e) => {
          if (drag.current === null) return;
          if (tap.current && Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 6) tap.current.moved = true;
          studio?.rotate(e.clientX - drag.current);
          drag.current = e.clientX;
        }}
        onPointerUp={(e) => {
          const canvas = e.currentTarget.querySelector("canvas");
          if (tap.current && !tap.current.moved && canvas && studio?.poke(e.clientX, e.clientY, canvas)) sound.tap();
          drag.current = null;
          tap.current = null;
          if (studio) studio.dragging = false;
        }}
        onPointerCancel={() => {
          drag.current = null;
          tap.current = null;
          if (studio) studio.dragging = false;
        }}
      >
        <Canvas gl={{ antialias: false }} dpr={[1, 1.5]}>
          <Runner spec={a} onStudio={setStudio} />
        </Canvas>
      </div>
      <button type="button" className="pill shuffle" onClick={() => { wear(randomAvatar(new Rng((Math.random() * 2 ** 31) | 0))); studio?.greet(); }}>
        <Shuffle /> Shuffle
      </button>
      <button type="button" className="turn left" aria-label="Turn left" onClick={() => studio?.nudge(-1)}><TurnLeft /></button>
      <button type="button" className="turn right" aria-label="Turn right" onClick={() => studio?.nudge(1)}><TurnLeft /></button>

      <div className="studio-tray">
        <label className="pill nameplate">
          <input value={profile.name} maxLength={16} placeholder="Your name" aria-label="Your name" spellCheck={false} autoComplete="off" size={Math.max(10, profile.name.length + 1)} onChange={(e) => onChange({ ...profile, name: e.target.value })} />
          <Pencil />
        </label>
        <div className="tray">
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} aria-label={t.label} title={t.label} onClick={() => { studio?.clearQueue(); setTab(t.id); }}>
                {t.icon}
              </button>
            ))}
          </div>
          <div className="options">
            {choicesFor(tab, a).map((group, i) => (
              <Group key={`${tab}${i}`} choices={group} spec={a} studio={studio} wear={wear} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
