// Switches the active controller by view mode. Stage 1 has only 'globe' (trackball);
// stage 5 adds 'map' (pan + zoom on the flat projection) behind the same interface:
// { update(dt, held) -> moving, setEnabled(bool), dispose() }.
export function createViewController(controllers, initialMode = 'globe') {
  let mode = initialMode;
  return {
    get mode() { return mode; },
    get active() { return controllers[mode]; },
    setMode(next) {
      if (!controllers[next] || next === mode) return false;
      controllers[mode].setEnabled(false);
      mode = next;
      controllers[mode].setEnabled(true);
      return true;
    },
    update(dt, held) { return controllers[mode].update(dt, held); },
    dispose() { Object.values(controllers).forEach((c) => c.dispose()); }
  };
}
