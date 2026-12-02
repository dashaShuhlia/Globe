// Public entry: Globe.create(container, config).
// Scene, atmosphere, land dots, poster fallback, pause logic, rotation controls.
import { DEFAULTS, mergeConfig } from './config.js';
import { createEmitter } from './events.js';
import { hasWebGL2, createRenderer } from './scene/renderer.js';
import { createGlobe } from './scene/globe.js';
import { loadLandMask } from './data/land-mask.js';
import { loadCountryMap } from './data/country-map.js';
import { normalizePoints, tourOrder } from './data/points.js';
import { readPointsFromDom } from './data/from-dom.js';
import { readPointsFromJson } from './data/from-json.js';
import { createDots } from './layers/dots.js';
import { createMarkers } from './layers/markers.js';
import { resolveEasing } from './anim/easing.js';
import { createAtmosphere } from './scene/atmosphere.js';
import { createMapGlow } from './scene/map-glow.js';
import { createMorph } from './morph/morph.js';
import { createTrackball } from './controls/trackball.js';
import { createViewController } from './controls/view-controller.js';
import { createZoom } from './controls/zoom.js';
import { createGestures } from './controls/gestures.js';
import { createKeyboard } from './controls/keyboard.js';
import { guessLevel, gpuName, nextLower, createFpsWatch } from './quality.js';

const FRAMES_BEFORE_REVEAL = 2;

