/** Micro-relief calculé par le processeur graphique : deux passes par photo, puis une simple lecture de texture. */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import vertexShader from './shaders/fullscreen.vert.glsl?raw';
import heightShader from './shaders/height.frag.glsl?raw';
import slopeShader from './shaders/slope.frag.glsl?raw';

const MAX_SIZE = 2048;

const pass = (fragmentShader, uniforms) =>
  new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false }));

const heightPass = pass(heightShader, { uColor: { value: null }, uLevels: { value: new THREE.Vector2() }, uEyes: { value: [new THREE.Vector4(), new THREE.Vector4()] } });
const slopePass = pass(slopeShader, { uHeight: { value: null }, uTexel: { value: 0 } });

/** Renvoie un WebGLRenderTarget : pentes en rouge et vert, hauteur en bleu, creux en alpha. À libérer par l'appelant. */
export function buildRelief(renderer, texture, { levels, eyes }) {
  const size = Math.min(MAX_SIZE, texture.image.width);
  const options = { type: THREE.HalfFloatType, depthBuffer: false };
  const height = new THREE.WebGLRenderTarget(size, size, options);
  const relief = new THREE.WebGLRenderTarget(size, size, {
    ...options, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });

  heightPass.material.uniforms.uColor.value = texture;
  heightPass.material.uniforms.uLevels.value.set(...levels);
  heightPass.material.uniforms.uEyes.value.forEach((v, i) => v.set(...(eyes[i] ?? eyes[0])));
  slopePass.material.uniforms.uHeight.value = height.texture;
  slopePass.material.uniforms.uTexel.value = 1 / size;

  renderer.setRenderTarget(height);
  heightPass.render(renderer);
  renderer.setRenderTarget(relief);
  slopePass.render(renderer);
  renderer.setRenderTarget(null);
  height.dispose();
  return relief;
}
