import { useEffect, useRef, useState } from "react";
import { cleanCode, type PlaceHit } from "@somewhere/shared";
import type { Profile } from "../profile.ts";
import { Arrow, Plane } from "../ui/icons.tsx";
import { DollStudio } from "./DollStudio.tsx";
import { PlaceSearch } from "./PlaceSearch.tsx";

function Wordmark() {
  return (
    <div className="wordmark">
      <svg className="wordmark-trail" viewBox="0 0 420 90" aria-hidden="true">
        <path d="M112 86c26-26 62-32 90-27 22 4 28 18 16 24-13 6-24-9-14-22 17-21 72 2 140-37" fill="none" stroke="#D54835" strokeWidth="3" strokeLinecap="round" strokeDasharray="7 8" />
      </svg>
      <span className="wordmark-plane"><Plane size={72} /></span>
      <h1 aria-label="Somewhere">
        {[..."Somewhere"].map((c, i) => <span key={i} aria-hidden="true" style={{ transform: `translateY(${[2, 3, 1, 0, -2, -3, -5, -5, -7][i]}px) rotate(${[-5, 2, -2, 3, -2, 2, -1, 3, -2][i]}deg)` }}>{c}</span>)}
      </h1>
    </div>
  );
}

const Stamp = () => (
  <svg className="stamp" viewBox="0 0 300 200" aria-hidden="true">
    <defs>
      <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7FB2E0" /><stop offset="1" stopColor="#F8DCC2" /></linearGradient>
      <mask id="perf"><rect x="120" y="14" width="172" height="142" fill="#fff" />{Array.from({ length: 15 }, (_, i) => <g key={i} fill="#000"><circle cx={120 + i * 12.300} cy="14" r="4" /><circle cx={120 + i * 12.300} cy="156" r="4" /></g>)}{Array.from({ length: 12 }, (_, i) => <g key={i} fill="#000"><circle cx="120" cy={14 + i * 12.900} r="4" /><circle cx="292" cy={14 + i * 12.900} r="4" /></g>)}</mask>
    </defs>
    <g transform="rotate(5 206 85)">
      <g mask="url(#perf)"><rect x="120" y="14" width="172" height="142" fill="#FFFAF0" />
        <rect x="132" y="26" width="148" height="118" fill="url(#dusk)" />
        <path d="M132 100l22-34 10 11 15-34 12 19 9-10 16 28 12-17 15 24 20-15 17 24v48H132Z" fill="#E9A58C" />
        <path d="M154 66l10 11 15-34 12 19 9-10 7 12-9 8-8-7-8 12-9-10-9 12-12-6Z" fill="#FFF6EC" />
        <path d="M132 118c30-14 62-10 88-4s44 2 60-6v36H132Z" fill="#FFF9F0" />
        <path d="M146 130l9-26 9 26ZM160 134l7-20 7 20ZM262 126l8-24 8 24Z" fill="#3F6E5C" />
        <path d="M206 134v-17l19-13 19 13v17Z" fill="#C8503F" /><path d="M201 119l24-17 24 17-3 4-21-15-21 15Z" fill="#FFF9F0" /><rect x="220" y="121" width="10" height="13" fill="#FFD98A" />
      </g>
    </g>
    <g fill="none" stroke="#5B84B5" strokeWidth="2.400" strokeLinecap="round" opacity=".9">
      <circle cx="104" cy="92" r="31" /><circle cx="104" cy="92" r="24" /><path d="M89 101l11-17 7 9 5-6 9 14" />
      {[0, 1, 2, 3].map((i) => <path key={i} d={`M4 ${96 + i * 11}c12-9 22 7 34 0s18-6 32 1`} />)}
    </g>
  </svg>
);

const Contours = () => (
  <svg className="contours" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {[[120, 760, 7], [690, 170, 7], [560, 560, 5], [60, 230, 5], [720, 850, 5]].map(([cx, cy, n], k) =>
      Array.from({ length: n }, (_, i) => {
        const r = 34 + i * 36;
        const pts = Array.from({ length: 48 }, (_, j) => {
          const a = (j / 48) * Math.PI * 2;
          const w = r * (1 + 0.16 * Math.sin(a * 3 + k * 2 + i * 0.25) + 0.09 * Math.sin(a * 5 - k + i * 0.4));
          return `${(cx + Math.cos(a) * w * 1.25).toFixed(1)} ${(cy + Math.sin(a) * w).toFixed(1)}`;
        });
        return <path key={`${k}-${i}`} d={`M${pts.join("L")}Z`} />;
      }),
    )}
  </svg>
);

type Props = {
  profile: Profile;
  onProfile: (p: Profile) => void;
  onHost: (place: PlaceHit) => void;
  onJoin: (code: string) => void;
  code: string;
  notice: string | null;
};

export function Entry({ profile, onProfile, onHost, onJoin, code: invited, notice }: Props) {
  const [mode, setMode] = useState<"host" | "join">(invited ? "join" : "host");
  const [code, setCode] = useState(invited);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (invited) {
      setMode("join");
      setCode(invited);
    }
  }, [invited]);

  return (
    <main className="entry">
      <DollStudio profile={profile} onChange={onProfile} />
      <section className="paper">
        <Contours />
        <div className="paper-inner">
          <Wordmark />
          <div className="toggle" role="tablist" data-mode={mode}>
            <button type="button" role="tab" aria-selected={mode === "host"} onClick={() => setMode("host")}>Host</button>
            <button type="button" role="tab" aria-selected={mode === "join"} onClick={() => { setMode("join"); window.setTimeout(() => input.current?.focus(), 30); }}>Join</button>
          </div>
          {mode === "host" ? (
            <>
              <h2>Where do you want to go?</h2>
              <PlaceSearch onGo={onHost} />
            </>
          ) : (
            <>
              <h2>Who’s waiting for you?</h2>
              <form
                className="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.length === 5) onJoin(code);
                }}
              >
                <label className="code">
                  <input
                    ref={input}
                    value={code}
                    onChange={(e) => setCode(cleanCode(e.target.value))}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text");
                      const link = /join=([^&\s]+)/i.exec(text);
                      e.preventDefault();
                      setCode(cleanCode(link ? link[1] : text));
                    }}
                    aria-label="Five-character room code"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <span className="code-cells" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <i key={i} className={i === code.length ? "next" : code[i] ? "full" : ""}>{code[i] ?? ""}</i>)}</span>
                  <button type="submit" className="go" aria-label="Join them" disabled={code.length !== 5}><Arrow /></button>
                </label>
                <p className="hint" role="status">Ask your friend for the code in their room pill.</p>
              </form>
            </>
          )}
          {notice && <p className="notice" role="alert">{notice}</p>}
          <Stamp />
        </div>
        <footer>Real streets, drawn as a miniature. Map © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles, Overture Maps, Microsoft, Google Open Buildings. Terrain: Mapzen, AWS. Search: Photon.</footer>
      </section>
    </main>
  );
}
