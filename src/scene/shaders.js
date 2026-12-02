// GLSL for the ocean surface, the globe atmosphere and the map glow (WebGL2 via three.js ShaderMaterial).
import { MORPH_GLSL } from './morph-glsl.js';

// Ocean: a grid in flat coordinates (lam relative to the view centre, phi) that unrolls from
// the sphere into the map with the dots. Uniform colour, so it does not turn with the globe.
export const OCEAN_VERT = /* glsl */ `
${MORPH_GLSL}
varying vec3 vNormal;
varying vec3 vWorld;
varying vec2 vFlat;
void main() {
  vec3 pos, nrm, east, north;
  unroll(position.x, position.y, pos, nrm, east, north);
  vNormal = nrm;
  vWorld = pos;
  vFlat = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}`;

export const OCEAN_FRAG = /* glsl */ `
uniform vec3 uOcean;
uniform vec3 uGlow;
uniform vec3 uLightDir;
uniform float uShadeMin;
uniform float uRim;
uniform float uMapRim;   // map: width of the inner edge glow (flat rad)
uniform float uEdgeLine; // map: brightness of the thin line along the edge
${MORPH_GLSL}
varying vec3 vNormal;
varying vec3 vWorld;
varying vec2 vFlat;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float globeShade = mix(uShadeMin, 1.0, clamp(dot(n, uLightDir), 0.0, 1.0));
  float globeRim = pow(1.0 - ndv, 3.0) * uRim;
  // Map: light across the sheet, a glow along its edge and a crisp edge line.
  vec2 q = vec2(vFlat.x / PI, vFlat.y / (0.5 * PI));
  float edge = min(PI - abs(vFlat.x), 0.5 * PI - abs(vFlat.y)); // flat rad to the nearest edge
  float px = max(fwidth(edge), 1e-5);
  float line = (1.0 - smoothstep(px * 0.8, px * 1.8, edge)) * uEdgeLine;
  float mapRim = max(exp(-edge / uMapRim) * uRim, line);
  float mapShade = mix(uShadeMin, 1.0, mapLight(q, uLightDir));
  vec3 color = uOcean * mix(globeShade, mapShade, uMorph);
  color = mix(color, uGlow, clamp(mix(globeRim, mapRim, uMorph), 0.0, 1.0));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

// Globe atmosphere: camera-facing quad behind the globe. uEdge is the silhouette radius in quad units.
export const HALO_VERT = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const HALO_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform float uEdge;
uniform float uWidth;
uniform float uStrength;
varying vec2 vPos;
void main() {
  float r = length(vPos) / uEdge;
  float outside = max(r - 1.0, 0.0);
  float a = exp(-outside / uWidth) * smoothstep(0.96, 1.0, r) * uStrength;
  gl_FragColor = vec4(uGlow, a);
  #include <colorspace_fragment>
}`;

// Map glow: a quad in the map plane, larger than the map, glowing just outside its outline.
export const MAP_GLOW_VERT = /* glsl */ `
${MORPH_GLSL}
varying vec2 vFlat;
void main() {
  vFlat = position.xy;
  vec3 pos, nrm, east, north;
  unroll(position.x, position.y, pos, nrm, east, north);
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}`;

export const MAP_GLOW_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform float uWidth;    // flat rad
uniform float uStrength;
${MORPH_GLSL}
varying vec2 vFlat;
void main() {
  // Distance outside the map rectangle (flat rad). The glow starts right at the edge and
  // nothing is drawn inside (the transparent pass runs after the ocean): no gap, no veil.
  vec2 d = abs(vFlat) - vec2(PI, 0.5 * PI);
  if (max(d.x, d.y) <= 0.0) discard;
  float outside = length(max(d, 0.0));
  float a = exp(-outside / uWidth) * uStrength * smoothstep(0.55, 1.0, uMorph);
  if (a < 0.002) discard;
  gl_FragColor = vec4(uGlow, a);
  #include <colorspace_fragment>
}`;
