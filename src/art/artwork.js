/** L'œuvre : un plan imprimé et son nuage de pigments. Elle ignore le cadre, la finition et la pièce. */
import * as THREE from 'three';
import { buildDust } from './dust.js';
import { buildRelief } from './relief.js';
import artVertex from './shaders/art.vert.glsl?raw';
import artFragment from './shaders/art.frag.glsl?raw';
import dustVertex from './shaders/dust.vert.glsl?raw';
import dustFragment from './shaders/dust.frag.glsl?raw';

const GRAINS = { 1: 90_000, 2: 150_000 }; // par nombre d'iris

export function createArtwork(renderer) {
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const u = (value) => ({ value });
  const uniforms = {
    uColorA: u(blank), uColorB: u(blank), uReliefA: u(blank), uReliefB: u(blank), uNoise: u(noiseTexture()),
    uIrisA: u(new THREE.Vector4()), uIrisB: u(new THREE.Vector4()), uFrayA: u(new THREE.Vector3(0, 0, 1)), uFrayB: u(new THREE.Vector3(0, 0, 1)),
    uPlain: u(0), uDispersion: u(0.6), uRelief: u(0.5), uLit: u(1), uExposure: u(1),
    uLight: u(new THREE.Vector3(0, 1, 1)), uCentre: u(new THREE.Vector3()), uScale: u(1), uMetres: u(1),
    uGrain: u(0), uSheen: u(0), uGloss: u(30), uBacklight: u(0), uBlack: u(new THREE.Color(0)),
    uPixels: u(1000), uTime: u(0), uLift: u(0), uHalfWidth: u(1), uRound: u(0),
  };

  // toneMapped: false : les couleurs de la photo ne passent par aucune courbe.
  const art = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: artVertex, fragmentShader: artFragment, toneMapped: false }));
  const dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms, vertexShader: dustVertex, fragmentShader: dustFragment, toneMapped: false, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  dust.frustumCulled = false;
  dust.renderOrder = 1;
  const group = new THREE.Group().add(art, dust);
  const slots = [null, null, null]; // iris 1, iris 2, photo de duo entière

  return {
    group,
    uniforms,

    /** Installe une photo préparée dans un emplacement. */
    setIris(slot, prepared) {
      slots[slot]?.texture.dispose();
      slots[slot]?.relief.dispose();
      const texture = new THREE.CanvasTexture(prepared.color);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      slots[slot] = { texture, relief: buildRelief(renderer, texture, prepared), swatch: prepared.swatch };
    },

    /** Applique une composition : place les iris, redécoupe le plan, régénère les pigments. */
    setLayout(layout) {
      const { irises, burst, halfWidth, round } = layout;
      ['A', 'B'].forEach((name, i) => {
        const iris = irises[i];
        const source = iris && slots[iris.slot];
        uniforms[`uColor${name}`].value = source?.texture ?? blank;
        uniforms[`uRelief${name}`].value = source?.relief.texture ?? blank;
        uniforms[`uIris${name}`].value.set(iris?.x ?? 0, iris?.y ?? 0, iris?.r ?? 1, source ? 1 : 0);
        // Duo : le bord s'effrite de part et d'autre du contact, pas sur le contact lui-même.
        const pair = irises.length === 2;
        uniforms[`uFray${name}`].value.set(burst.axis + (i ? Math.PI : 0), pair ? 0.85 : 0, pair ? 0.42 : 0.75);
      });
      uniforms.uHalfWidth.value = halfWidth;
      uniforms.uRound.value = round ? 1 : 0;

      art.geometry.dispose();
      art.geometry = round ? new THREE.CircleGeometry(1, 256) : new THREE.PlaneGeometry(halfWidth * 2, 2);

      uniforms.uPlain.value = layout.plain ? 1 : 0;
      dust.visible = !layout.plain;
      if (layout.plain) return; // la photo porte déjà ses propres effets

      const cloud = buildDust(layout, irises.map((iris) => slots[iris.slot].swatch), GRAINS[irises.length]);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.origin, 2)); // three compte les points sur « position »
      geometry.setAttribute('origin', geometry.getAttribute('position'));
      geometry.setAttribute('drift', new THREE.BufferAttribute(cloud.drift, 2));
      geometry.setAttribute('pigment', new THREE.BufferAttribute(cloud.color, 3, true));
      geometry.setAttribute('grain', new THREE.BufferAttribute(cloud.grain, 4));
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2); // three ne sait pas le calculer sur deux axes
      dust.geometry.dispose();
      dust.geometry = geometry;
    },
  };
}

function noiseTexture() {
  const size = 256;
  const texture = new THREE.DataTexture(Uint8Array.from({ length: size * size * 4 }, () => Math.random() * 256), size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
