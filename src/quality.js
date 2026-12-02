// Quality levels: start-up guess from device hints, a short probe behind the poster,
// then a frame-rate watch that only ever steps down (no flapping).
export const LEVELS = ['high', 'medium', 'low', 'poster'];

// GPUs and renderers that we treat as weak from the start.
const WEAK_GPU = /mali-[0-9]{3}\b|mali-t|mali-g(31|51|52|57)\b|adreno \(tm\) [3-5][0-9]{2}|adreno [3-5][0-9]{2}|powervr|swiftshader|llvmpipe|software|microsoft basic/i;

export function gpuName(context) {
  try {
    const ext = context.getExtension('WEBGL_debug_renderer_info');
    return String(context.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : context.RENDERER) || '');
  } catch (e) {
    return '';
  }
}

// Returns { level, reason } before any frame is drawn.
export function guessLevel(context) {
  const nav = navigator;
  const gpu = gpuName(context);
  if (WEAK_GPU.test(gpu)) return { level: 'low', reason: 'weak GPU: ' + gpu };
  if (nav.connection && nav.connection.saveData) return { level: 'low', reason: 'data saver' };
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (coarse) {
    if ((nav.deviceMemory && nav.deviceMemory <= 2) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4)) {
      return { level: 'low', reason: 'touch device, few cores or little memory' };
    }
    return { level: 'medium', reason: 'touch device' };
  }
  return { level: 'high', reason: 'desktop' };
}

export function nextLower(level) {
  return LEVELS[Math.min(LEVELS.indexOf(level) + 1, LEVELS.length - 1)];
}

// Watches the frame rate while the globe draws continuously. update() returns true when the
// measured fps when the last full window was too slow for the level
// (below target × cfg.downgradeAt), otherwise 0.
export function createFpsWatch() {
  let time = 0;
  let frames = 0;
  const reset = () => { time = 0; frames = 0; };

  // drawing: this frame wanted a render (also when the fps cap skipped it).
  function update(dt, drawing, drawn, target, cfg) {
    if (!drawing || dt > 0.25) { reset(); return 0; } // idle, or back from a hidden tab
    time += dt;
    if (drawn) frames++;
    if (time < cfg.watchWindow) return 0;
    const fps = frames / time;
    reset();
    return fps < target * cfg.downgradeAt ? fps : 0;
  }

  return { update, reset };
}
