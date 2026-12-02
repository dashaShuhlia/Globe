// CPU side of the dot reaction (lift). Per frame it only eases a couple of numbers and sets
// uniforms; all per-dot work happens in the shader. update() returns true while anything still
// moves, so render-on-demand keeps drawing until the dots are back on the surface.
//
// On grab the whole land rises, each dot with its own delay and height, breathes while held
// and settles back softly after release. The press level goes through two smoothing passes
// (an S-curve, no overshoot) and into a short history; every dot reads the history at its
// own delay, so dots leave and land in a scattered order.
import { HIST } from './dots-shaders.js';

const REST = 0.0005;        // below this the lift counts as settled

export function createDotReaction(uniforms) {
  const hist = uniforms.uHist.value; // Float32Array(HIST), [0] = now
  let lift1 = 0, lift = 0, histClock = 0, clock = 0;

  function stop() {
    lift1 = 0; lift = 0;
    hist.fill(0);
    uniforms.uLiftA.value.w = 0;
  }

  function update(dt, grab, cfg, reduced) {
    const r = cfg.reaction;
    const pressing = grab.active && grab.hit;
    if (!r.enabled || reduced) { stop(); return false; } // no floating dots under reduced motion
    if (pressing) setCentre(uniforms.uGrab.value, grab.local); // focus point for the 'focus' option
    const target = pressing ? 1 : 0;
    // Two passes with half the time constant each: a soft S-curve instead of a sharp start.
    const tau = Math.max(0.01, (target > lift ? r.rise : r.settle) / 2);
    const k = 1 - Math.exp(-dt / tau);
    lift1 += (target - lift1) * k;
    lift += (lift1 - lift) * k;
    if (!pressing && lift < REST && lift1 < REST) { lift = 0; lift1 = 0; }

    // History: shift one slot every stagger / (HIST - 1) seconds, slot 0 is always current.
    const interval = Math.max(r.stagger, 0.01) / (HIST - 1);
    histClock += dt;
    let shifts = 0;
    while (histClock >= interval && shifts < HIST) {
      hist.copyWithin(1, 0, HIST - 1);
      histClock -= interval;
      shifts++;
    }
    if (shifts === HIST) histClock = 0;
    hist[0] = lift;

    let active = pressing;
    for (let i = 0; i < HIST && !active; i++) active = hist[i] > REST;
    uniforms.uLiftA.value.set(r.height, r.scatter, r.focus, active ? 1 : 0);
    clock = active ? (clock + dt) % 1000 : 0; // breathing clock runs only while dots are up
    uniforms.uLiftB.value.set(clock, r.breathe, r.breatheRate * 2 * Math.PI);
    if (!active) hist.fill(0);
    return active;
  }


  return { update, stop };
}

// Copies a direction into the xyz of a Vector4 as a unit vector, keeping w.
function setCentre(out, v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  out.x = v.x / len; out.y = v.y / len; out.z = v.z / len;
  return out;
}
