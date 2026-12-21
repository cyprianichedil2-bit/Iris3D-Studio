/**
 * L'objet livré : support, finition et cadre. Toutes les cotes sont en mètres, dos du tirage au mur (z = 0).
 */
import * as THREE from 'three';
import artVertex from '../art/shaders/art.vert.glsl?raw';
import glassFragment from '../art/shaders/glass.frag.glsl?raw';
import { oakTexture } from './textures.js';

/**
 * Finitions. `gap` : écart au mur ; `back` : épaisseur du support ; `clear` : épaisseur d'acrylique devant l'image.
 * Le reste règle la surface dans art.frag.glsl.
 */
const FINISHES = {
  papier: { gap: 0, back: 0.014, clear: 0, edge: 'core', surface: { grain: 1, sheen: 0.03, gloss: 12, black: 0x0c0c0c } },
  dibond: { gap: 0.014, back: 0.003, clear: 0, edge: 'metal', surface: { grain: 0.4, sheen: 0.16, gloss: 22, black: 0x0a0a0b } },
  acrylique: { gap: 0.014, back: 0.003, clear: 0.005, edge: 'metal', surface: { grain: 0, sheen: 0.10, gloss: 40, black: 0x030303 }, reflection: 1.4 },
  bloc: { gap: 0.006, back: 0.002, clear: 0.028, edge: 'core', surface: { grain: 0, sheen: 0.10, gloss: 40, black: 0x020202 }, reflection: 1.8 },
  lightbox: { gap: 0, back: 0.042, clear: 0, edge: 'core', surface: { grain: 0, sheen: 0.02, gloss: 20, black: 0x080808 }, glow: true },
};

const material = (options) => new THREE.MeshStandardMaterial(options);
const EDGES = { core: material({ color: 0x0b0b0c, roughness: 0.55 }), metal: material({ color: 0xc9ccd0, metalness: 1, roughness: 0.28 }) };
const FRAMES = {
  noir: material({ color: 0x080809, roughness: 0.72 }),
  chene: material({ map: oakTexture(), roughness: 0.62 }),
  blanc: material({ color: 0xe9e7e1, roughness: 0.85 }),
  alu: material({ color: 0xbfc3c8, metalness: 1, roughness: 0.36 }),
};
// Chants polis : seule partie en vraie transmission, le devant doit garder toute la netteté de l'image.
const polished = new THREE.MeshPhysicalMaterial({
  color: 0xffffff, roughness: 0.02, transmission: 1, ior: 1.49, thickness: 0.03, attenuationColor: 0xdcefee, attenuationDistance: 0.4, specularIntensity: 1, envMapIntensity: 1.6,
});

/** `size` : { hw, hh, round } en mètres. `uniforms` : ceux de l'œuvre, partagés pour la lampe et le centre. */
export function buildPiece({ hw, hh, round }, finishId, frameId, uniforms) {
  const finish = FINISHES[finishId];
  const group = new THREE.Group();
  const artZ = finish.gap + finish.back;
  group.add(solid(outline(hw, hh, round), finish.gap, artZ - 0.0004, EDGES[finish.edge]));

  if (finish.clear) {
    const face = new THREE.ShaderMaterial({
      vertexShader: artVertex, fragmentShader: glassFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uLight: uniforms.uLight, uCentre: uniforms.uCentre, uScale: uniforms.uScale, uStrength: { value: finish.reflection } },
    });
    const slab = solid(outline(hw, hh, round), artZ + 0.0003, artZ + finish.clear, [face, polished], Math.min(0.0035, finish.clear * 0.3));
    slab.castShadow = false;
    slab.renderOrder = 3;
    group.add(slab);
  }

  if (frameId !== 'aucun') group.add(americanBox(hw, hh, round, artZ + finish.clear, FRAMES[frameId]));

  if (finish.glow) group.add(halo(hw, hh, round));
  return { group, artZ, front: artZ + finish.clear, surface: finish.surface, glow: Boolean(finish.glow) };
}

/** Caisse américaine : l'œuvre flotte dans un cadre fin, sans que rien ne la recouvre. */
function americanBox(hw, hh, round, front, look) {
  const group = new THREE.Group();
  // En rond, un filet très fin : plus large, il évoquerait un hublot.
  const gap = round ? 0.004 : 0.006, lip = round ? 0.004 : hh > 0.35 ? 0.012 : 0.008, depth = Math.max(round ? 0.024 : 0.036, front + 0.006);
  const iw = hw + gap, ih = hh + gap, ow = iw + lip, oh = ih + lip;
  const floor = solid(outline(iw + 0.002, ih + 0.002, round), 0.0005, 0.003, EDGES.core); // fond noir visible dans l'interstice
  group.add(floor);
  if (round) {
    const ring = outline(ow, oh, true);
    ring.holes.push(new THREE.Path().absarc(0, 0, ih, 0, Math.PI * 2));
    group.add(solid(ring, 0, depth, look, 0.0007));
    return group;
  }
  for (let side = 0; side < 4; side++) { // quatre barres à onglet : le fil du bois suit chaque côté
    const [ao, co, ai, ci] = side % 2 ? [oh, ow, ih, iw] : [ow, oh, iw, ih];
    const bar = solid(polygon([[-ao, -co], [ao, -co], [ai, -ci], [-ai, -ci]]), 0, depth, look, 0.0007);
    bar.rotation.z = (side * Math.PI) / 2;
    group.add(bar);
  }
  return group;
}

/** Lueur du caisson lumineux sur le mur. */
function halo(hw, hh, round) {
  const reach = 0.55 * hh + 0.12;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * (hw + reach * 2), 2 * (hh + reach * 2)),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uHalf: { value: new THREE.Vector2(hw, hh) }, uReach: { value: reach }, uRound: { value: round ? 1 : 0 } },
      vertexShader: 'varying vec2 vPos; void main() { vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec2 uHalf; uniform float uReach, uRound; varying vec2 vPos;
        void main() {
          vec2 q = abs(vPos) - uHalf * 0.85;
          float d = uRound > 0.5 ? length(vPos) - uHalf.y * 0.85 : length(max(q, 0.0));
          float fade = exp(-3.0 * max(d, 0.0) / uReach) * smoothstep(2.0, 1.2, d / uReach);
          gl_FragColor = vec4(vec3(1.0, 0.90, 0.78) * 0.45 * fade, 1.0);
        }`,
    }),
  );
  mesh.position.z = 0.0015;
  mesh.name = 'halo';
  return mesh;
}

/** Libère les géométries d'un tirage remplacé ; les matériaux sont partagés et restent en mémoire. */
export function disposeGroup(group) {
  group.removeFromParent();
  group.traverse((o) => o.geometry?.dispose());
}

const polygon = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
const outline = (hw, hh, round) =>
  round ? new THREE.Shape().absarc(0, 0, hh, 0, Math.PI * 2) : polygon([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]);

function solid(shape, from, to, look, bevel = 0) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: to - from - 2 * bevel, curveSegments: 160, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3,
  });
  const mesh = new THREE.Mesh(geometry, look);
  mesh.position.z = from + bevel;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
