// Outer atmosphere: a camera-facing quad behind the globe with a soft falloff past the silhouette.
import { Mesh, PlaneGeometry, ShaderMaterial, Color, NormalBlending } from 'three';
import { HALO_VERT, HALO_FRAG } from './shaders.js';

export function createAtmosphere(config) {
  const uniforms = {
    uGlow: { value: new Color() },
    uEdge: { value: 1 },
    uWidth: { value: 0.1 },
    uStrength: { value: 0.5 }
  };
  const material = new ShaderMaterial({
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending
  });
  // 2 x 2 quad scaled to the silhouette plus room for the glow.
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);

  let strength = 0.5, fade = 1;
  function applyConfig(cfg) {
    uniforms.uGlow.value.set(cfg.palette.glow);
    uniforms.uWidth.value = cfg.look.haloWidth;
    strength = cfg.look.haloStrength;
    uniforms.uStrength.value = strength * fade;
  }
  // 1 on the globe, fades to 0 as the globe unrolls into the map (the map has its own glow).
  function setFade(value) {
    fade = value;
    uniforms.uStrength.value = strength * fade;
    mesh.visible = fade > 0.001;
  }
  applyConfig(config);

  // edge: silhouette radius on the z = 0 plane, from the camera fit.
  function setEdge(edge, width) {
    const room = 1 + width * 6; // quad reaches 6 glow widths past the silhouette
    uniforms.uEdge.value = 1 / room;
    mesh.scale.set(edge * room, edge * room, 1);
  }

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
  }

  return { mesh, applyConfig, setEdge, setFade, dispose };
}
