// Fly-to animation state for the north-up parameters (lat/lng). The trackball owns the
// orientation; this only interpolates. Longitude takes the shortest way round.
import { resolveEasing } from './easing.js';

export function createFlight() {
  const f = { active: false, t: 0, duration: 1, ease: null, fromLat: 0, fromLng: 0, dLat: 0, dLng: 0, resolve: null };

  function start(from, to, duration, easing, resolve) {
    finish(true); // a new flight interrupts the old one
    f.fromLat = from.lat;
    f.fromLng = from.lng;
    f.dLat = to.lat - from.lat;
    f.dLng = ((to.lng - from.lng + 540) % 360) - 180;
    f.duration = Math.max(0.001, duration);
    f.ease = resolveEasing(easing);
    f.t = 0;
    f.active = true;
    f.resolve = resolve;
  }

  // Writes the current lat/lng into `out`; returns false once the flight has ended.
  function step(dt, out) {
    if (!f.active) return false;
    f.t = Math.min(1, f.t + dt / f.duration);
    const k = f.ease(f.t);
    out.lat = f.fromLat + f.dLat * k;
    out.lng = f.fromLng + f.dLng * k;
    if (f.t >= 1) finish(false);
    return true;
  }

  function finish(interrupted) {
    if (!f.active) return;
    f.active = false;
    const r = f.resolve;
    f.resolve = null;
    if (r) r({ interrupted });
  }

  return { start, step, cancel: () => finish(true), get active() { return f.active; } };
}
