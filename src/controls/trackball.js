// Globe rotation: orientation is a quaternion; two drag models.
//  'north-up': drag changes view longitude and tilt (no roll), tilt has a rubber-band limit.
//  'hybrid':   drag is a free trackball (with roll); after release the globe rights itself north-up.
//  'free':     drag is a free trackball (with roll); the globe stays as released and auto-rotates
//              around its own (tilted) axis. Fly-to, keys and the map straighten it smoothly.
// Inertia uses exponential decay; auto-rotate fades back in after idle time.
// Exposes `grab` (pointer hit on the sphere, in globe space) for the stage 2 dot reaction.
// Zoom anchor: while zooming, the surface point under the cursor or pinch centre stays under it.
// Map mode (setMapMode): the same input scrolls the flat map. Horizontal = view longitude
// (endless, the map wraps like the turning globe), vertical = pan, clamped to the map edges.
// The map stays still unless dragged (no auto-scroll).
// getMap() -> { px: screen px per flat radian, halfFlat: visible half-height in flat rad }.
// Touch: getTouchPolicy() says 'horizontal' (default mobile mode: horizontal swipe rotates,
// vertical scrolls the page, decided after an 8 px threshold) or 'free' (mobile active mode).
import { Quaternion, Vector3 } from 'three';
import { viewQuaternion } from '../geo.js';
import { createFlight } from '../anim/fly-to.js';

const DEG = Math.PI / 180;
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);
const RUBBER = 0.3;
const DIRECTION_THRESHOLD = 8; // px before a touch drag picks horizontal or vertical          // drag resistance beyond the tilt limit
const STALE_MOVE_MS = 80;    // release this long after the last move = no throw
const REST_SPEED = 0.5;      // deg/s, below this the globe counts as settled
const RIGHTING_TAU = 0.25;   // s, hybrid: how fast the globe rights itself
const STRAIGHTEN_TAU = 0.15; // s, free: roll/tilt left over when north-up control takes over
const IDENTITY = new Quaternion();
const AUTO_FADE_TAU = 0.8;   // s, auto-rotate fade in
const TILT_RETURN_TAU = 1.5; // s, tilt eases back to the configured view while auto-rotating

