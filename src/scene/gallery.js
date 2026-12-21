/** Salle d'exposition : mur charbon, sol en béton ciré, plinthe, banc et cartel. Cotes réelles, en mètres. */
import * as THREE from 'three';
import { labelTexture, oakTexture, plaster } from './textures.js';

export const HANGING_HEIGHT = 1.5; // centre de l'œuvre au-dessus du sol, usage courant en musée

/** L'origine est le centre de l'œuvre sur le mur : le sol se trouve à y = -HANGING_HEIGHT. */
export function buildGallery() {
  const group = new THREE.Group();
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const floorY = -HANGING_HEIGHT;

  const render = plaster(12, 5, 2.2);
  const wall = add(new THREE.PlaneGeometry(18, 7.5), new THREE.MeshStandardMaterial({
    color: 0x343436, map: render.tone, normalMap: render.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.95, dithering: true,
  }), 0, floorY + 3.75, 0);
  wall.castShadow = false;

  const concrete = plaster(5, 3, 0.8);
  const floor = add(new THREE.PlaneGeometry(18, 10), new THREE.MeshStandardMaterial({
    color: 0x6b6762, map: concrete.tone, normalMap: concrete.normal, normalScale: new THREE.Vector2(0.12, 0.12), roughnessMap: concrete.tone, roughness: 0.55, dithering: true,
  }), 0, floorY, 5);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;

  add(new THREE.BoxGeometry(18, 0.1, 0.016), new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.6 }), 0, floorY + 0.05, 0.008);

  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2a2b, roughness: 0.5 });
  const bench = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.4), new THREE.MeshStandardMaterial({ map: oakTexture(), roughness: 0.6 }));
  seat.position.y = 0.43;
  bench.add(seat);
  for (const x of [-0.6, 0.6]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.34), steel);
    leg.position.set(x, 0.2, 0);
    bench.add(leg);
  }
  bench.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  bench.position.set(1.55, floorY, 0.5);
  group.add(bench);

  const card = add(new THREE.BoxGeometry(0.13, 0.08, 0.004), new THREE.MeshStandardMaterial({ color: 0x8f8f8f, roughness: 0.9 }), 0, 0, 0.003);

  return {
    group,
    /** Met à jour le cartel et le place à droite de l'œuvre. */
    setLabel(lines, hw) {
      card.material.map?.dispose();
      card.material.map = labelTexture(lines);
      card.material.needsUpdate = true;
      card.position.x = hw + 0.24;
      card.position.y = -0.12;
    },
  };
}
