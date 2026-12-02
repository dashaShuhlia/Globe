// Default config. Every value marked PLACEHOLDER waits for the designer's spec.
export const DEFAULTS = {
  palette: {
    ocean: '#111833', // PLACEHOLDER
    land: '#3B4C80',  // dot colour, PLACEHOLDER
    glow: '#5B8CFF',  // PLACEHOLDER
    highlight: '#9DB8FF' // lit country dots, PLACEHOLDER
  },
  look: {
    fill: 0.78,          // globe diameter as share of the container's shorter side, PLACEHOLDER
    fov: 30,             // deg, vertical camera field of view
    lightDir: [-0.45, 0.55, 1.0], // view-space light direction, PLACEHOLDER
    shadeMin: 0.55,      // brightness on the unlit side (0..1), PLACEHOLDER
    rimStrength: 0.55,   // inner fresnel glow at the limb (0..1), PLACEHOLDER
    haloStrength: 0.55,  // outer atmosphere opacity (0..1), PLACEHOLDER
    haloWidth: 0.12      // outer atmosphere width in globe radii, PLACEHOLDER
  },
  dots: {
    grid: 'scatter',     // 'scatter' (spiral + small random shift, no moiré; Dasha 2 Dec) | 'rings' (latitude rings) | 'fibonacci'
    step: 0.5,           // deg between neighbouring dots at the high level (Dasha 2 Dec)
    size: 0.45,          // dot diameter as share of the step (Dasha 2 Dec)
    shape: 'circle',     // 'circle' | 'rounded' | 'square', PLACEHOLDER
    minPixels: 1.5,      // smallest dot on screen in device pixels, PLACEHOLDER
    soft: 0.5,           // 0..1: dots smaller than minPixels fade and get a softer edge instead of growing (Dasha 2 Dec)
    brightness: 2.9,     // resting dots: palette.land × this (linear light, lit side) (Dasha 2 Dec)
    edgeFade: [0.0, 0.35] // dots fade from hidden to full between these n·v values (limb → centre), PLACEHOLDER
  },
  // Dots react to a press or drag (not to hover): the whole land rises on grab, dots leave and
  // land in a scattered order, breathe while held and settle softly after release.
  // Reduced motion: no lift.
  reaction: {
    enabled: true,
    height: 0.06,          // lift: globe radii, highest dots (Dasha 2 Dec)
    scatter: 0.25,         // lift: sideways drift as a share of the height (Dasha 2 Dec)
    focus: 0,              // lift: 0 = whole land evenly, 1 = earlier and higher under the finger, PLACEHOLDER
    stagger: 0.2,          // lift: s between the first and the last dot to move (Dasha 2 Dec)
    rise: 0.3,             // lift: s to rise (Dasha 2 Dec)
    settle: 0.6,           // lift: s to settle back after release (Dasha 2 Dec)
    breathe: 0.3,          // lift: dots keep moving while held, share of their height, PLACEHOLDER
    breatheRate: 0.5,      // lift: breathing cycles per second (each dot ±30%), PLACEHOLDER
    highlight: 0.6,        // 0..1, lifted dots blend toward palette.glow (Dasha 2 Dec)
  },
  // Country highlight data (loaded only when map is set): index map PNG + ISO codes (array or JSON URL).
  // assets/countries-1024.png (~20 KB) and assets/country-codes.json, Natural Earth 1:50m.
  countries: { map: null, codes: null },
  // Points: read from a Webflow Collection List (see data/from-dom.js) or given as JSON.
  // source: element or CSS selector of the list, or null to skip the DOM.
  // points: array / { points } / selector of a <script type="application/json">; wins over source.
  data: { source: '[data-globe-points]', points: null },
  // DOM markers ([data-globe-marker="<point id>"] inside the container), placed by the module.
  // fade: n·v range where a marker fades in at the horizon; blur: px while fading;
  // flipZone: px from the right edge (container or map frame) where the label moves to the left.
  markers: { fade: [0.05, 0.3], blur: 4, flipZone: 140 },
  // Side panel with the point's details ([data-globe-panel], outside the container).
  // shift: the globe slides out from under the open panel (screen px are measured), duration in s.
  panel: { root: '[data-globe-panel]', shift: true, duration: 0.6 },
  // Country highlight: the country's dots light up from the origin outwards, then fade edge first.
  region: {
    duration: 0.7,  // s, light-up wave (Dasha 2 Dec)
    fadeOut: 0.45,  // s, going dark (Dasha 2 Dec: a bit faster than the light-up), PLACEHOLDER
    strength: 1,    // 0..1, how far lit dots go toward palette.highlight (Dasha 2 Dec)
    twinkle: 0.3    // 0..1, brief extra brightness as each dot lights (Dasha 2 Dec)
  },
  // Flat map: the globe unrolls along the cut line at its back into a flat 2:1 rectangle with a
  // crisp edge and a glow around it. It stays still; dragging scrolls it endlessly sideways.
  map: {
    duration: 1.4,        // s, unroll / roll up, PLACEHOLDER
    easing: 'easeInOutCubic',
    fill: 0.94,           // map width / height share of the container, PLACEHOLDER
    poleFade: [66, 76],   // deg, dots fade out between these latitudes on the map (the rings spread there), PLACEHOLDER
    rimWidth: 0.08,       // flat rad, glow along the inner edge, PLACEHOLDER
    edgeLine: 0.9,        // 0..1, thin bright line along the edge, PLACEHOLDER
    glowWidth: 0.1,       // flat rad, glow outside the edge, PLACEHOLDER
    maxZoom: 8            // PLACEHOLDER
  },
  // Quality levels. 'auto' guesses from the device, probes a few frames behind the poster,
  // then steps down (never up) if the frame rate stays low.
  quality: {
    level: 'auto',        // 'auto' | 'high' | 'medium' | 'low' | 'poster'
    levels: {
      high:   { stepScale: 1,     maxDpr: 2,   fps: 60 },  // dots.step × stepScale: 0.8° ≈ 18.8k dots
      medium: { stepScale: 1.25,  maxDpr: 1.5, fps: 60 },  // 1.0° ≈ 12k dots
      low:    { stepScale: 1.875, maxDpr: 1,   fps: 30 }   // 1.5° ≈ 5.3k dots, every other frame
    },
    probeFrames: 24,      // frames measured behind the poster (the first 4 are skipped)
    probeBudget: 0.6,     // probe: our draw may take this share of a frame at the level's fps
    posterBelowFps: 24,   // probe on low: draw too slow for this fps -> poster
    downgradeAt: 0.75,    // step down when fps < level fps × this
    watchWindow: 2        // s of continuous drawing per check
  },
  view: { lat: 20, lng: 10 }, // initial view centre, PLACEHOLDER
  rotation: {
    mode: 'north-up',        // 'north-up' | 'hybrid' (rights itself) | 'free' (stays as released)
    autoRotateSpeed: 4,      // deg/s, PLACEHOLDER
    idleResume: 3,           // s before auto-rotate returns, PLACEHOLDER
    maxTilt: 35,             // deg, PLACEHOLDER
    inertiaTau: 0.35         // s, smoothing time constant, PLACEHOLDER
  },
  zoom: { min: 1, max: 2.5, step: 0.25, hintDuration: 1.5 }, // PLACEHOLDER
  flyTo: { duration: 0.9, easing: 'easeInOutCubic' }, // s (Dasha 2 Dec: a bit faster than 1.2); easing: name from anim/easing.js or a function
  keyboard: { speed: 60 },                             // deg/s while an arrow key is held, PLACEHOLDER
  mobile: { activeIdleExit: 4 },                       // s, PLACEHOLDER
  render: {
    dpr: 'auto',        // 'auto' or a number
    maxDpr: 2,
    maxDprSmall: 1.5,   // cap for small or touch screens
    maskSize: 1024      // land mask is read at this width (1024 is enough for steps ≥ 0.6°)
  },
  landMask: null,        // URL of the equirectangular 2:1 land mask
  reducedMotion: 'auto', // 'auto' (follow the OS) | true | false
  forceFallback: false   // show the poster instead of WebGL (testing)
};

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Two levels deep (e.g. quality.levels.low), arrays and values replace.
function mergeSection(def, val) {
  const out = { ...def, ...val };
  for (const k of Object.keys(def)) {
    if (isPlainObject(def[k]) && isPlainObject(val[k])) out[k] = mergeSection(def[k], val[k]);
  }
  return out;
}

// Merge by section; warns about keys the module does not know.
export function mergeConfig(base, user = {}) {
  const out = {};
  for (const key of Object.keys(DEFAULTS)) {
    const def = base[key];
    const val = user[key];
    out[key] = isPlainObject(def) ? mergeSection(def, val || {}) : val !== undefined ? val : def;
  }
  for (const key of Object.keys(user)) {
    if (!(key in DEFAULTS)) console.warn(`[globe] Unknown config key "${key}" ignored.`);
  }
  return out;
}