export function createTrackball({ target, element, canvas, getView, getMap, getConfig, isReduced, getTouchPolicy, isBlocked, onSettle, onChange }) {
  // north-up parameters (used whenever the globe is not in free-trackball state)
  const pos = { lat: getConfig().view.lat, lng: getConfig().view.lng };
  const vel = { lat: 0, lng: 0 };             // deg/s
  const omega = new Vector3();                // rad/s, free-trackball angular velocity (world space)
  const qTarget = new Quaternion();
  const qTmpA = new Quaternion();
  const qTmpB = new Quaternion();
  const qInv = new Quaternion();
  const vTmp = new Vector3();
  const axis = new Vector3();
  const rayDir = new Vector3();
  const rayOrigin = new Vector3();
  const hitW = new Vector3();
  const anchor = { on: false, x: 0, y: 0, local: new Vector3() };

  const pointer = { id: -1, x: 0, y: 0, t: 0, vx: 0, vy: 0, startX: 0, startY: 0, lockH: false, decided: true }; // px, px/s
  // local: hit in globe space (moves with the surface); world: hit in view space (stays under the pointer).
  const grab = { active: false, hit: false, local: new Vector3(), world: new Vector3(), speed: 0 };
  // Map mode state: pan (flat rad, + moves the map up), its velocity, flight scratch, anchor.
  let mapOn = false;
  const map = { pan: 0, vel: 0 };
  const mapFly = { lat: 0, lng: 0 };
  const mapAnchor = { on: false, x: 0, y: 0, lng: 0, lat: 0 };
  let free = false;          // hybrid / free: quaternion is the source of truth while true
  // Straightening: when north-up control takes over from a free orientation, the difference
  // (world-space offset, orientation = offset × north-up) eases to nothing instead of jumping.
  const straighten = { on: false, q: new Quaternion() };
  let idleTime = Infinity;   // s since the last interaction ended (auto-rotate runs from the start)
  let autoWeight = 1;        // 0..1
  let settled = true;
  let enabled = true;
  const flight = createFlight();

  // ---------- helpers ----------
  function maxTilt() { return getConfig().rotation.maxTilt; }
  function clampTilt(lat) { const m = maxTilt(); return Math.max(-m, Math.min(m, lat)); }

  function applyParams() {
    viewQuaternion(pos.lat, pos.lng, target.quaternion, qTmpA, qTmpB, AXIS_X, AXIS_Y);
    if (straighten.on) target.quaternion.premultiply(straighten.q);
  }
  function isFreeMode() { const m = getConfig().rotation.mode; return m === 'hybrid' || m === 'free'; }

  // Lat/lng of the point currently facing the camera.
  function readParams(q, out) {
    qInv.copy(q).invert();
    vTmp.copy(FORWARD).applyQuaternion(qInv);
    out.lat = Math.asin(Math.max(-1, Math.min(1, vTmp.y))) / DEG;
    out.lng = Math.atan2(-vTmp.z, vTmp.x) / DEG;
    return out;
  }

  // Screen point -> hit on the unit sphere in world space (analytic ray/sphere test).
  function rayHit(clientX, clientY, out) {
    const v = getView();
    const rect = element.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const worldPerPx = (2 * v.distance * v.halfV) / Math.max(v.height, 1);
    rayOrigin.set(-v.shiftX * worldPerPx, v.shiftY * worldPerPx, v.distance); // camera, incl. view shift
    rayDir.set(nx * v.halfV * v.aspect, ny * v.halfV, -1).normalize();
    const b = rayOrigin.dot(rayDir);
    const disc = b * b - (rayOrigin.lengthSq() - 1);
    if (disc < 0) return false;
    out.copy(rayDir).multiplyScalar(-b - Math.sqrt(disc)).add(rayOrigin);
    return true;
  }

  // Pointer position -> grab point in world and globe space.
  function updateGrabHit(clientX, clientY) {
    if (mapOn) { grab.hit = true; return; } // the map fills the view: every press counts
    grab.hit = rayHit(clientX, clientY, grab.world);
    if (!grab.hit) return;
    grab.local.copy(grab.world);
    qInv.copy(target.quaternion).invert();
    grab.local.applyQuaternion(qInv);
  }

  // Switches from the free quaternion to north-up parameters (used by flyTo and keys).
  function toParams() {
    if (!free) return;
    readParams(target.quaternion, pos);
    pos.lat = clampTilt(pos.lat);
    omega.set(0, 0, 0);
    free = false;
    // Keep the current orientation for now; update() eases the difference away.
    viewQuaternion(pos.lat, pos.lng, qTarget, qTmpA, qTmpB, AXIS_X, AXIS_Y);
    straighten.q.copy(target.quaternion).multiply(qTarget.invert());
    straighten.on = !isReduced();
    applyParams();
  }

  function interact() {
    idleTime = 0;
    autoWeight = 0;
    settled = false;
  }

  // ---------- pointer input ----------
  function onDown(e) {
    if (!enabled || pointer.id !== -1 || e.target !== canvas || isBlocked()) return;
    if (e.button !== undefined && e.button !== 0) return;
    flight.cancel(); // grabbing interrupts a flight
    pointer.id = e.pointerId;
    pointer.x = pointer.startX = e.clientX;
    pointer.y = pointer.startY = e.clientY;
    pointer.t = e.timeStamp;
    pointer.vx = 0; pointer.vy = 0;
    pointer.lockH = e.pointerType === 'touch' && getTouchPolicy() === 'horizontal';
    pointer.decided = e.pointerType !== 'touch';
    vel.lat = 0; vel.lng = 0; omega.set(0, 0, 0);
    map.vel = 0;
    if (isFreeMode() && !pointer.lockH && !mapOn && !free) {
      free = true;
      straighten.on = false; // the current orientation (with any leftover) becomes the free one
    }
    grab.active = true;
    grab.speed = 0;
    updateGrabHit(e.clientX, e.clientY);
    element.dataset.globeDragging = 'true';
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    interact();
    onChange();
  }

  function onMove(e) {
    if (e.pointerId !== pointer.id) return;
    if (!pointer.decided) {
      const tx = e.clientX - pointer.startX, ty = e.clientY - pointer.startY;
      if (Math.abs(tx) < DIRECTION_THRESHOLD && Math.abs(ty) < DIRECTION_THRESHOLD) return;
      if (pointer.lockH && Math.abs(ty) > Math.abs(tx)) { endDrag(false); return; } // page scrolls
      pointer.decided = true;
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = e.timeStamp;
      return;
    }
    const dx = e.clientX - pointer.x;
    const dy = pointer.lockH ? 0 : e.clientY - pointer.y;
    const dt = Math.max((e.timeStamp - pointer.t) / 1000, 1 / 240);
    pointer.vx = pointer.vx * 0.6 + (dx / dt) * 0.4;
    pointer.vy = pointer.vy * 0.6 + (dy / dt) * 0.4;
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = e.timeStamp;
    rotateByPixels(dx, dy);
    grab.speed = Math.hypot(pointer.vx, pointer.vy);
    updateGrabHit(e.clientX, e.clientY);
    interact();
    onChange();
  }

  function onUp(e) {
    if (e.pointerId !== pointer.id) return;
    const stale = e.timeStamp - pointer.t > STALE_MOVE_MS;
    endDrag(e.type === 'pointerup' && !stale && pointer.decided);
  }

  // Ends the current drag; withThrow = keep the release velocity as inertia.
  function endDrag(withThrow) {
    if (pointer.id === -1) return;
    const keep = withThrow && !isReduced();
    const vx = keep ? pointer.vx : 0;
    const vy = keep && !pointer.lockH ? pointer.vy : 0;
    const r = getView().radiusPx;
    if (mapOn) {
      const px = getMap().px;
      vel.lng = (-vx / px) / DEG;
      map.vel = -vy / px;
    } else if (free) {
      // angular velocity from the throw: axis (vy, vx, 0), rate = speed / radius
      omega.set(vy, vx, 0).divideScalar(r);
    } else {
      vel.lng = (-vx / r) / DEG;
      vel.lat = (vy / r) / DEG;
    }
    try { canvas.releasePointerCapture(pointer.id); } catch (err) { /* already released */ }
    pointer.id = -1;
    grab.speed = keep ? Math.hypot(vx, vy) : 0; // throw speed, read by the dot ripple
    grab.active = false;
    delete element.dataset.globeDragging;
    interact();
    onChange();
  }

  // Surface under the pointer follows it: angle = pixels / globe radius in pixels.
  function rotateByPixels(dx, dy) {
    if (mapOn) { mapDrag(dx, dy); return; }
    const r = getView().radiusPx;
    if (free) {
      const len = Math.hypot(dx, dy);
      if (len === 0) return;
      axis.set(dy / len, dx / len, 0);
      qTmpA.setFromAxisAngle(axis, len / r);
      target.quaternion.premultiply(qTmpA);
      return;
    }
    pos.lng -= (dx / r) / DEG;
    let dLat = (dy / r) / DEG;
    const m = maxTilt();
    if ((pos.lat >= m && dLat > 0) || (pos.lat <= -m && dLat < 0)) dLat *= RUBBER;
    pos.lat += dLat;
    applyParams();
  }

  // ---------- map mode ----------
  // Pan limit: the map edge may not come further in than the container edge.
  function panLimit() { return Math.max(0, Math.PI / 2 - getMap().halfFlat); }
  function clampPan(v) { const l = panLimit(); return Math.max(-l, Math.min(l, v)); }
  // Latitude under a screen y offset (px from the centre, down = +).
  function mapLatAt(oy) { return -oy / getMap().px - map.pan; }

  function mapDrag(dx, dy) {
    const m = getMap();
    pos.lng -= (dx / m.px) / DEG; // content follows the pointer
    let dPan = -dy / m.px;
    const l = panLimit();
    if ((map.pan >= l && dPan > 0) || (map.pan <= -l && dPan < 0)) dPan *= RUBBER;
    map.pan += dPan;
    pos.lng = ((pos.lng + 540) % 360) - 180;
    applyParams();
  }

  function updateMap(dt, cfg, reduced, dragging) {
    const decay = Math.exp(-dt / cfg.rotation.inertiaTau);
    let moving = dragging;
    if (flight.active && !dragging) {
      flight.step(dt, mapFly);
      pos.lng = ((mapFly.lng + 540) % 360) - 180;
      map.pan = clampPan(-mapFly.lat * DEG);
      idleTime = 0; settled = false; moving = true;
    } else if (!dragging) {
      if (Math.abs(vel.lng) > REST_SPEED || Math.abs(map.vel) > REST_SPEED * DEG) {
        pos.lng += vel.lng * dt;
        map.pan += map.vel * dt;
        vel.lng *= decay; map.vel *= decay;
        moving = true;
      } else { vel.lng = 0; map.vel = 0; }
      const c = clampPan(map.pan);
      if (c !== map.pan) {
        map.pan = reduced ? c : map.pan + (c - map.pan) * (1 - Math.exp(-dt / 0.15));
        if (Math.abs(c - map.pan) < 1e-4) map.pan = c;
        map.vel = 0; moving = true;
      }
      if (!moving) idleTime += dt;
    }
    pos.lat = 0;
    pos.lng = ((pos.lng + 540) % 360) - 180;
    applyParams();
    return moving;
  }

  function setMapAnchor(clientX, clientY, keepPoint) {
    if (clientX == null) { mapAnchor.on = false; return; }
    if (keepPoint && mapAnchor.on) { mapAnchor.x = clientX; mapAnchor.y = clientY; return; }
    if (pointer.id !== -1) { mapAnchor.on = false; return; }
    flight.cancel();
    vel.lng = 0; map.vel = 0;
    const rect = element.getBoundingClientRect();
    const m = getMap();
    const v = getView();
    const ox = clientX - rect.left - rect.width / 2 - v.shiftX, oy = clientY - rect.top - rect.height / 2 - v.shiftY;
    mapAnchor.lat = mapLatAt(oy);
    mapAnchor.lng = pos.lng * DEG + ox / m.px;
    mapAnchor.x = clientX; mapAnchor.y = clientY;
    mapAnchor.on = true;
    interact();
  }

  // After the map scale changed: scroll so the anchored map point is back under the screen point.
  function followMapAnchor() {
    if (!mapAnchor.on || pointer.id !== -1) return false;
    const rect = element.getBoundingClientRect();
    const m = getMap();
    const v = getView();
    const ox = mapAnchor.x - rect.left - rect.width / 2 - v.shiftX, oy = mapAnchor.y - rect.top - rect.height / 2 - v.shiftY;
    const pan = clampPan(-oy / m.px - mapAnchor.lat);
    const lng = (mapAnchor.lng - ox / m.px) / DEG;
    const moved = Math.abs(pan - map.pan) > 1e-6 || Math.abs(((lng - pos.lng + 540) % 360) - 180) > 1e-4;
    map.pan = pan;
    pos.lng = ((lng + 540) % 360) - 180;
    applyParams();
    return moved;
  }

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onUp);

  // ---------- zoom anchor ----------
  // Pins the surface point under (clientX, clientY); null releases it.
  // keepPoint: only move the screen position (pinch centre panning keeps the same point).
  function setAnchor(clientX, clientY, keepPoint = false) {
    if (mapOn) { setMapAnchor(clientX, clientY, keepPoint); return; }
    if (clientX == null) { anchor.on = false; return; }
    if (keepPoint && anchor.on) { anchor.x = clientX; anchor.y = clientY; return; }
    if (pointer.id !== -1 || !rayHit(clientX, clientY, hitW)) { anchor.on = false; return; } // off the disc: zoom to centre
    flight.cancel();
    vel.lat = 0; vel.lng = 0; omega.set(0, 0, 0);
    anchor.local.copy(hitW).applyQuaternion(qInv.copy(target.quaternion).invert());
    anchor.x = clientX; anchor.y = clientY;
    anchor.on = true;
    interact();
  }

  // After the camera moved: turn the globe so the anchored point is back under the screen point.
  // North-up drops the roll of that turn, so it takes two passes to settle. Returns true if it turned.
  function followAnchor() {
    if (mapOn) return followMapAnchor();
    if (!anchor.on || pointer.id !== -1) return false;
    let turned = false;
    for (let i = 0; i < 2; i++) {
      if (!rayHit(anchor.x, anchor.y, hitW)) return turned;
      vTmp.copy(anchor.local).applyQuaternion(target.quaternion);
      if (vTmp.angleTo(hitW) < 1e-5) return turned;
      qTmpA.setFromUnitVectors(vTmp, hitW.normalize());
      target.quaternion.premultiply(qTmpA);
      if (!free) {
        readParams(target.quaternion, pos);
        pos.lat = clampTilt(pos.lat);
        applyParams();
      }
      turned = true;
    }
    return turned;
  }

  // ---------- per-frame update; returns true while anything moves ----------
  // held: another input (arrow keys) is steering this frame; counts as a drag.
  function update(dt, held = false) {
    const cfg = getConfig();
    const reduced = isReduced();
    const dragging = pointer.id !== -1 || held;
    if (mapOn) {
      const m = updateMap(dt, cfg, reduced, dragging);
      if (!dragging && !m && !settled) { settled = true; onSettle({ lat: -map.pan / DEG, lng: pos.lng }); }
      if (!dragging && m && idleTime < cfg.rotation.idleResume) settled = false;
      return m;
    }
    const decay = Math.exp(-dt / cfg.rotation.inertiaTau);
    let moving = dragging;
    if (straighten.on) {
      straighten.q.slerp(IDENTITY, reduced ? 1 : 1 - Math.exp(-dt / STRAIGHTEN_TAU));
      if (straighten.q.angleTo(IDENTITY) < 0.0005) straighten.on = false;
      if (!free) applyParams();
      moving = true;
    }

    if (flight.active && !dragging) {
      flight.step(dt, pos);
      pos.lat = clampTilt(pos.lat);
      pos.lng = ((pos.lng + 540) % 360) - 180;
      applyParams();
      idleTime = 0;
      settled = false;
      moving = true;
    } else if (free && !dragging) {
      // inertia of the free spin, then right the globe
      const speed = omega.length();
      if (speed > REST_SPEED * DEG) {
        qTmpA.setFromAxisAngle(axis.copy(omega).divideScalar(speed), speed * dt);
        target.quaternion.premultiply(qTmpA);
        omega.multiplyScalar(decay);
        moving = true;
      } else if (cfg.rotation.mode === 'free') {
        // stays as released; after idle it turns around its own axis like a planet
        omega.set(0, 0, 0);
        if (!moving) idleTime += dt;
        if (!reduced && cfg.rotation.autoRotateSpeed > 0 && idleTime >= cfg.rotation.idleResume) {
          autoWeight += (1 - autoWeight) * (1 - Math.exp(-dt / AUTO_FADE_TAU));
          qTmpA.setFromAxisAngle(AXIS_Y, cfg.rotation.autoRotateSpeed * autoWeight * dt * DEG);
          target.quaternion.multiply(qTmpA); // local Y = the globe's own polar axis
          moving = true;
        }
      } else {
        omega.set(0, 0, 0);
        readParams(target.quaternion, pos);
        pos.lat = clampTilt(pos.lat);
        viewQuaternion(pos.lat, pos.lng, qTarget, qTmpA, qTmpB, AXIS_X, AXIS_Y);
        const angle = target.quaternion.angleTo(qTarget);
        if (reduced || angle < 0.0005) {
          free = false;
          applyParams();
        } else {
          target.quaternion.slerp(qTarget, 1 - Math.exp(-dt / RIGHTING_TAU));
        }
        moving = true;
      }
    } else if (!free && !dragging) {
      // north-up inertia
      if (Math.abs(vel.lng) > REST_SPEED || Math.abs(vel.lat) > REST_SPEED) {
        pos.lng += vel.lng * dt;
        pos.lat += vel.lat * dt;
        vel.lng *= decay;
        vel.lat *= decay;
        moving = true;
      } else {
        vel.lng = 0; vel.lat = 0;
      }
      // tilt limit springs back
      const clamped = clampTilt(pos.lat);
      if (clamped !== pos.lat) {
        if (reduced) pos.lat = clamped;
        else pos.lat += (clamped - pos.lat) * (1 - Math.exp(-dt / 0.15));
        if (Math.abs(clamped - pos.lat) < 0.01) pos.lat = clamped;
        vel.lat = 0;
        moving = true;
      }
      // auto-rotate after idle
      if (!moving) idleTime += dt;
      if (!reduced && cfg.rotation.autoRotateSpeed > 0 && idleTime >= cfg.rotation.idleResume) {
        autoWeight += (1 - autoWeight) * (1 - Math.exp(-dt / AUTO_FADE_TAU));
        pos.lng -= cfg.rotation.autoRotateSpeed * autoWeight * dt;
        pos.lat += (clampTilt(cfg.view.lat) - pos.lat) * (1 - Math.exp(-dt / TILT_RETURN_TAU)) * autoWeight;
        moving = true;
      }
      pos.lng = ((pos.lng + 540) % 360) - 180;
      applyParams();
    }

    if (!dragging && !moving && !settled) {
      settled = true;
      onSettle({ lat: pos.lat, lng: pos.lng });
    }
    if (!dragging && moving && idleTime < cfg.rotation.idleResume) settled = false;
    return moving;
  }

  applyParams();

  return {
    grab,
    get position() { return free ? readParams(target.quaternion, { lat: 0, lng: 0 }) : { lat: pos.lat, lng: pos.lng }; },
    get dragging() { return pointer.id !== -1; },
    cancelDrag() { endDrag(false); },
    setAnchor,
    followAnchor,
    get anchored() { return mapOn ? mapAnchor.on : anchor.on; },
    // Map mode on/off. The globe must be north-up at lat 0 while the map is shown.
    setMapMode(on) {
      if (on === mapOn) return;
      flight.cancel();
      toParams();
      straighten.on = false; // the map needs the exact north-up orientation (the align flight did it)
      mapOn = on;
      anchor.on = false; mapAnchor.on = false;
      vel.lat = 0; vel.lng = 0; map.vel = 0; omega.set(0, 0, 0);
      if (on) { pos.lat = 0; applyParams(); }
    },
    get mapMode() { return mapOn; },
    get mapPan() { return map.pan; },
    set mapPan(v) { map.pan = v; },
    update,
    setEnabled(value) { enabled = value; },
    // Animated move to (lat, lng). Resolves { interrupted } when it ends.
    flyTo(lat, lng, duration, easing) {
      return new Promise((resolve) => {
        toParams();
        vel.lat = 0; vel.lng = 0; map.vel = 0;
        interact();
        if (mapOn) {
          mapFly.lat = -map.pan / DEG; mapFly.lng = pos.lng;
          flight.start(mapFly, { lat, lng }, duration, easing, resolve);
        } else flight.start(pos, { lat: clampTilt(lat), lng }, duration, easing, resolve);
        onChange();
      });
    },
    // Rotate by degrees in north-up terms (keyboard).
    rotateBy(dLat, dLng) {
      flight.cancel();
      toParams();
      vel.lat = 0; vel.lng = 0;
      if (mapOn) map.pan = clampPan(map.pan - dLat * DEG);
      else pos.lat = clampTilt(pos.lat + dLat);
      pos.lng = ((pos.lng + dLng + 540) % 360) - 180;
      applyParams();
      interact();
    },
    // Jump to a view (reduced motion flyTo, setView later).
    setPosition(lat, lng) {
      flight.cancel();
      free = false;
      straighten.on = false;
      if (mapOn) { map.pan = clampPan(-lat * DEG); pos.lat = 0; } else pos.lat = clampTilt(lat);
      pos.lng = ((lng + 540) % 360) - 180;
      vel.lat = 0; vel.lng = 0; omega.set(0, 0, 0);
      applyParams();
      interact();
      onChange();
    },
    dispose() {
      flight.cancel();
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
    }
  };
}
