// Map glow: soft light just outside the map outline (the map's version of the atmosphere).
import { Mesh, PlaneGeometry, ShaderMaterial, Color, NormalBlending } from 'three';
import { MAP_GLOW_VERT, MAP_GLOW_FRAG } from './shaders.js';

const ROOM = 0.6; // flat rad of glow room around the map

export function createMapGlow(config, morph) {
  const uniforms = {
    ...morph,
    uGlow: { value: new Color() },
    uWidth: { value: 0.1 },
    uStrength: { value: 0.5 }
  };
  const material = new ShaderMaterial({
    vertexShader: MAP_GLOW_VERT,
    fragmentShader: MAP_GLOW_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false, // drawn before the ocean, which covers the inside
    blending: NormalBlending
  });
  const mesh = new Mesh(new PlaneGeometry(2 * Math.PI + 2 * ROOM, Math.PI + 2 * ROOM, 64, 32), material);
  mesh.frustumCulled = false;

  function applyConfig(cfg) {
    uniforms.uGlow.value.set(cfg.palette.glow);
    uniforms.uWidth.value = cfg.map.glowWidth;
    uniforms.uStrength.value = cfg.look.haloStrength;
  }
  applyConfig(config);

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
  }

  return { mesh, applyConfig, dispose };
}
