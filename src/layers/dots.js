// Land as instanced quads that lie on the surface. Everything per frame happens in the shader:
// the CPU only sets a few uniforms (stage 2: grab reaction, stage 5: morph 0..1).
import {
  Mesh, InstancedBufferGeometry, InstancedBufferAttribute, BufferAttribute,
  ShaderMaterial, Color, Vector2, Vector3, Vector4, NormalBlending
} from 'three';
import { DOTS_VERT, DOTS_FRAG, HIST } from './dots-shaders.js';
import { buildDotGrid } from './dot-grid.js';
import { createDotReaction } from './dot-reaction.js';
import { latLngToVector } from '../geo.js';
import { countryAt } from '../data/country-map.js';

const DEG = Math.PI / 180;
// Corner radius of the dot shape in quad units (0.5 = circle).
const SHAPES = { circle: 0.5, rounded: 0.2, square: 0 };

// morph: shared uniforms { uMorph, uMapA } (same objects in every layer).
export function createDots(config, morph) {
  const uniforms = {
    ...morph,
    uColor: { value: new Color() },
    uLightDir: { value: new Vector3() },
    uShadeMin: { value: 0 },
    uSize: { value: 0.01 },
    uCorner: { value: 0.5 },
    uFade: { value: new Vector3() }, // x: fully hidden at this n·v, y: fully shown
    uLift: { value: 1.002 },
    uGlowColor: { value: new Color() },
    uHighlight: { value: 0 },
    uBright: { value: 1 },
    uGrab: { value: new Vector4() },
    uHist: { value: new Float32Array(HIST) },
    uLiftA: { value: new Vector4() },
    uLiftB: { value: new Vector3() },
    uPoleFade: { value: new Vector2(1.2, 1.4) },
    uMinPx: { value: new Vector2(1, 1) }, // x: min dot size (device px), y: half the viewport height (device px)
    uRegion: { value: new Vector4(0, 0, 1, 0.2) },
    uIgnite: { value: new Vector4() },
    uRegionColor: { value: new Color() },
    uSoft: { value: 0 }
  };
  const material = new ShaderMaterial({
    vertexShader: DOTS_VERT,
    fragmentShader: DOTS_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false, // drawn after the ocean; hidden dots are faded out in the shader
    blending: NormalBlending
  });
  let geometry = new InstancedBufferGeometry();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false; // bounds of the base quad say nothing about the instances
  mesh.renderOrder = 2;

  let mask = null;
  let built = { grid: null, step: 0 };
  let stepScale = 1; // from the quality level
  const info = { count: 0, maskMs: 0, gridMs: 0 };
  const reaction = createDotReaction(uniforms);
  // Country highlight: progress runs 0 -> 1 (light up) or back to 0.
  const region = { progress: 0, target: 0, id: 0 };
  let countries = null;  // country map, once loaded
  let plane = null;      // flat positions of the current grid (lat/lng of every dot)
  let pending = null;    // highlight asked for before the country map arrived

  // scale: step multiplier of the quality level (kept when omitted).
  function applyConfig(cfg, scale = stepScale) {
    const d = cfg.dots;
    stepScale = scale;
    const step = d.step * scale;
    uniforms.uColor.value.set(cfg.palette.land);
    uniforms.uGlowColor.value.set(cfg.palette.glow);
    uniforms.uRegionColor.value.set(cfg.palette.highlight);
    uniforms.uHighlight.value = cfg.reaction.highlight;
    uniforms.uLightDir.value.fromArray(cfg.look.lightDir).normalize();
    uniforms.uShadeMin.value = cfg.look.shadeMin;
    uniforms.uSize.value = step * DEG * d.size;
    uniforms.uCorner.value = SHAPES[d.shape] ?? SHAPES.circle;
    uniforms.uMinPx.value.x = d.minPixels;
    uniforms.uBright.value = d.brightness;
    uniforms.uSoft.value = Math.max(0, Math.min(1, d.soft || 0));
    uniforms.uPoleFade.value.set(cfg.map.poleFade[0] * DEG, cfg.map.poleFade[1] * DEG);
    uniforms.uFade.value.set(d.edgeFade[0], d.edgeFade[1], 0);
    if (!(d.shape in SHAPES)) console.warn(`[globe] dots.shape "${d.shape}" is unknown, using circle.`);
    if (mask && (built.grid !== d.grid || built.step !== step)) rebuild(d.grid, step);
  }

  function rebuild(grid, step) {
    const t0 = performance.now();
    const data = buildDotGrid(mask, grid, step);
    const next = new InstancedBufferGeometry();
    // One quad, corners in -0.5..0.5; the shader places it on the tangent plane.
    next.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    next.setIndex([0, 1, 2, 0, 2, 3]);
    next.setAttribute('aSphere', new InstancedBufferAttribute(data.sphere, 3));
    next.setAttribute('aPlane', new InstancedBufferAttribute(data.plane, 2));
    next.setAttribute('aCountry', new InstancedBufferAttribute(countryIds(data.plane, data.count), 1));
    plane = data.plane;
    next.instanceCount = data.count;
    geometry.dispose();
    geometry = next;
    mesh.geometry = next;
    built = { grid, step };
    info.count = data.count;
    info.gridMs = +(performance.now() - t0).toFixed(1);
  }

  // Called once the mask is loaded (during warm-up, behind the poster).
  function setMask(value, cfg) {
    mask = value;
    info.maskMs = +value.readMs.toFixed(1);
    built = { grid: null, step: 0 };
    applyConfig(cfg);
  }

  // Country number of every dot (0 everywhere until the country map is loaded).
  function countryIds(flat, count) {
    const ids = new Float32Array(count);
    if (countries) for (let i = 0; i < count; i++) ids[i] = countryAt(countries, flat[i * 2 + 1] * 180, flat[i * 2] * 180);
    return ids;
  }

  function setCountryMap(map) {
    countries = map;
    if (plane) {
      const attr = geometry.getAttribute('aCountry');
      attr.array.set(countryIds(plane, info.count));
      attr.needsUpdate = true;
    }
    if (pending) { const p = pending; pending = null; highlightCountry(p.iso, p.origin); }
  }

  // Lights the dots of one country (ISO 3166-1 alpha-2). The wave starts at origin { lat, lng }
  // (e.g. the CMS point), or at the middle of the country's dots. Returns false if unknown.
  function highlightCountry(iso, origin) {
    if (!countries) { pending = { iso, origin }; return true; }
    const id = countries.codes.indexOf(String(iso).toUpperCase()) + 1;
    if (!id) { console.warn(`[globe] highlight: country "${iso}" is not in the country map.`); return false; }
    const o = new Vector3();
    const v = new Vector3();
    let found = 0;
    const ids = geometry.getAttribute('aCountry').array;
    if (origin) latLngToVector(origin.lat, origin.lng, o);
    else {
      for (let i = 0; i < info.count; i++) if (ids[i] === id) { o.add(latLngToVector(plane[i * 2 + 1] * 180, plane[i * 2] * 180, v)); found++; }
      if (!found) { console.warn(`[globe] highlight: country "${iso}" has no land dots at this spacing.`); return false; }
      o.normalize();
    }
    let reach = 0.02; // farthest dot from the origin, rad (normalises the wave)
    for (let i = 0; i < info.count; i++) {
      if (ids[i] !== id) continue;
      reach = Math.max(reach, latLngToVector(plane[i * 2 + 1] * 180, plane[i * 2] * 180, v).angleTo(o));
    }
    uniforms.uRegion.value.set(o.x, o.y, o.z, reach);
    region.id = id;
    region.progress = 0; // a new country always starts dark
    region.target = 1;
    return true;
  }
  function clearHighlight() { pending = null; region.target = 0; }
  function updateRegion(dt, cfg, reduced) {
    const h = cfg.region;
    if (reduced) region.progress = region.target;
    else {
      const step = dt / Math.max(region.target > region.progress ? h.duration : h.fadeOut, 0.01);
      region.progress = region.target > region.progress
        ? Math.min(region.target, region.progress + step)
        : Math.max(region.target, region.progress - step);
    }
    const p = region.progress;
    uniforms.uIgnite.value.set(p, p > 0 ? h.strength : 0, reduced ? 0 : h.twinkle, region.id);
    return p !== region.target;
  }

  function setViewportHeight(px) { uniforms.uMinPx.value.y = px / 2; }

  function dispose() {
    geometry.dispose();
    material.dispose();
    mask = null;
  }

  applyConfig(config);
  return { mesh, info, applyConfig, setMask, updateReaction: reaction.update, setCountryMap, highlightCountry, clearHighlight, updateRegion, setViewportHeight, dispose };
}
