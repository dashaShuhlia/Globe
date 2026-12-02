// Keyboard on the focused container: arrows rotate while held, Enter selects, Escape leaves
// the mobile active mode. +/- zoom lives in zoom.js.
const KEYS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0] };

export function createKeyboard({ element, trackball, getConfig, onSelect, onEscape, onChange }) {
  const held = new Set();
  let enabled = true;

  function onKeyDown(e) {
    if (!enabled || e.altKey || e.ctrlKey || e.metaKey || e.target !== element) return;
    if (KEYS[e.key]) {
      held.add(e.key);
      e.preventDefault(); // no page scroll while the globe has focus
      onChange();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onSelect();
    } else if (e.key === 'Escape') {
      onEscape();
    }
  }
  function onKeyUp(e) { held.delete(e.key); }
  function onBlur() { held.clear(); }

  element.addEventListener('keydown', onKeyDown);
  element.addEventListener('keyup', onKeyUp);
  element.addEventListener('blur', onBlur);

  // Arrow up shows more of the north: the view centre moves north (lat grows).
  function update(dt) {
    if (held.size === 0) return false;
    let lat = 0, lng = 0;
    held.forEach((k) => { lat += KEYS[k][0]; lng += KEYS[k][1]; });
    const speed = getConfig().keyboard.speed * dt;
    trackball.rotateBy(lat * speed, lng * speed);
    return true;
  }

  return {
    update,
    setEnabled(value) { enabled = value; if (!value) held.clear(); },
    dispose() {
      element.removeEventListener('keydown', onKeyDown);
      element.removeEventListener('keyup', onKeyUp);
      element.removeEventListener('blur', onBlur);
    }
  };
}
