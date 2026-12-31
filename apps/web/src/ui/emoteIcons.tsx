import type { ReactNode } from "react";
import type { EmoteKind } from "@somewhere/shared";

/** Small paper dolls pulling each face, drawn to match what appears over a head in the world. */
const INK = "#42291e";
const TOMATO = "#d54835";
const OCHRE = "#eeb033";
const MINT = "#5fa98c";
const BLUE = "#4f86c6";
const PINK = "#ee7f8e";
const line = { fill: "none", stroke: INK, strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;

type Look = "arcs" | "dots" | "shut" | "wide" | "cross" | "worried" | "up" | "stars" | "wink" | "flat";
type Mouth = "grin" | "smile" | "o" | "frown" | "wobble" | "teeth" | "small" | "side";

const HEART = "M0 4.600C-6.400.6-5.400-4.400-2.300-4.400-1-4.400 0-3.300 0-2.500 0-3.300 1-4.400 2.300-4.400 5.400-4.400 6.400.6 0 4.600Z";
const DROP = "M0-4.200C1.700-1.500 2.700 0 2.700 1.500a2.700 2.700 0 0 1-5.400 0C-2.700 0-1.700-1.500 0-4.200Z";
const STAR = "M0-5.200 1.500-1.700 5.200-1.500 2.400.9 3.300 4.500 0 2.500-3.300 4.500-2.400.9-5.200-1.500-1.500-1.700Z";
const SPARK = "M0-4.800C.7-1.400 1.400-.7 4.800 0 1.400.7.7 1.400 0 4.800-.7 1.400-1.400.7-4.800 0-1.400-.7-.7-1.400 0-4.800Z";
const PUFF = "M-3.600 2.600a2.500 2.500 0 0 1-.2-4.900 3.500 3.500 0 0 1 6.500-.6 2.800 2.800 0 0 1 .8 5.500Z";
const CLOUD = "M-8.500 4.500a4 4 0 0 1-.4-8 5.600 5.600 0 0 1 10.200-1.900 4.500 4.500 0 0 1 6.900 3.100 3.500 3.500 0 0 1 .3 6.800Z";

const At = ({ d, x, y, size = 1, turn = 0, fill, edge }: { d: string; x: number; y: number; size?: number; turn?: number; fill: string; edge?: string }) => (
  <path d={d} fill={fill} stroke={edge} strokeWidth={edge && 1.5} transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`} />
);

function Eye({ look, s }: { look: Look; s: 1 | -1 }) {
  const x = 24 + s * 5;
  if (look === "arcs" || (look === "wink" && s === 1)) return <path {...line} d={`M${x - 2.300} 31.200q2.300-3 4.600 0`} />;
  if (look === "shut") return <path {...line} d={`M${x - 2.300} 30q2.300 2.600 4.600 0`} />;
  if (look === "stars") return <At d={STAR} x={x} y={30} size={0.72} fill={OCHRE} edge="#8a4a12" />;
  if (look === "wide") return <><circle cx={x} cy={30} r={3.300} fill="#fffdf6" stroke={INK} strokeWidth={1.500} /><circle cx={x} cy={30} r={1.300} fill={INK} /></>;
  const y = look === "up" ? 28.800 : 30.300;
  return (
    <>
      <ellipse cx={x + (look === "up" ? 1 : 0)} cy={y} rx={1.700} ry={look === "flat" ? 1.300 : 2.300} fill={INK} />
      {look === "cross" && <path {...line} d={`M${x - s * 2.800} 28.200 ${x + s * 2.600} 26`} />}
      {(look === "worried" || look === "flat") && <path {...line} strokeWidth={1.500} d={`M${x - s * 2.400} 26 ${x + s * 2.600} 27.400`} />}
    </>
  );
}
const MOUTHS: Record<Mouth, ReactNode> = {
  grin: <path d="M20.400 34.400h7.200c0 5.200-7.200 5.200-7.200 0Z" fill="#a8362c" stroke={INK} strokeWidth={1.300} strokeLinejoin="round" />,
  smile: <path {...line} strokeWidth={1.700} d="M21.200 35q2.800 2.600 5.600 0" />,
  o: <ellipse cx={24} cy={36} rx={2} ry={2.600} fill="#a8362c" stroke={INK} strokeWidth={1.300} />,
  frown: <path {...line} strokeWidth={1.700} d="M21 37.200q3-3 6 0" />,
  wobble: <path {...line} strokeWidth={1.600} d="M20.600 36q1.100-1.800 2.200-.2t2.200.2 2.400-.4" />,
  teeth: <path d="M20.400 35h7.200v3h-7.200ZM24 35v3" fill="#fffdf6" stroke={INK} strokeWidth={1.300} strokeLinejoin="round" />,
  small: <circle cx={24} cy={35.800} r={1.300} fill="#a8362c" />,
  side: <path {...line} strokeWidth={1.700} d="M23 36.200q2.200-1.200 4.200-.4" />,
};

function Doll({ look, mouth, blush = 0.55, skin = "#fbd7b0", tilt = 0, children }: { look: Look; mouth: Mouth; blush?: number; skin?: string; tilt?: number; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <g transform={`rotate(${tilt} 24 42)`}>
        <path d="M24 15.500c-9 0-14.200 6-14.200 14.500 0 5 .6 8.500 1.800 11.500 1 2.300 5.400 2.200 6 0h12.800c.6 2.200 5 2.300 6 0 1.200-3 1.800-6.500 1.800-11.500 0-8.500-5.200-14.500-14.200-14.500Z" fill="#6a4430" />
        <path d="M24 20.500c-7.400 0-11.300 4.300-11.300 10.500S17 42.500 24 42.500 35.300 37.200 35.300 31 31.400 20.500 24 20.500Z" fill={skin} />
        <path d="M12.300 29.500c.2-6.600 4.600-10.700 11.700-10.700s11.500 4.100 11.700 10.700c-2.200-1-3.600-2.600-4.300-4.900-1.200 1.400-3 1.900-5 1.800.3-.6.400-1.200.3-1.900-3.200 2.700-7.200 2.600-10 1.200-.9 1.900-2.400 3.200-4.400 3.800Z" fill="#6a4430" />
        {([-1, 1] as const).map((s) => <ellipse key={s} cx={24 + s * 8} cy={34.300} rx={2.600 + blush} ry={1.700 + blush * 0.500} fill="#ec6a5e" opacity={blush} />)}
        <Eye look={look} s={-1} />
        <Eye look={look} s={1} />
        {MOUTHS[mouth]}
      </g>
      {children}
    </svg>
  );
}

const hand = (x: number, y: number) => <circle cx={x} cy={y} r={3.300} fill="#fbd7b0" stroke={INK} strokeWidth={1.300} />;
const rays = (color: string, ...ds: string[]) => <path d={ds.join("")} fill="none" stroke={color} strokeWidth={2.200} strokeLinecap="round" />;

export const EMOTE_ICONS: Partial<Record<EmoteKind, ReactNode>> = {
  wave: <Doll look="arcs" mouth="grin"><g transform="rotate(18 39 15)"><path d="M35.800 16.500v-5.200a1.600 1.600 0 0 1 3.200-.6 1.600 1.600 0 0 1 3.200.6v2.200l1.300-1a1.500 1.500 0 0 1 2 2.200l-3.300 4.600a4.200 4.200 0 0 1-6.400-2.800Z" fill="#fbd7b0" stroke={INK} strokeWidth={1.400} strokeLinejoin="round" /></g>{rays(OCHRE, "M30.500 11q.6-4 4-6.200", "M45.500 21.500q-.8 3.400-3.600 5")}</Doll>,
  happy: <Doll look="dots" mouth="grin">{([[8, 17, PINK], [15.500, 9, OCHRE], [24, 6.500, TOMATO], [32.500, 9, MINT], [40, 17, BLUE]] as const).map(([x, y, c]) => <g key={x} fill={c}>{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={x} cy={y - 2.100} r={1.750} transform={`rotate(${a} ${x} ${y})`} />)}<circle cx={x} cy={y} r={1.400} fill="#fff5e5" /></g>)}</Doll>,
  heart: <Doll look="arcs" mouth="smile" tilt={-4}><At d={HEART} x={24} y={8.500} size={1.250} fill={TOMATO} /><At d={HEART} x={7} y={20} size={0.620} turn={-14} fill={PINK} /><At d={HEART} x={41} y={18} size={0.720} turn={14} fill={PINK} /></Doll>,
  surprise: <Doll look="wide" mouth="o"><path d="M22 2.500h4l-1 7.200h-2Z" fill={TOMATO} stroke={TOMATO} strokeWidth={1.600} strokeLinejoin="round" /><circle cx={24} cy={13.200} r={1.700} fill={TOMATO} />{rays(OCHRE, "M16 11.500l-3.200-3.600", "M32 11.500l3.200-3.600", "M12 17l-4.200-1.600", "M36 17l4.200-1.600")}</Doll>,
  blush: <Doll look="worried" mouth="wobble" blush={1} tilt={5}><path d="M25 8.700c-.8-1.400-3.200-.4-2.600 1.500.7 2.200 4.400 1.700 4.900-.7.600-3-3.400-4.700-6.100-3-3 1.900-2.600 6.400.8 7.800 3 1.200 6-.3 7.400-2.400.9-1.300 2-1.300 3 0 .7.900 1.600 1 2.600.2" fill="none" stroke={PINK} strokeWidth={2.100} strokeLinecap="round" />{hand(12.500, 40)}{hand(35.500, 40)}</Doll>,
  sad: <Doll look="worried" mouth="frown"><At d={DROP} x={7} y={24} size={1.250} turn={38} fill={BLUE} /><At d={DROP} x={41} y={24} size={1.250} turn={-38} fill={BLUE} /><At d={DROP} x={5} y={34.500} size={0.850} turn={14} fill={BLUE} /><At d={DROP} x={43} y={34.500} size={0.850} turn={-14} fill={BLUE} /></Doll>,
  rain: <Doll look="flat" mouth="frown" blush={0.300}><At d={CLOUD} x={24} y={8.500} size={1.150} fill="#7c8aa6" />{[[10, 20], [38, 20], [6.500, 29.500], [41.500, 30]].map(([x, y]) => <At key={x} d={DROP} x={x} y={y} size={0.800} fill={BLUE} />)}</Doll>,
  angry: <Doll look="cross" mouth="teeth" blush={0.900} skin="#f6ad8c"><path d="M20.500 3.500v3.200q0 1.800-1.800 1.800h-3M27.500 3.500v3.200q0 1.800 1.800 1.800h3M20.500 17v-2.200q0-1.800-1.800-1.800h-3M27.500 17v-2.200q0-1.800 1.800-1.800h3" fill="none" stroke={TOMATO} strokeWidth={2.300} strokeLinecap="round" /><At d={PUFF} x={6} y={22} size={0.950} fill="#fff" edge="#8e9bb0" /><At d={PUFF} x={42} y={22} size={0.950} fill="#fff" edge="#8e9bb0" /></Doll>,
  sleepy: <Doll look="shut" mouth="small" tilt={-7}><g fill="none" stroke={BLUE} strokeLinecap="round" strokeLinejoin="round"><path d="M33.500 3h8.500l-8.500 9H42" strokeWidth={2.600} /><path d="M25 8.500h5.400l-5.400 5.800h5.400" strokeWidth={2.100} /></g></Doll>,
  laugh: <Doll look="arcs" mouth="grin" tilt={-5}>{rays(OCHRE, "M7.500 20.500l-4-2.500", "M6 27H1.800", "M7 33.500l-3.800 1.800", "M40.500 20.500l4-2.500", "M42 27h4.200", "M41 33.500l3.800 1.800")}</Doll>,
  think: <Doll look="up" mouth="side" tilt={5}><At d={CLOUD} x={29} y={8} size={1.050} fill="#fffdf6" edge="#b98a6c" />{[24.500, 29, 33.500].map((x) => <circle key={x} cx={x} cy={8} r={1.300} fill={INK} />)}<circle cx={17.500} cy={14.500} r={1.700} fill="#fffdf6" stroke="#b98a6c" strokeWidth={1.400} />{hand(20.500, 42.500)}</Doll>,
  idea: <Doll look="dots" mouth="grin"><path d="M24 2.500a5 5 0 0 0-2.700 9.200v1.600h5.400v-1.600A5 5 0 0 0 24 2.500Z" fill="#ffcb4d" /><path d="M22 15h4" stroke="#8c7a6c" strokeWidth={2} strokeLinecap="round" />{rays(OCHRE, "M15.500 7.500h-3.600", "M32.500 7.500h3.600", "M17 13l-2.600 2", "M31 13l2.600 2")}</Doll>,
  sing: <Doll look="arcs" mouth="o" tilt={4}><g fill={TOMATO}><ellipse cx={8} cy={17} rx={2.800} ry={2.200} transform="rotate(-20 8 17)" /><path d="M10.500 16V6.500q3.200.4 4.200 3.600" fill="none" stroke={TOMATO} strokeWidth={1.900} strokeLinecap="round" /></g><g fill={BLUE}><ellipse cx={31.500} cy={12} rx={2.600} ry={2} transform="rotate(-20 31.500 12)" /><ellipse cx={39.500} cy={10.500} rx={2.600} ry={2} transform="rotate(-20 39.500 10.500)" /><path d="M33.800 11.500V4l8-1.500V10" fill="none" stroke={BLUE} strokeWidth={2} strokeLinejoin="round" /></g></Doll>,
  starry: <Doll look="stars" mouth="grin"><At d={STAR} x={24} y={8.500} size={1.150} fill={OCHRE} /><At d={SPARK} x={11} y={13} size={0.850} fill={OCHRE} /><At d={SPARK} x={37} y={13} size={0.850} fill={OCHRE} /></Doll>,
  cheer: <Doll look="arcs" mouth="grin">{hand(8, 17)}{hand(40, 17)}{([[16, 8, TOMATO, 20], [22, 4.500, MINT, -30], [28, 9, OCHRE, 40], [33, 5, BLUE, -15], [11, 6, PINK, 50], [38.500, 8.500, TOMATO, 10]] as const).map(([x, y, c, a]) => <rect key={x} x={x - 2} y={y - 1.300} width={4} height={2.600} rx={0.500} fill={c} transform={`rotate(${a} ${x} ${y})`} />)}</Doll>,
  peace: <Doll look="wink" mouth="smile" tilt={-6}><path d="m37.500 22-2.200-8M40 22l2.400-7.600" stroke={INK} strokeWidth={5} strokeLinecap="round" /><path d="m37.500 22-2.200-8M40 22l2.400-7.600" stroke="#fbd7b0" strokeWidth={2.700} strokeLinecap="round" />{hand(38.800, 23.500)}<At d={SPARK} x={24} y={8.500} fill={OCHRE} /></Doll>,
};
