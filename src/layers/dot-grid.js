// Land dots on an even grid (no crowding at the poles) and both positions of every dot:
// on the unit sphere (globe space) and on the flat map (equirectangular, width 2, height 1).
import { isLand } from '../data/land-mask.js';

const DEG = Math.PI / 180;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// Calls visit(lat, lng) for every grid node. step: degrees between neighbouring dots.
function eachRingNode(step, visit) {
  const rings = Math.max(2, Math.round(180 / step));
  for (let i = 0; i < rings; i++) {
    const lat = 90 - ((i + 0.5) * 180) / rings;
    const count = Math.max(1, Math.round((360 * Math.cos(lat * DEG)) / step)); // ∝ cos(lat)
    for (let j = 0; j < count; j++) visit(lat, -180 + ((j + 0.5) * 360) / count);
  }
}

function eachFibonacciNode(step, visit) {
  const s = step * DEG;
  const count = Math.max(10, Math.round((4 * Math.PI) / (s * s))); // one dot per step² of area
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const lng = ((((i * GOLDEN) / DEG) % 360) + 360) % 360 - 180;
    visit(Math.asin(y) / DEG, lng);
  }
}

// Returns { count, sphere: Float32Array(3n), plane: Float32Array(2n) }.
export function buildDotGrid(mask, grid, step) {
  const lats = [];
  const lngs = [];
  const visit = (lat, lng) => {
    if (isLand(mask, lat, lng)) { lats.push(lat); lngs.push(lng); }
  };
  (grid === 'fibonacci' ? eachFibonacciNode : eachRingNode)(step, visit);

  const count = lats.length;
  const sphere = new Float32Array(count * 3);
  const plane = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const la = lats[i] * DEG, lo = lngs[i] * DEG;
    // Same convention as geo.js latLngToVector.
    sphere[i * 3] = Math.cos(la) * Math.cos(lo);
    sphere[i * 3 + 1] = Math.sin(la);
    sphere[i * 3 + 2] = -Math.cos(la) * Math.sin(lo);
    plane[i * 2] = lngs[i] / 180;
    plane[i * 2 + 1] = lats[i] / 180;
  }
  return { count, sphere, plane };
}
