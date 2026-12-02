// Mobile gesture model.
//  Default ('idle'): touch-action pan-y; horizontal swipe rotates (trackball, horizontal lock),
//    vertical swipe and page pinch belong to the browser.
//  Active: a tap on the globe turns it on. touch-action none, free rotation and two-finger pinch zoom.
//    Exit: tap outside the container, a [data-globe-done] button, page scroll, or idle timeout.
// State for CSS: container[data-globe-touch="idle|active"] (set on touch devices only).
const TAP_SLOP = 8;     // px
const TAP_TIME = 300;   // ms

export function createGestures({ element, canvas, trackball, zoom, getConfig, onActiveChange, onChange }) {
  const coarseQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
  const touches = new Map(); // pointerId -> { x, y } while active
  const tap = { id: -1, x: 0, y: 0, t: 0 };
  const pinch = { on: false, startDist: 1, startZoom: 1 };
  let active = false;
  let idleTimer = 0;
  let enabled = true;

  function setTouchAction() {
    canvas.style.touchAction = active ? 'none' : 'pan-y pinch-zoom';
  }

  function markTouchDevice() {
    if (!element.dataset.globeTouch) element.dataset.globeTouch = active ? 'active' : 'idle';
  }
  if (coarseQuery && coarseQuery.matches) markTouchDevice();

  function armIdleTimer() {
    clearTimeout(idleTimer);
    const s = getConfig().mobile.activeIdleExit;
    if (active && s > 0) idleTimer = setTimeout(() => setActive(false), s * 1000);
  }

  function setActive(value) {
    if (active === value) return;
    active = value;
    element.dataset.globeTouch = active ? 'active' : 'idle';
    setTouchAction();
    if (!active) { endPinch(); touches.clear(); clearTimeout(idleTimer); }
    else armIdleTimer();
    onActiveChange(active);
    onChange();
  }

  const distance = () => {
    const [a, b] = touches.values();
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };

  const centre = () => {
    const [a, b] = touches.values();
    return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  };

  function endPinch() { pinch.on = false; }

  // ---------- events on the container ----------
  function onDown(e) {
    if (!enabled || e.pointerType !== 'touch') return;
    markTouchDevice();
    if (e.target === canvas) { tap.id = e.pointerId; tap.x = e.clientX; tap.y = e.clientY; tap.t = e.timeStamp; }
    if (!active) return;
    armIdleTimer();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      trackball.cancelDrag();
      pinch.on = true;
      pinch.startDist = distance();
      pinch.startZoom = zoom.state.target;
      trackball.setAnchor(...centre());
    }
  }

  function onMove(e) {
    if (e.pointerType !== 'touch') return;
    if (e.pointerId === tap.id && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) tap.id = -1;
    const t = touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX; t.y = e.clientY;
    armIdleTimer();
    if (pinch.on && touches.size >= 2) {
      zoom.setZoom(pinch.startZoom * (distance() / pinch.startDist));
      trackball.setAnchor(...centre(), true); // same surface point follows the pinch centre
    }
  }

  function onUp(e) {
    if (e.pointerType !== 'touch') return;
    const isTap = e.type === 'pointerup' && e.pointerId === tap.id && e.timeStamp - tap.t < TAP_TIME;
    if (e.pointerId === tap.id) tap.id = -1;
    touches.delete(e.pointerId);
    if (touches.size < 2) endPinch();
    if (isTap && !active && enabled) setActive(true);
  }

  // ---------- exits ----------
  function onDocDown(e) {
    if (active && !element.contains(e.target)) setActive(false);
  }
  function onClick(e) {
    const done = e.target.closest('[data-globe-done]');
    if (done && element.contains(done)) setActive(false);
  }
  function onScroll() {
    if (active) setActive(false); // the page can only scroll from outside the globe in active mode
  }

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onUp);
  element.addEventListener('click', onClick);
  document.addEventListener('pointerdown', onDocDown, true);
  window.addEventListener('scroll', onScroll, { passive: true });
  setTouchAction();

  return {
    get active() { return active; },
    get pinching() { return pinch.on; },
    policy: () => (active ? 'free' : 'horizontal'),
    setActive,
    setEnabled(value) { enabled = value; if (!value) setActive(false); },
    dispose() {
      clearTimeout(idleTimer);
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
      element.removeEventListener('click', onClick);
      document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('scroll', onScroll);
      delete element.dataset.globeTouch;
    }
  };
}
