// DOM markers: places Webflow elements ([data-globe-marker="<point id>"] inside the container)
// over their point on the globe and on the map. The script never writes text: it only moves
// the element, fades and blurs it near the horizon, and hides it when it is out of view.
//
// Element state: style.transform (position), style.opacity, style.filter (blur near the
// horizon), data-globe-marker-state = "visible" | "hidden", CSS var --globe-visible (0..1),
// data-globe-marker-side = "right" | "left" (label side: flips near the right edge).
// Container: CSS var --globe-map-inset = "top right bottom left" px of the map frame while the
// map is shown, so the markers layer can be clipped to the frame (clip-path: inset(...)).
import { Vector3, Matrix3 } from 'three';
import { latLngToVector } from '../geo.js';

const DEG = Math.PI / 180;
const PI = Math.PI;
const wrapPi = (a) => a - 2 * PI * Math.floor((a + PI) / (2 * PI));
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createMarkers({ container, camera, globeObject, morphUniforms, getLift }) {
  let items = []; // { point, el, last: { x, y, v } }
  let width = 1, height = 1;
  const p = new Vector3(), n = new Vector3(), toCam = new Vector3(), ndc = new Vector3();
  const rot = new Matrix3();

  function setPoints(points) {
    items.forEach(({ el }) => reset(el));
    items = [];
    for (const point of points) {
      const el = container.querySelector(`[data-globe-marker="${CSS.escape(point.id)}"]`);
      if (!el) continue;
      el.style.display = '';
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.top = '0';
      el.style.willChange = 'transform, opacity';
      el.setAttribute('data-globe-marker-state', 'hidden');
      el.style.opacity = '0';
      items.push({ point, el, last: { x: NaN, y: NaN, v: -1, side: '' } });
    }
  }

  function reset(el) {
    ['position', 'left', 'top', 'willChange', 'transform', 'opacity', 'filter', 'pointerEvents'].forEach((k) => { el.style[k] = ''; });
    el.style.removeProperty('--globe-visible');
    el.removeAttribute('data-globe-marker-state');
    el.removeAttribute('data-globe-marker-side');
  }

  function resize(w, h) { width = w; height = h; for (const it of items) it.last.v = -1; }

  // Same maths as morph-glsl.js unroll() + morphScale(), on the CPU.
  function unrollPoint(lat, lng, lift) {
    const lam = wrapPi(lng * DEG - morphUniforms.uMapA.value.z), phi = lat * DEG;
    unrollRaw(lam, phi, lift);
    return { lam, phi };
  }
  function unrollRaw(lam, phi, lift) {
    const m = morphUniforms.uMorph.value;
    const A = morphUniforms.uMapA.value;
    const k = Math.max(1 - m, 1e-3), R = 1 / k;
    const lo = lam * k, la = phi * k;
    n.set(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    p.copy(n).multiplyScalar(R);
    p.z += 1 - R;
    p.y += A.y * m;
    const w = k >= 0.5 ? 2 / k : (2 * Math.sin(PI * k)) / k;
    const scale = (2 + (2 * PI * A.x - 2) * m) / w;
    p.z -= 1; p.multiplyScalar(scale); p.z += 1; // scale around (0, 0, 1)
    p.z -= m;
    p.addScaledVector(n, (lift - 1) * scale);
  }

  // Screen rectangle of the map frame (null while the globe is not fully unrolled).
  const frame = { on: false, l: 0, t: 0, r: 0, b: 0 };
  function updateFrame() {
    const was = frame.on;
    frame.on = morphUniforms.uMorph.value > 0.98;
    if (frame.on) {
      unrollRaw(-PI, PI / 2, 1);
      ndc.copy(p).project(camera);
      frame.l = (ndc.x + 1) * 0.5 * width; frame.t = (1 - ndc.y) * 0.5 * height;
      unrollRaw(PI, -PI / 2, 1);
      ndc.copy(p).project(camera);
      frame.r = (ndc.x + 1) * 0.5 * width; frame.b = (1 - ndc.y) * 0.5 * height;
      const inset = [frame.t, width - frame.r, height - frame.b, frame.l].map((v) => `${Math.max(0, v).toFixed(1)}px`).join(' ');
      container.style.setProperty('--globe-map-inset', inset);
    } else if (was) {
      container.style.removeProperty('--globe-map-inset');
    }
  }

  // cfg: config. Writes styles only when something changed.
  function update(cfg) {
    if (!items.length) return;
    updateFrame();
    const rightEdge = frame.on ? Math.min(frame.r, width) : width;
    const mc = cfg.markers;
    const m = morphUniforms.uMorph.value;
    const lift = getLift();
    globeObject.updateWorldMatrix(true, false);
    rot.setFromMatrix4(globeObject.matrixWorld);
    const pole = cfg.map.poleFade;

    for (const it of items) {
      const { point, el, last } = it;
      let edge = 1;
      if (m <= 0) {
        latLngToVector(point.lat, point.lng, n);
        p.copy(n).multiplyScalar(lift).applyMatrix4(globeObject.matrixWorld);
        n.applyMatrix3(rot).normalize();
      } else {
        const { lam, phi } = unrollPoint(point.lat, point.lng, lift);
        const poleK = smoothstep(pole[1] * DEG, pole[0] * DEG, Math.abs(phi));
        const seam = smoothstep(PI, PI - 0.08, Math.abs(lam));
        edge = 1 + (poleK * seam - 1) * m;
      }
      toCam.copy(camera.position).sub(p).normalize();
      const facing = smoothstep(mc.fade[0], mc.fade[1], n.dot(toCam));
      ndc.copy(p).project(camera);
      const x = (ndc.x + 1) * 0.5 * width;
      const y = (1 - ndc.y) * 0.5 * height;
      const inside = x > -40 && x < width + 40 && y > -40 && y < height + 40 ? 1 : 0;
      let v = facing * edge * inside;
      v = Math.round(v * 50) / 50; // fewer style writes

      if (!(Math.abs(x - last.x) <= 0.1 && Math.abs(y - last.y) <= 0.1)) { // NaN on first run
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        last.x = x; last.y = y;
      }
      const side = x > rightEdge - mc.flipZone ? 'left' : 'right';
      if (side !== last.side) { el.setAttribute('data-globe-marker-side', side); last.side = side; }
      if (v !== last.v) {
        el.style.opacity = String(v);
        el.style.setProperty('--globe-visible', String(v));
        // Blur only while fading (a handful of elements, cheap); none when fully shown or hidden.
        el.style.filter = v > 0 && v < 1 && mc.blur > 0 ? `blur(${((1 - v) * mc.blur).toFixed(1)}px)` : '';
        el.style.pointerEvents = v > 0.5 ? 'auto' : 'none'; // the markers layer is usually pointer-events: none
        el.setAttribute('data-globe-marker-state', v > 0 ? 'visible' : 'hidden');
        last.v = v;
      }
    }
  }

  return {
    setPoints,
    resize,
    update,
    get count() { return items.length; },
    dispose() { items.forEach(({ el }) => reset(el)); items = []; container.style.removeProperty('--globe-map-inset'); }
  };
}