export const version = '0.5.1';
export { DEFAULTS };

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function create(container, userConfig = {}) {
  let config = mergeConfig(DEFAULTS, userConfig);
  const events = createEmitter(container);
  const pauseReasons = new Set();
  const cleanups = [];
  let destroyed = false;
  let core = null;
  let fallbackReason = '';

  const setState = (state) => { container.dataset.globeState = state; };
  setState('loading');

  // Reduced motion: config wins, 'auto' follows the OS setting live.
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const isReduced = () => (config.reducedMotion === 'auto' ? !!(motionQuery && motionQuery.matches) : !!config.reducedMotion);

  // ---- Data layer (works without WebGL too: the DOM list stays the accessible fallback).
  let points = [];
  let tour = [];
  let active = null;

  function loadData(input) {
    let raw = [];
    try {
      if (input != null) raw = readPointsFromJson(input).raw;
      else if (config.data.points != null) raw = readPointsFromJson(config.data.points).raw;
      else if (config.data.source) raw = readPointsFromDom(config.data.source).raw;
    } catch (error) {
      console.error('[globe] data could not be read', error);
    }
    const result = normalizePoints(raw);
    result.errors.forEach((e) => console.warn('[globe] point skipped:', e));
    points = result.points;
    tour = tourOrder(points);
    if (core) core.setPoints(points);
    setActive(null);
    container.dataset.globePoints = String(points.length);
    return { count: points.length, tour: tour.length, skipped: result.errors };
  }

  const markerOf = (point) => container.querySelector(`[data-globe-marker="${CSS.escape(point.id)}"]`);
  function setActive(point) {
    for (const el of active ? [active.el, markerOf(active)] : []) if (el) el.removeAttribute('data-globe-active');
    active = point;
    for (const el of active ? [active.el, markerOf(active)] : []) if (el) el.setAttribute('data-globe-active', '');
  }

  // Same sequence as the stand: the lit country fades out, the globe flies,
  // the new country lights up on arrival. A newer select cancels the older one.
  let selectToken = 0;
  let lit = false;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function selectPoint(point, source) {
    const token = ++selectToken;
    setActive(point);
    openPanel(point); // before the flight: the globe slides aside while it turns
    events.emit('select', { id: point.id, lat: point.lat, lng: point.lng, country: point.country, source });
    if (lit) {
      api.clearHighlight();
      if (!isReduced()) await wait(config.region.fadeOut * 1000);
      if (token !== selectToken) return { interrupted: true };
    }
    const result = await api.flyTo({ lat: point.lat, lng: point.lng });
    if (token !== selectToken) return { interrupted: true };
    if (point.highlight) api.highlightCountry(point.country, { lat: point.lat, lng: point.lng });
    return result;
  }

  // ---- Side panel: shows [data-globe-panel-item="<id>"] of the selected point (Webflow DOM, rich text).
  // The script only toggles attributes: data-globe-panel-state="open" on the panel,
  // data-globe-active on the item, data-globe-panel-open on the container.
  let panelId = null;
  const panelRoot = () => {
    const r = config.panel.root;
    return typeof r === 'string' ? (r ? document.querySelector(r) : null) : r || null;
  };
  // Layout rect without the panel's own CSS transform (so a slide-in animation does not skew it).
  function layoutRect(el) {
    const r = el.getBoundingClientRect();
    const t = getComputedStyle(el).transform;
    if (!t || t === 'none' || typeof DOMMatrixReadOnly === 'undefined') return r;
    const m = new DOMMatrixReadOnly(t);
    return { left: r.left - m.m41, top: r.top - m.m42, right: r.right - m.m41, bottom: r.bottom - m.m42 };
  }
  function fitToPanel() {
    if (!core) return;
    const root = panelRoot();
    if (!panelId || !root || !config.panel.shift) { core.setShift(0, 0); return; }
    const c = container.getBoundingClientRect();
    const r = layoutRect(root);
    let x = 0, y = 0;
    const coverRight = c.right - r.left, coverBottom = c.bottom - r.top;
    if (r.left > c.left + c.width * 0.3 && coverRight > 0 && r.top < c.top + c.height * 0.5) x = -coverRight / 2; // panel on the right
    else if (r.top > c.top + c.height * 0.3 && coverBottom > 0) y = -coverBottom / 2;                          // bottom sheet
    core.setShift(Math.round(x), Math.round(y));
  }
  function openPanel(point) {
    const root = panelRoot();
    if (!root) return false;
    const item = root.querySelector(`[data-globe-panel-item="${CSS.escape(point.id)}"]`);
    root.querySelectorAll('[data-globe-panel-item][data-globe-active]').forEach((el) => el.removeAttribute('data-globe-active'));
    if (!item) { closePanel(false); return false; }
    item.setAttribute('data-globe-active', '');
    root.setAttribute('data-globe-panel-state', 'open');
    container.setAttribute('data-globe-panel-open', '');
    const scroller = root.querySelector('[data-globe-panel-scroll]') || root;
    scroller.scrollTop = 0;
    panelId = point.id;
    fitToPanel();
    events.emit('panelchange', { open: true, id: point.id });
    return true;
  }
  function closePanel(keepView) {
    const root = panelRoot();
    if (root) {
      root.removeAttribute('data-globe-panel-state');
      root.querySelectorAll('[data-globe-panel-item][data-globe-active]').forEach((el) => el.removeAttribute('data-globe-active'));
    }
    container.removeAttribute('data-globe-panel-open');
    const was = panelId;
    panelId = null;
    if (!keepView) fitToPanel();
    if (was) events.emit('panelchange', { open: false, id: was });
  }
  const onDocClick = (e) => {
    const btn = e.target.closest && e.target.closest('[data-globe-panel-close]');
    const root = panelRoot();
    if (btn && root && root.contains(btn)) closePanel(false);
  };
  const onDocKey = (e) => { if (e.key === 'Escape' && panelId) closePanel(false); };
  const onWinResize = () => { if (panelId) fitToPanel(); };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  window.addEventListener('resize', onWinResize);
  cleanups.push(() => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKey);
    window.removeEventListener('resize', onWinResize);
    if (panelId) closePanel(true);
  });

  function step(dir) {
    if (!tour.length) return Promise.resolve({ interrupted: true });
    const i = active ? tour.indexOf(active) : -1;
    const next = i < 0 ? (dir > 0 ? 0 : tour.length - 1) : (i + dir + tour.length) % tour.length;
    return selectPoint(tour[next], 'tour');
  }

  const api = {
    version,
    // Replaces the points: array, { points }, or a JSON <script> selector. Returns { count, tour, skipped }.
    setData(input) { const info = loadData(input); events.emit('data', info); return info; },
    // Normalized points (copies; el/label/card are the DOM elements from Webflow).
    getPoints() { return points.map((p) => ({ ...p })); },
    // Points of the fly-through in Sort order.
    getTour() { return tour.map((p) => p.id); },
    getActive() { return active ? active.id : null; },
    // Flies to a point by id, lights its country if 'highlight' is on, marks its element
    // with data-globe-active. Fires 'select'. -> Promise<{ interrupted }>.
    select(id) {
      const point = points.find((p) => p.id === id);
      if (!point) { console.warn('[globe] select: no point with id', id); return Promise.resolve({ interrupted: true }); }
      return selectPoint(point, 'api');
    },
    // Side panel by point id; close hides it and slides the globe back.
    openPanel(id) { const point = points.find((p) => p.id === id); return point ? openPanel(point) : false; },
    closePanel() { closePanel(false); },
    next() { return step(1); },
    prev() { return step(-1); },
    on: events.on,
    get reducedMotion() { return isReduced(); },
    zoomIn() { if (core) core.zoom.zoomBy(1); },
    zoomOut() { if (core) core.zoom.zoomBy(-1); },
    setZoom(value) { if (core) core.zoom.setZoom(value); },
    // flyTo({ lat, lng }, { duration, easing, zoom }) -> Promise<{ interrupted }>.
    // To fly to a CMS point by id use select(id).
    flyTo(target, options = {}) {
      if (!core) return Promise.resolve({ interrupted: true });
      if (!target || typeof target.lat !== 'number' || typeof target.lng !== 'number') {
        console.warn('[globe] flyTo: only { lat, lng } is supported in stage 1, got', target);
        return Promise.resolve({ interrupted: true });
      }
      return core.flyTo(target, options);
    },
    // 'globe' | 'map' -> Promise<{ view, interrupted }>. Fires 'viewchange' { view } at the start.
    setView(view) { return core ? core.setView(view) : Promise.resolve({ view: 'globe', interrupted: true }); },
    // Lights the land dots of a country (ISO alpha-2), the wave starting at origin { lat, lng }
    // if given. Needs config.countries. One country at a time; a new call replaces the old one.
    highlightCountry(iso, origin) { lit = !!core && core.highlightCountry(iso, origin) !== false; return lit; },
    clearHighlight() { lit = false; if (core) core.clearHighlight(); },
    // Mobile active mode (free rotation + pinch); exits on its own as well.
    setActive(value) { if (core) core.gestures.setActive(!!value); },
    pause() { pauseReasons.add('api'); update(); },
    resume() { pauseReasons.delete('api'); update(); },
    setConfig(partial) {
      config = mergeConfig(config, partial);
      if (core) core.applyConfig();
    },
    capturePoster(type = 'image/webp', quality = 0.9) { return core ? core.capturePoster(type, quality) : null; },
    getStats() { return core ? core.stats : null; },
    // Current view centre and drag state (read-only snapshot).
    getView() { return core ? core.getView() : null; },
    // { level, reason, gpu } of the running globe.
    getQuality() { return core ? { ...core.quality } : { level: 'poster', reason: fallbackReason || 'not running', gpu: '' }; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (core) core.dispose();
      cleanups.forEach((fn) => fn());
      events.clear();
      setActive(null);
      delete container.dataset.globeState;
      delete container.dataset.globePoints;
      delete container.dataset.globeQuality;
    },
    _debug: {
      loseContext() { if (core) core.loseContext(); },
      // Median time of n draws including the GPU (blocks the page for n frames; stand only).
      measureDraw(n = 30) { return core ? core.measureDraw(n) : 0; },
    }
  };

  // Click on a marker selects its point (the marker is a Webflow element, keyboard users have the list).
  const onMarkerClick = (e) => {
    const el = e.target.closest && e.target.closest('[data-globe-marker]');
    if (!el || !container.contains(el)) return;
    const point = points.find((p) => p.id === el.getAttribute('data-globe-marker'));
    if (point) selectPoint(point, 'marker');
  };
  container.addEventListener('click', onMarkerClick);
  cleanups.push(() => container.removeEventListener('click', onMarkerClick));

  const dataInfo = loadData();
  queueMicrotask(() => { if (!destroyed) events.emit('data', dataInfo); });

  function fallback(reason, error) {
    if (destroyed) return;
    if (error) console.error('[globe]', error);
    if (core) { core.dispose(); core = null; }
    // Poster: no positions to give, so the markers stay hidden (the DOM list remains).
    container.querySelectorAll('[data-globe-marker]').forEach((el) => { el.style.display = 'none'; });
    setState('fallback');
    fallbackReason = reason;
    container.dataset.globeQuality = 'poster';
    events.emit('fallback', { reason });
  }

  function update() { if (core) core.setRunning(pauseReasons.size === 0); }

  if (config.forceFallback) { queueMicrotask(() => fallback('forced')); return api; }
  if (config.quality.level === 'poster') { queueMicrotask(() => fallback('quality-poster')); return api; }
  if (!hasWebGL2()) { queueMicrotask(() => fallback('no-webgl2')); return api; }

  try {
    core = createCore();
  } catch (error) {
    queueMicrotask(() => fallback('init-error', error));
    return api;
  }

  // Pause off screen and on a hidden tab.
  const io = new IntersectionObserver((entries) => {
    const visible = entries[entries.length - 1].isIntersecting;
    visible ? pauseReasons.delete('offscreen') : pauseReasons.add('offscreen');
    update();
  }, { rootMargin: '100px' });
  io.observe(container);
  cleanups.push(() => io.disconnect());

  const onVisibility = () => {
    document.hidden ? pauseReasons.add('hidden') : pauseReasons.delete('hidden');
    update();
  };
  document.addEventListener('visibilitychange', onVisibility);
  cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
  onVisibility();

  return api;

  function createCore() {
    const canvas = document.createElement('canvas');
    canvas.className = 'globe-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    // touch-action is managed by controls/gestures.js (pan-y by default, none in active mode).
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.appendChild(canvas);

    const gl = createRenderer(canvas, config);
    // Shared morph uniforms: created before the layers, owned by the morph controller below.
    const morphUniforms = {
      uMorph: { value: 0 },
      uMapA: { value: null }
    };
    const globe = createGlobe(config, morphUniforms);
    const atmosphere = createAtmosphere(config);
    const mapGlow = createMapGlow(config, morphUniforms);
    const dots = createDots(config, morphUniforms);
    atmosphere.mesh.renderOrder = 0;
    mapGlow.mesh.renderOrder = 0;
    globe.mesh.renderOrder = 1;
    globe.mesh.add(dots.mesh); // dots turn with the globe (the ocean ignores the rotation)
    gl.scene.add(atmosphere.mesh, mapGlow.mesh, globe.mesh);

    // Preallocated state: nothing is created inside the frame loop.
    const stats = { fps: 0, frameMs: 0, dpr: 1, rendering: false, dots: 0, maskMs: 0, gridMs: 0, quality: '' };
    let frames = 0, statFrames = 0, statTime = 0, statCpu = 0;
    let running = false, ready = false, revealed = false, rafId = 0, last = 0, dirty = true;

    // Quality level: fixed by config or guessed now, probed behind the poster, watched later.
    const quality = { level: 'high', reason: '', gpu: gpuName(gl.renderer.getContext()) };
    let requestedLevel = null;
    // Probe: behind the poster the browser may not composite the canvas, so frame intervals
    // say nothing. Each probe frame waits for the GPU (1-pixel read) and times the draw itself.
    let probe = null;        // { samples: [] } while measuring
    const probePixel = new Uint8Array(4);
    let sinceDraw = Infinity; // s since the last render, for the fps cap
    const watch = createFpsWatch();
    const levelCfg = () => config.quality.levels[quality.level];
    function setLevel(level, reason) {
      quality.level = level;
      quality.reason = reason;
      stats.quality = level;
      container.dataset.globeQuality = level;
      watch.reset();
      dots.applyConfig(config, levelCfg().stepScale); // rebuilds the grid if the step changed
      syncDotStats();
      resize();
      events.emit('qualitychange', { level, reason });
    }
    function chooseLevel() {
      requestedLevel = config.quality.level;
      if (requestedLevel === 'auto') {
        const guess = guessLevel(gl.renderer.getContext());
        setLevel(guess.level, 'auto: ' + guess.reason);
      } else if (config.quality.levels[requestedLevel]) {
        setLevel(requestedLevel, 'config');
      } else {
        console.warn(`[globe] quality.level "${requestedLevel}" is unknown, using auto.`);
        setLevel(guessLevel(gl.renderer.getContext()).level, 'auto: unknown level in config');
      }
    }
    // Probe result: median draw time against the frame budget of the level.
    function finishProbe() {
      const s = probe.samples.sort((a, b) => a - b);
      const ms = s[s.length >> 1];
      const q = config.quality;
      const fits = (fps) => ms <= (1000 / fps) * q.probeBudget;
      probe.ms = ms;
      if (quality.level === 'low') {
        if (!fits(q.posterBelowFps)) { fallback('slow'); return; }
      } else if (!fits(levelCfg().fps)) {
        setLevel(nextLower(quality.level), `probe: draw ${ms.toFixed(1)} ms`);
        probe = { samples: [] };
        return;
      }
      quality.reason += `, probe: draw ${ms.toFixed(1)} ms`;
      probe = null;
    }
    const markDirty = () => { dirty = true; };

    const trackball = createTrackball({
      target: globe.mesh,
      element: container,
      canvas,
      getView: () => gl.view,
      getMap: () => mapInfo,
      getConfig: () => config,
      isReduced,
      getTouchPolicy: () => gestures.policy(),
      isBlocked: () => gestures.pinching,
      onSettle: (pos) => events.emit('settle', pos),
      onChange: markDirty
    });
    const controller = createViewController({ globe: trackball }, 'globe');
    const zoom = createZoom({
      element: container,
      getConfig: () => config,
      getLimits: () => (trackball.mapMode ? { min: 1, max: config.map.maxZoom } : config.zoom),
      isReduced,
      isTouchActive: () => gestures.active,
      onAnchor: (x, y) => trackball.setAnchor(x, y),
      onChange: markDirty
    });
    const keyboard = createKeyboard({
      element: container,
      trackball,
      getConfig: () => config,
      // Stage 3 selects the focused point; for now the event reports the view centre.
      onSelect: () => events.emit('select', { id: null, ...trackball.position, source: 'keyboard' }),
      onEscape: () => gestures.setActive(false),
      onChange: markDirty
    });
    const gestures = createGestures({
      element: container,
      canvas,
      trackball,
      zoom,
      getConfig: () => config,
      onActiveChange: (active) => events.emit('activechange', { active }),
      onChange: markDirty
    });
    const morph = createMorph({
      trackball,
      zoom,
      getConfig: () => config,
      isReduced,
      onViewChange: (view) => {
        container.dataset.globeView = view;
        events.emit('viewchange', { view });
        zoom.refresh();
        dirty = true;
      }
    });
    // The layers hold the same uniform objects, so the morph controller drives all of them.
    morphUniforms.uMorph = morph.uniforms.uMorph;
    for (const layer of [globe, mapGlow, dots]) {
      const u = layer.mesh.material.uniforms;
      u.uMorph = morph.uniforms.uMorph; u.uMapA = morph.uniforms.uMapA;
    }
    container.dataset.globeView = 'globe';
    // View shift (px): the globe slides out from under the side panel.
    const shift = { fx: 0, fy: 0, tx: 0, ty: 0, t: 1 };
    const shiftEase = resolveEasing('easeInOutCubic');
    function applyShift(x, y) { gl.view.shiftX = x; gl.view.shiftY = y; refit(); dirty = true; }
    function setShift(x, y) {
      if (x === shift.tx && y === shift.ty) return;
      shift.fx = gl.view.shiftX; shift.fy = gl.view.shiftY; shift.tx = x; shift.ty = y;
      shift.t = isReduced() || !(config.panel.duration > 0) ? 1 : 0;
      if (shift.t === 1) applyShift(x, y);
      dirty = true;
    }
    function updateShift(dt) {
      if (shift.t >= 1) return false;
      shift.t = Math.min(1, shift.t + dt / config.panel.duration);
      const e = shiftEase(shift.t);
      applyShift(shift.fx + (shift.tx - shift.fx) * e, shift.fy + (shift.ty - shift.fy) * e);
      return true;
    }
    const markers = createMarkers({
      container,
      camera: gl.camera,
      globeObject: dots.mesh,
      morphUniforms: morph.uniforms,
      getLift: () => dots.mesh.material.uniforms.uLift.value
    });
    markers.setPoints(points);
    // Map numbers for the controls: px per flat radian, visible half-height.
    const mapInfo = { px: 100, halfFlat: 2 };
    function placeMap() {
      const mapZoom = trackball.mapMode ? zoom.state.value : 1;
      const info = morph.placeMap(gl.view, mapZoom, trackball.position.lng);
      mapInfo.px = info.px;
      mapInfo.halfFlat = info.halfFlat;
      atmosphere.setFade(1 - smoothstep(0, 0.35, morph.value));
    }
    // Keyboard zoom needs focus; step 5 completes keyboard support.
    const addedTabIndex = !container.hasAttribute('tabindex');
    if (addedTabIndex) container.tabIndex = 0;

    function resize() {
      const rect = container.getBoundingClientRect();
      markers.resize(rect.width, rect.height);
      gl.setSize(rect.width, rect.height, config, quality.level in config.quality.levels ? levelCfg().maxDpr : 0);
      refit();
      stats.dpr = gl.renderer.getPixelRatio();
      dots.setViewportHeight(rect.height * stats.dpr);
      dirty = true;
      if (ready && !running) render();
    }
    let fittedZoom = 1;
    function refit() {
      fittedZoom = zoom.state.value;
      // On the map (and during the morph) the camera stays at zoom 1; map zoom scales the sheet.
      const camZoom = trackball.mapMode || morph.value > 0 ? 1 : zoom.state.value;
      const edge = gl.fit(config, camZoom);
      atmosphere.setEdge(edge, config.look.haloWidth);
      placeMap();
    }
    chooseLevel(); // needs zoom and the camera fit, so it runs here
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    function render() {
      gl.renderer.render(gl.scene, gl.camera);
      markers.update(config);
    }

    function tick(now) {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const zooming = zoom.update(dt);
      if (zooming || zoom.state.value !== fittedZoom) refit(); // reduced motion jumps in one frame
      // Zoom toward the cursor or pinch centre: keep the anchored point under it.
      const anchored = trackball.followAnchor();
      if (!zooming && !gestures.pinching) trackball.setAnchor(null);
      const keys = keyboard.update(dt);
      const turning = controller.update(dt, keys);
      const morphing = morph.update(dt);
      const shifting = updateShift(dt);
      placeMap(); // centre longitude, pan, zoom and lean of the map (a few numbers)
      // Dot reaction runs after the controls, so it sees this frame's grab state.
      const reacting = dots.updateReaction(dt, trackball.grab, config, isReduced());
      const igniting = dots.updateRegion(dt, config, isReduced());
      const moving = turning || zooming || keys || reacting || igniting || anchored || morphing || shifting;
      // Render on demand: a still globe costs no GPU work. The probe draws every frame.
      const wanted = moving || dirty || !revealed || !!probe;
      stats.rendering = wanted;
      sinceDraw += dt;
      // fps cap of the level (low: 30), with a little slack for timer jitter.
      const drawn = wanted && (!!probe || sinceDraw >= 1 / levelCfg().fps - 0.004);
      if (drawn) {
        const t0 = performance.now();
        render();
        if (probe) {
          const ctx = gl.renderer.getContext();
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, probePixel); // waits for the GPU
          if (frames >= 4) probe.samples.push(performance.now() - t0); // first frames carry compile stalls
        }
        statCpu += performance.now() - t0;
        dirty = false;
        sinceDraw = 0;
      }
      if (probe) {
        if (probe.samples.length >= config.quality.probeFrames - 4) finishProbe();
        if (!core) return; // the probe fell back to the poster
      } else if (revealed && requestedLevel === 'auto' && quality.level !== 'low') {
        const slowFps = watch.update(dt, wanted, drawn, levelCfg().fps, config.quality);
        if (slowFps) setLevel(nextLower(quality.level), `fps watch: ${Math.round(slowFps)} fps`);
      }
      if (drawn) statFrames++;
      statTime += dt;
      if (statTime >= 0.5) {
        stats.fps = Math.round(statFrames / statTime); // frames actually drawn per second (0 when still)
        stats.frameMs = +(statCpu / Math.max(statFrames, 1)).toFixed(2); // CPU time per render call
        statFrames = 0; statTime = 0; statCpu = 0;
      }
      if (++frames >= FRAMES_BEFORE_REVEAL && !probe && !revealed) reveal();
    }

    function reveal() {
      revealed = true;
      setState('ready');
      events.emit('ready', { version, quality: quality.level });
    }

    function setRunning(value) {
      if (!ready || value === running) return;
      running = value;
      if (running) {
        last = performance.now();
        rafId = requestAnimationFrame(tick);
      } else {
        cancelAnimationFrame(rafId);
      }
    }

    function syncDotStats() {
      stats.dots = dots.info.count;
      stats.maskMs = dots.info.maskMs;
      stats.gridMs = dots.info.gridMs;
    }

    // Warm-up: load the mask, build the dots, compile shaders, then start (all behind the poster).
    loadLandMask(config.landMask, config.render.maskSize)
      .then((mask) => {
        if (destroyed || core !== coreApi) return;
        dots.setMask(mask, config);
        syncDotStats();
        // Country map: after the mask, off the critical path; highlights wait for it.
        if (config.countries.map) {
          loadCountryMap(config.countries.map, config.countries.codes)
            .then((map) => { if (!destroyed && core === coreApi) { dots.setCountryMap(map); dirty = true; } })
            .catch((error) => console.error('[globe]', error));
        }
        gl.renderer.compile(gl.scene, gl.camera);
        ready = true;
        // Probe only when auto and on screen; a globe that starts off screen relies on the watch.
        if (requestedLevel === 'auto' && pauseReasons.size === 0) probe = { samples: [] };
        update();
        if (!running) {
          render(); // paused at start: still show one frame
          reveal();
        }
      })
      .catch((error) => fallback('mask-error', error));

    const onLost = (e) => { e.preventDefault(); fallback('context-lost'); };
    canvas.addEventListener('webglcontextlost', onLost);

    const coreApi = {
      stats,
      zoom,
      get gestures() { return gestures; },
      flyTo(target, options) {
        const fly = config.flyTo;
        if (typeof options.zoom === 'number') zoom.setZoom(options.zoom);
        if (isReduced()) {
          trackball.setPosition(target.lat, target.lng); // no long flights under reduced motion
          return Promise.resolve({ interrupted: false });
        }
        return trackball.flyTo(target.lat, target.lng, options.duration ?? fly.duration, options.easing ?? fly.easing);
      },
      setRunning,
      setPoints(list) { markers.setPoints(list); dirty = true; },
      setShift,
      getView() {
        const p = trackball.position;
        return { mode: morph.view, lat: +p.lat.toFixed(2), lng: +p.lng.toFixed(2), zoom: +zoom.state.value.toFixed(3), dragging: trackball.dragging, grab: trackball.grab };
      },
      setView(view) { dirty = true; return morph.setView(view); },
      highlightCountry(iso, origin) {
        if (!config.countries.map) { console.warn('[globe] highlightCountry needs config.countries.map'); return false; }
        dirty = true;
        return dots.highlightCountry(iso, origin);
      },
      clearHighlight() { dots.clearHighlight(); dirty = true; },
      get quality() { return quality; },
      measureDraw(n) {
        const ctx = gl.renderer.getContext();
        const samples = [];
        for (let i = 0; i < n + 3; i++) {
          const t0 = performance.now();
          render();
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, probePixel);
          if (i >= 3) samples.push(performance.now() - t0);
        }
        samples.sort((a, b) => a - b);
        return +samples[samples.length >> 1].toFixed(2);
      },
      applyConfig() {
        if (config.quality.level === 'poster') { fallback('quality-poster'); return; }
        if (config.quality.level !== requestedLevel) chooseLevel();
        globe.applyConfig(config);
        dots.applyConfig(config);
        syncDotStats();
        atmosphere.applyConfig(config);
        mapGlow.applyConfig(config);
        zoom.setZoom(zoom.state.target); // re-clamp to new limits
        resize();
      },
      capturePoster(type, quality) {
        render(); // read back in the same task, so preserveDrawingBuffer is not needed
        return canvas.toDataURL(type, quality);
      },
      loseContext() {
        const ext = gl.renderer.getContext().getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      },
      dispose() {
        cancelAnimationFrame(rafId);
        running = false;
        ro.disconnect();
        controller.dispose();
        zoom.dispose();
        gestures.dispose();
        keyboard.dispose();
        if (addedTabIndex) container.removeAttribute('tabindex');
        canvas.removeEventListener('webglcontextlost', onLost);
        markers.dispose();
        dots.dispose();
        globe.dispose();
        atmosphere.dispose();
        mapGlow.dispose();
        morph.dispose();
        gl.renderer.dispose();
        canvas.remove();
      }
    };
    return coreApi;
  }
}
