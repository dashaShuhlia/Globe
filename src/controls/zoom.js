// Zoom: Ctrl/⌘ + wheel (also trackpad pinch in Chrome/Edge/Firefox, which arrives as ctrl+wheel),
// Safari trackpad pinch (gesture events), +/- keys and [data-globe-zoom="in|out"] buttons.
// A plain wheel scrolls the page and shows the DOM hint: the container gets
// data-globe-hint="zoom" for `zoom.hintDuration` s, and data-globe-platform="mac|other" once,
// so CSS picks the Mac or Windows wording. The module writes no text.
const WHEEL_RATE = 0.006;   // zoom change per wheel pixel (log scale)
const WHEEL_CLAMP = 60;     // px, caps one mouse-wheel notch
const ZOOM_TAU = 0.12;      // s, smoothing toward the target
const EPS = 0.0005;

// onAnchor(clientX, clientY): zoom toward this screen point; onAnchor(null): toward the centre.
// getLimits() -> { min, max } of the current view (globe or map).
export function createZoom({ element, getConfig, getLimits, isReduced, isTouchActive, onAnchor, onChange }) {
  const state = { value: 1, target: 1 };
  let hintTimer = 0;
  let gestureStart = 1;
  let enabled = true;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  element.dataset.globePlatform = isMac ? 'mac' : 'other';

  const clamp = (z) => {
    const { min, max } = getLimits();
    return Math.max(min, Math.min(max, z));
  };

  function setTarget(z) {
    state.target = clamp(z);
    if (isReduced()) state.value = state.target;
    syncButtons();
    onChange();
  }

  function syncButtons() {
    const { min, max } = getLimits();
    element.querySelectorAll('[data-globe-zoom]').forEach((btn) => {
      const atLimit = btn.dataset.globeZoom === 'in' ? state.target >= max - EPS : state.target <= min + EPS;
      btn.toggleAttribute('disabled', atLimit);
      btn.setAttribute('aria-disabled', String(atLimit));
    });
  }

  function showHint() {
    if (element.dataset.globeHint !== 'zoom') element.dataset.globeHint = 'zoom';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { delete element.dataset.globeHint; }, getConfig().zoom.hintDuration * 1000);
  }

  function hideHint() {
    clearTimeout(hintTimer);
    delete element.dataset.globeHint;
  }

  function onWheel(e) {
    if (!enabled) return;
    if (!(e.ctrlKey || e.metaKey)) { showHint(); return; } // the page scrolls as usual
    e.preventDefault();
    hideHint();
    onAnchor(e.clientX, e.clientY);
    let dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    dy = Math.max(-WHEEL_CLAMP, Math.min(WHEEL_CLAMP, dy));
    setTarget(state.target * Math.exp(-dy * WHEEL_RATE));
  }

  // Safari gesture events. macOS trackpad: they drive the zoom. iOS: pinch is handled by
  // gestures.js through pointer events, so here we only block page zoom in active mode.
  const isCoarse = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  function onGestureStart(e) {
    if (!enabled) return;
    if (isCoarse()) { if (isTouchActive()) e.preventDefault(); return; }
    e.preventDefault();
    gestureStart = state.target;
    if (typeof e.clientX === 'number') onAnchor(e.clientX, e.clientY);
  }
  function onGestureChange(e) {
    if (!enabled) return;
    if (isCoarse()) { if (isTouchActive()) e.preventDefault(); return; }
    e.preventDefault();
    setTarget(gestureStart * e.scale);
  }

  function onKey(e) {
    if (!enabled || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=') { zoomBy(1); e.preventDefault(); }
    else if (e.key === '-' || e.key === '_') { zoomBy(-1); e.preventDefault(); }
  }

  function onClick(e) {
    const btn = e.target.closest('[data-globe-zoom]');
    if (!btn || !element.contains(btn)) return;
    zoomBy(btn.dataset.globeZoom === 'in' ? 1 : -1);
  }

  function zoomBy(steps) {
    onAnchor(null); // keys and buttons zoom to the centre
    setTarget(state.target + steps * getConfig().zoom.step);
  }

  element.addEventListener('wheel', onWheel, { passive: false });
  element.addEventListener('gesturestart', onGestureStart);
  element.addEventListener('gesturechange', onGestureChange);
  element.addEventListener('keydown', onKey);
  element.addEventListener('click', onClick);
  syncButtons();

  // Returns true while the zoom is still moving toward its target.
  function update(dt) {
    const diff = state.target - state.value;
    if (Math.abs(diff) < EPS) {
      if (diff !== 0) { state.value = state.target; return true; }
      return false;
    }
    state.value += diff * (1 - Math.exp(-dt / ZOOM_TAU));
    return true;
  }

  return {
    state,
    update,
    zoomBy,
    setZoom: setTarget,
    setEnabled(value) { enabled = value; },
    refresh: syncButtons,
    dispose() {
      clearTimeout(hintTimer);
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('gesturestart', onGestureStart);
      element.removeEventListener('gesturechange', onGestureChange);
      element.removeEventListener('keydown', onKey);
      element.removeEventListener('click', onClick);
      delete element.dataset.globeHint;
      delete element.dataset.globePlatform;
    }
  };
}
