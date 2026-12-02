// Ocean surface: sphere on the globe, sheet on the map (see morph-glsl.js). Land is layers/dots.js.
import { Mesh, PlaneGeometry, ShaderMaterial, Color, Vector3 } from 'three';
import { OCEAN_VERT, OCEAN_FRAG } from './shaders.js';

// morph: shared uniforms { uMorph, uMapA }.
export function createGlobe(config, morph) {
  const uniforms = {
    ...morph,
    uOcean: { value: new Color() },
    uGlow: { value: new Color() },
    uLightDir: { value: new Vector3() },
    uShadeMin: { value: 0 },
    uRim: { value: 0 },
    uMapRim: { value: 0.12 },
    uEdgeLine: { value: 1 }
  };
  const material = new ShaderMaterial({ vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, uniforms });
  // Flat grid: x = lam (-PI..PI, relative to the view centre), y = phi (-PI/2..PI/2).
  const mesh = new Mesh(new PlaneGeometry(2 * Math.PI, Math.PI, 160, 80), material);
  mesh.frustumCulled = false;

  function applyConfig(cfg) {
    uniforms.uOcean.value.set(cfg.palette.ocean);
    uniforms.uGlow.value.set(cfg.palette.glow);
    uniforms.uLightDir.value.fromArray(cfg.look.lightDir).normalize();
    uniforms.uShadeMin.value = cfg.look.shadeMin;
    uniforms.uRim.value = cfg.look.rimStrength;
    uniforms.uMapRim.value = cfg.map.rimWidth;
    uniforms.uEdgeLine.value = cfg.map.edgeLine;
  }
  applyConfig(config);

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
  }

  return { mesh, applyConfig, dispose };
}
