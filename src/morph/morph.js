// Globe <-> map transition. Owns the shared morph uniforms read by every layer (morph-glsl.js).
// To the map: the globe turns north-up to lat 0 (short flight), then unrolls (uMorph 0 -> 1).
// To the globe: map zoom and pan ease back, then the map rolls up again (1 -> 0).
// Reduced motion: the view switches at once. Per frame the CPU only moves one number.
import { Vector4 } from 'three';
import { resolveEasing } from '../anim/easing.js';

const ALIGN_DURATION = 0.45; // s, globe turns north-up before unrolling
const BACK_TAU = 0.12;       // s, map zoom and pan ease back before rolling up

export function createMorph({ trackball, zoom, getConfig, isReduced, onViewChange }) {
  const uniforms = {
    uMorph: { value: 0 },
    uMapA: { value: new Vector4(1, 0, 0, 0) }
  };
  let view = 'globe';
  let t = 0;          // raw progress 0..1
  let dir = 0;        // +1 unrolling, -1 rolling up, 0 still
  let phase = null;   // 'align' | 'back' | 'run' | null
  let resolveDone = null;

  function finish(interrupted) {
    const r = resolveDone;
    resolveDone = null;
    if (r) r({ view, interrupted });
  }

  function setView(next) {
    if (next !== 'map' && next !== 'globe') {
      console.warn(`[globe] setView: "${next}" is not 'globe' or 'map'.`);
      return Promise.resolve({ view, interrupted: true });
    }
    if (next === view) return Promise.resolve({ view, interrupted: false });
    finish(true);
    view = next;
    onViewChange(view);
    const done = new Promise((resolve) => { resolveDone = resolve; });
    if (isReduced()) {
      jump();
      return done;
    }
    if (view === 'map') {
      zoom.setZoom(1);
      if (t > 0) { phase = 'run'; dir = 1; return done; } // reversing mid-way
      phase = 'align';
      const p = trackball.position;
      trackball.flyTo(0, p.lng, ALIGN_DURATION, 'easeInOutSine').then(() => {
        if (view !== 'map' || phase !== 'align') return;
        trackball.setMapMode(true);
        phase = 'run'; dir = 1;
      });
    } else {
      zoom.setZoom(1);
      phase = 'back'; dir = 0;
    }
    return done;
  }

  function jump() {
    zoom.setZoom(1);
    trackball.setMapMode(view === 'map');
    trackball.mapPan = 0;
    t = view === 'map' ? 1 : 0;
    dir = 0; phase = null;
    finish(false);
  }

  // Returns true while anything moves.
  function update(dt) {
    const cfg = getConfig().map;
    let moving = false;
    if (phase === 'align') moving = true;
    if (phase === 'back') {
      // map zoom (zoom.js) and pan come back first, then the map rolls up
      trackball.mapPan *= Math.exp(-dt / BACK_TAU);
      if (Math.abs(trackball.mapPan) < 1e-3 && Math.abs(zoom.state.value - 1) < 0.01) {
        trackball.mapPan = 0;
        phase = 'run'; dir = -1;
      }
      moving = true;
    }
    if (phase === 'run') {
      t = Math.min(1, Math.max(0, t + (dir * dt) / Math.max(cfg.duration, 0.05)));
      moving = true;
      if ((dir > 0 && t >= 1) || (dir < 0 && t <= 0)) {
        if (t <= 0) trackball.setMapMode(false);
        dir = 0; phase = null;
        finish(false);
      }
    }
    uniforms.uMorph.value = resolveEasing(cfg.easing)(t);
    return moving;
  }

  // Map placement: scale from the camera fit, zoom, pan, centre longitude.
  // fit: { distance, halfV, aspect, height } of the camera at zoom 1.
  function placeMap(fit, mapZoom, lngDeg) {
    const cfg = getConfig().map;
    const DEG = Math.PI / 180;
    const hv = fit.distance * fit.halfV;     // visible half-height at z = 0
    const hw = hv * fit.aspect;
    const s = cfg.fill * Math.min(hw / Math.PI, hv / (Math.PI / 2));
    uniforms.uMapA.value.set(s * mapZoom, trackball.mapPan, lngDeg * DEG, 0);
    return {
      px: s * mapZoom * (fit.height / 2) / hv, // screen px per flat radian
      halfFlat: hv / (s * mapZoom)             // visible half-height in flat rad
    };
  }


  return {
    uniforms,
    setView,
    update,
    placeMap,
    get view() { return view; },
    get value() { return uniforms.uMorph.value; },
    get busy() { return phase !== null; },
    dispose() { finish(true); }
  };
}
