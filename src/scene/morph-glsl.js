// Shared GLSL for the globe <-> map morph. Every layer (ocean, dots, map glow) places its
// points through unroll(), so they stay together during the transition.
//
// Unroll: a point with flat coordinates (lam, phi) (radians, lam relative to the view centre)
// sits on a sphere of radius R = 1/k touching the unit globe at the front (0, 0, 1).
// k = 1 is the globe; as k -> 0 the sphere grows and its front flattens into the map,
// so the globe opens along the cut line at its back (lam = ±PI).
// Then the map is panned, scaled to the container and moved back to z = 0. All map terms
// are weighted by uMorph, so at 0 nothing changes. The map is a flat 2:1 rectangle.
export const MORPH_GLSL = /* glsl */ `
uniform float uMorph;  // 0 globe .. 1 map (eased)
uniform vec4 uMapA;    // x: scale (world units per flat radian, incl. zoom), y: pan (flat rad), z: view centre lng (rad), w: unused
#define PI 3.14159265
float wrapPi(float a) { return a - 6.2831853 * floor((a + PI) / 6.2831853); }

// Scale during the morph: the unrolling sheet's own width (globe 2 .. flat 2*PI) is rescaled
// so the visible width moves evenly from the globe's diameter to the map's width.
float morphScale() {
  float m = uMorph;
  float k = max(1.0 - m, 1e-3);
  float w = k >= 0.5 ? 2.0 / k : 2.0 * sin(PI * k) / k;
  return mix(2.0, 2.0 * PI * uMapA.x, m) / w;
}

// Flat (lam, phi) -> world position and surface basis at the current morph.
void unroll(float lam, float phi, out vec3 pos, out vec3 nrm, out vec3 east, out vec3 north) {
  float m = uMorph;
  float k = max(1.0 - m, 1e-3);
  float R = 1.0 / k;
  float lo = lam * k, la = phi * k;
  nrm = vec3(cos(la) * sin(lo), sin(la), cos(la) * cos(lo));
  east = vec3(cos(lo), 0.0, -sin(lo));
  north = cross(nrm, east);
  vec3 c = vec3(0.0, 0.0, 1.0);
  pos = R * nrm + vec3(0.0, 0.0, 1.0 - R);
  pos.y += uMapA.y * m;
  pos = c + (pos - c) * morphScale();
  pos.z -= m; // the map plane goes through the origin
}

// Soft light across the flat map (upper left brighter), 0..1.
float mapLight(vec2 q, vec3 lightDir) {
  vec2 lp = normalize(lightDir.xy) * 0.9;
  return 1.0 - smoothstep(0.0, 2.2, length(q - lp));
}
`;
