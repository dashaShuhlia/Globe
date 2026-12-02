// GLSL for the land dots (WebGL2 via three.js ShaderMaterial).
import { MORPH_GLSL } from '../scene/morph-glsl.js';

export const HIST = 32; // samples in the lift history (see dot-reaction.js)

export const DOTS_VERT = /* glsl */ `
#define HIST ${HIST}
attribute vec3 aSphere;   // unit sphere position, globe space
attribute vec2 aPlane;    // lng / 180, lat / 180
attribute float aCountry; // country number from the country map, 0 = none
uniform float uSize;      // dot diameter in globe radii
uniform float uLift;      // radius of the dot layer (just above the ocean)
uniform vec3 uLightDir;
uniform float uShadeMin;
uniform vec3 uFade;
uniform vec4 uGrab;       // xyz: press centre (globe space, unit), for the 'focus' option
// Lift: the whole land rises on grab, every dot a little late and at its own height.
uniform float uHist[HIST]; // eased press level, [0] = now, [HIST-1] = 'stagger' seconds ago
uniform vec4 uLiftA;       // x: height (globe radii), y: scatter (share of height), z: focus 0..1, w: on (0/1)
uniform vec3 uLiftB;       // x: time (s), y: breathe (share of height), z: breathe rate (rad/s)
// Country highlight: the dots of one country light up from an origin outwards.
uniform vec4 uRegion;      // xyz: wave origin (globe space, unit), w: farthest dot of the country (rad)
uniform vec4 uIgnite;      // x: progress 0..1, y: strength 0..1, z: twinkle 0..1, w: country number
uniform vec2 uMinPx;       // x: smallest dot on screen (device px), y: half the viewport height (device px)
uniform vec2 uPoleFade;    // map: dots fade out between these latitudes (rad)
uniform float uSoft;       // 0..1: dots smaller than uMinPx.x fade (keep their area) instead of growing
${MORPH_GLSL}
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vGlow;
varying float vLit;

// Stable per-dot random numbers from the position (no extra attribute, nothing to download).
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

void main() {
  vec3 n = aSphere;

  // ---- lift: height along the normal + sideways drift (east, north components) ----
  float liftH = 0.0;
  vec2 liftT = vec2(0.0);
  float glow = 0.0;
  if (uLiftA.w > 0.0) {
    float h1 = hash(n);
    float h2 = hash(n.zxy + 1.7);
    float h3 = hash(n.yzx + 3.1);
    float d = acos(clamp(dot(n, uGrab.xyz), -1.0, 1.0)) * 0.3183; // 0 under the finger .. 1 opposite
    float order = mix(h1, d * 0.75 + h1 * 0.25, uLiftA.z);
    float fi = order * float(HIST - 1);
    int i0 = int(fi);
    int i1 = min(i0 + 1, HIST - 1);
    float p = mix(uHist[i0], uHist[i1], fract(fi));
    p = p * p * (3.0 - 2.0 * p);
    float h = uLiftA.x * (0.35 + 0.65 * h2) * (1.0 + uLiftA.z * (1.0 - d)) * p;
    // Breathing while lifted: every dot drifts slowly up/down and a little sideways.
    float rate = uLiftB.z * (0.7 + 0.6 * h1);
    float up = sin(uLiftB.x * rate + h3 * 6.2832);
    float side = sin(uLiftB.x * rate * 0.8 + h1 * 6.2832);
    float ang = h3 * 6.2832 + side * uLiftB.y;
    h *= 1.0 + uLiftB.y * up;
    liftH = h;
    liftT = vec2(cos(ang), sin(ang)) * h * (uLiftA.y + 0.3 * uLiftB.y * side);
    glow = p * (0.4 + 0.6 * h2);
  }

  // ---- country highlight: order = distance from the origin plus a little noise ----
  float lit = 0.0;
  float grow = 0.0;
  if (uIgnite.y > 0.0 && abs(aCountry - uIgnite.w) < 0.5) {
    float a = min(acos(clamp(dot(n, uRegion.xyz), -1.0, 1.0)) / uRegion.w, 1.0);
    float order = a * 0.75 + hash(n.yxz + 5.3) * 0.25;
    float t = smoothstep(order, order + 0.2, uIgnite.x * 1.2);
    float twinkle = 4.0 * t * (1.0 - t) * uIgnite.z; // brief extra brightness while a dot lights
    lit = (t + twinkle * 0.5) * uIgnite.y;
    grow = t * 0.15 * uIgnite.y;
  }
  vGlow = clamp(glow, 0.0, 1.0);
  vLit = lit;

  vec3 centre, ax, ay, facing;
  float edge = 1.0;   // map only: fades the far edge and the wrap seam
  float scale = 1.0;  // map only: lift and dot size follow the map scale
  if (uMorph <= 0.0) {
    // Globe: globe space -> world through the globe's rotation (modelMatrix).
    vec3 east = cross(vec3(0.0, 1.0, 0.0), n);
    east = dot(east, east) < 1e-8 ? vec3(1.0, 0.0, 0.0) : normalize(east);
    vec3 north = cross(n, east);
    mat3 rot = mat3(modelMatrix);
    vec3 local = n * (uLift + liftH) + east * liftT.x + north * liftT.y;
    centre = (modelMatrix * vec4(local, 1.0)).xyz;
    ax = rot * east;
    ay = rot * north;
    facing = normalize(rot * n);
    vShade = mix(uShadeMin, 1.0, clamp(dot(facing, uLightDir), 0.0, 1.0));
  } else {
    // Morph / map: unrolled around the view centre (the globe is north-up at lat 0 here).
    float lam = wrapPi(aPlane.x * PI - uMapA.z);
    float phi = aPlane.y * PI;
    vec3 east, north;
    unroll(lam, phi, centre, facing, east, north);
    scale = morphScale();
    centre += (facing * (uLift - 1.0 + liftH) + east * liftT.x + north * liftT.y) * scale;
    ax = east;
    ay = north;
    vec2 q = vec2(lam / PI, phi / (0.5 * PI));
    float globeShade = mix(uShadeMin, 1.0, clamp(dot(facing, uLightDir), 0.0, 1.0));
    vShade = mix(globeShade, mix(uShadeMin, 1.0, mapLight(q, uLightDir)), uMorph);
    // Near the poles the latitude rings spread out on the flat map: fade them there.
    float pole = smoothstep(uPoleFade.y, uPoleFade.x, abs(phi));
    float seam = smoothstep(PI, PI - 0.03, abs(lam));
    edge = mix(1.0, pole * seam, uMorph);
  }

  vec3 toCam = normalize(cameraPosition - centre);
  float ndv = dot(facing, toCam);
  vAlpha = smoothstep(uFade.x, uFade.y, ndv) * edge;
  // Soft: the quad gets a margin so the wider edge is not cut off (vUv keeps the dot at ±0.5).
  float pad = 1.0 + 0.5 * uSoft;
  vUv = position.xy * pad;

  // Hidden dots (back side, faded out) are moved out of the clip volume: no fragment work.
  if (vAlpha <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Tiny dots keep at least uMinPx.x device pixels across, so they stay crisp.
  float s = uSize * scale;
  vec4 clipC = projectionMatrix * viewMatrix * vec4(centre, 1.0);
  float px = s * projectionMatrix[1][1] / clipC.w * uMinPx.y;
  float size = s * max(1.0 + grow, uMinPx.x / max(px, 1e-4));
  // Soft: a dot below the minimum is drawn at the minimum but fainter, so its light matches its
  // true size. Less contrast between rows of tiny dots means less moiré.
  float ratio = clamp(px * (1.0 + grow) / uMinPx.x, 0.0, 1.0);
  vAlpha *= mix(1.0, ratio * ratio, uSoft);
  size *= pad;
  vec3 world = centre + (ax * position.x + ay * position.y) * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const DOTS_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uGlowColor;
uniform vec3 uRegionColor;
uniform float uBright;    // resting dot brightness multiplier
uniform float uHighlight;
uniform float uCorner;    // 0 square .. 0.5 circle
uniform float uSoft;      // 0..1: wider, softer dot edge (filters the grid against the pixels)
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vGlow;
varying float vLit;

void main() {
  // Rounded box distance field, antialiased by its own screen-space slope.
  vec2 q = abs(vUv) - vec2(0.5 - uCorner);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner;
  float aa = max(fwidth(d), 1e-4) * (1.0 + uSoft);
  float cover = clamp(0.5 - d / aa, 0.0, 1.0); // centred on the edge: small dots keep their area
  float a = cover * vAlpha;
  if (a < 0.004) discard;
  vec3 color = mix(uColor * vShade * uBright, uGlowColor, vGlow * uHighlight);
  color = mix(color, uRegionColor, clamp(vLit, 0.0, 1.0));
  color += uRegionColor * max(vLit - 1.0, 0.0) * 0.6; // twinkle peak
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}`;
