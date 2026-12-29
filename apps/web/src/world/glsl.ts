/** GLSL shared by every material, so sky, haze and fading always agree. */
export const NOISE = /* glsl */ `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vnoise(p)*.5 + vnoise(p*2.03+7.1)*.27 + vnoise(p*4.1+3.7)*.15 + vnoise(p*8.3+1.3)*.08; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 voro(vec2 p){ vec2 n = floor(p), f = fract(p); float d1 = 8., d2 = 8.; vec2 id = vec2(0.);
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = h22(n+g)*.72+.14; float d = length(g+o-f);
    if (d<d1){ d2=d1; d1=d; id=n+g; } else if (d<d2) d2=d; }
  return vec3(d2-d1, h21(id), d1); }
`;

export const ATMOSPHERE = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSkyTop;
uniform vec3 uSkyLow;
uniform vec3 uSunGlow;
uniform float uHaze;
vec3 skyColor(vec3 d){
  float h = clamp(d.y, 0., 1.);
  vec3 c = mix(uSkyLow, uSkyTop, pow(h, .52));
  float s = max(dot(normalize(vec3(d.x, max(d.y,.02), d.z)), uSunDir), 0.);
  c += uSunGlow * (pow(s, 5.) * .28 + pow(s, 60.) * .4) * (1. - h*.5);
  return c;
}
vec3 haze(vec3 c, vec3 wp, float base){
  vec3 v = wp - cameraPosition; float d = length(v);
  float lift = exp(-max(wp.y - base, 0.) / 800.);
  float f = 1. - exp(-pow(d * uHaze, 1.25) * lift);
  vec3 dir = v / max(d, .001);
  // Peaks stay readable over the valley haze.
  float cap = mix(.96, .46, smoothstep(60., 900., wp.y - base));
  return mix(c, skyColor(vec3(dir.x, abs(dir.y) * .35 + .02, dir.z)), min(f, cap));
}
`;

/** How many lamps are really cast at once. */
export const LAMPS = 12;
/** Light that things give off after dark, falling away to nothing at each one's reach. Costs one test by day. */
export const LAMPLIGHT = /* glsl */ `
uniform float uNight; uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampTint[${LAMPS}];
vec3 lamplight(vec3 wp, vec3 n){
  vec3 s = vec3(0.); if (uNight < .01) return s;
  for (int i = 0; i < ${LAMPS}; i++) {
    float r = uLamp[i].w; vec3 v = uLamp[i].xyz - wp; float d2 = dot(v, v);
    if (d2 >= r * r) continue;
    float f = 1. - d2 / (r * r); s += uLampTint[i] * f * f * (.3 + .7 * max(dot(n, v / max(sqrt(d2), .001)), 0.)) / (1. + d2 * .16);
  }
  return s * uNight;
}
`;

/** Where the clouds are after dark, for the sky that draws them and the stars they hide. Thinner than by day, so there is something to look up at. */
export const NIGHT = /* glsl */ `
float clouds(vec3 d, float t){ if (d.y < .01) return 0.; vec2 p = d.xz / (d.y + .22) * 1.5 + t * .004; float n = fbm(p) * .7 + fbm(p * 2.3 + 4.) * .3; return smoothstep(.56, .74, n) * smoothstep(.02, .2, d.y); }
`;

/** A soft round porthole through whatever stands between the lens and the walker. */
export const PORTHOLE = /* glsl */ `
uniform float uHole;
float porthole(vec3 wp){
  if (uHole < .01) return 0.;
  vec3 ax = uFocus + vec3(0., .35, 0.) - cameraPosition; float L = length(ax); ax /= L;
  vec3 v = wp - cameraPosition; float t = dot(v, ax); float r = length(v - ax * t);
  float R = 2.7 * uHole * t / L;
  return smoothstep(R, R * .8, r) * step(t, L - .55);
}
`;
