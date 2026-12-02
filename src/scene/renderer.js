// WebGL2 renderer, perspective camera that fits the sphere into the container, DPR cap.
import { WebGLRenderer, Scene, PerspectiveCamera } from 'three';

export function hasWebGL2() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
  } catch (e) {
    return false;
  }
}

export function createRenderer(canvas, config) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance' });
  if (!context) throw new Error('WebGL2 context unavailable');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(config.look.fov, 1, 0.1, 100);
  // distance, halfV, aspect and radiusPx are read by the controls (ray tests, drag scale).
  const view = { width: 1, height: 1, edge: 1, distance: 5, halfV: 0.27, aspect: 1, radiusPx: 100, shiftX: 0, shiftY: 0 };

  // levelCap: DPR limit of the current quality level. A number in render.dpr wins (testing).
  function resolveDpr(cfg, width, height, levelCap) {
    if (typeof cfg.render.dpr === 'number') return cfg.render.dpr;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const small = coarse || Math.min(width, height) < 600;
    return Math.min(window.devicePixelRatio || 1, small ? cfg.render.maxDprSmall : cfg.render.maxDpr, levelCap || Infinity);
  }

  // Places the camera so the sphere (radius 1) fills `fill * zoom` of the shorter side.
  function fit(cfg, zoom) {
    const halfV = Math.tan((cfg.look.fov * Math.PI) / 360);
    const halfMin = Math.min(halfV, halfV * camera.aspect);
    const target = halfMin * cfg.look.fill * zoom;
    const distance = 1 / Math.sin(Math.atan(target));
    // View shift (screen px, + = right / down): the camera slides sideways without turning,
    // so the globe and the map move on screen as a whole (used to clear a side panel).
    const worldPerPx = (2 * distance * halfV) / Math.max(view.height, 1);
    camera.position.set(-view.shiftX * worldPerPx, view.shiftY * worldPerPx, distance);
    camera.rotation.set(0, 0, 0);
    camera.near = Math.max(0.01, distance - 1.5);
    camera.far = distance + 3;
    camera.updateProjectionMatrix();
    view.edge = distance / Math.sqrt(distance * distance - 1);
    view.distance = distance;
    view.halfV = halfV;
    view.aspect = camera.aspect;
    view.radiusPx = (view.height / 2) * Math.tan(Math.asin(1 / distance)) / halfV;
    return view.edge;
  }

  function setSize(width, height, cfg, levelCap) {
    view.width = Math.max(1, width);
    view.height = Math.max(1, height);
    renderer.setPixelRatio(resolveDpr(cfg, view.width, view.height, levelCap));
    renderer.setSize(view.width, view.height, false);
    camera.aspect = view.width / view.height;
  }

  return { renderer, scene, camera, view, fit, setSize };
}
