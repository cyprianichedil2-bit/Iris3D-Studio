/**
 * Objets autour de l'iris : support, cadre, verre ou bloc acrylique, mur et console.
 * Unité : 1 = rayon de l'iris. À l'échelle 1, un tirage « 30 cm » fait environ 2 unités de large.
 */
import * as THREE from 'three';

const HALF = { carre: 1.16, rond: 1.03 }; // demi-largeur du support
const BORDER = 0.15; // largeur de la moulure
const BACK = -0.06;
const FRONT = 0.3; // la moulure et le verre passent devant le relief maximal
const COVER = 0.255;

const wood = woodTexture();
const FRAMES = {
  noir: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.42 }),
  bois: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.55 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xc4c8cc, metalness: 1, roughness: 0.3 }),
};
const plateMaterial = new THREE.MeshLambertMaterial({ color: 0x050505 }); // sans reflet : le noir reste noir
// Corps noir en mélange additif : seuls les reflets s'ajoutent à l'image, sans le coût d'une vraie transmission.
const reflective = (roughness, ior) => new THREE.MeshPhysicalMaterial({
  color: 0x000000, roughness, ior, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const glassFace = reflective(0.08, 1.75);
const acrylicFace = reflective(0.01, 2.2);
const glassEdge = new THREE.MeshStandardMaterial({ color: 0x9fd0bd, roughness: 0.1, transparent: true, opacity: 0.5 });
const acrylicEdge = new THREE.MeshStandardMaterial({ color: 0xe6f1f6, roughness: 0.05, transparent: true, opacity: 0.25, depthWrite: false });

/** Les vitres réfléchissent le studio plus fort que le reste de la scène, qui est volontairement sombre. */
export function setReflections(envMap) {
  for (const face of [glassFace, acrylicFace]) Object.assign(face, { envMap, envMapIntensity: 0.5 });
}

/** Support seul, pour la vue « Iris 3D ». */
export function buildBase() {
  return new THREE.Group().add(solid(outline('rond', 1.0), -0.06, -0.01, plateMaterial));
}

/** Tirage complet selon la configuration { shape, size, frame, finish }. */
export function buildPrint({ shape, size, frame, finish }) {
  const group = new THREE.Group();
  const half = HALF[shape];
  group.add(solid(outline(shape, half), BACK, -0.01, plateMaterial));

  if (frame !== 'aucun') {
    if (shape === 'rond') {
      const ring = outline('rond', half + BORDER);
      ring.holes.push(new THREE.Path().absarc(0, 0, half, 0, Math.PI * 2));
      group.add(solid(ring, BACK, FRONT, FRAMES[frame], true));
    } else {
      // Quatre barres à onglet : le fil du bois suit chaque côté.
      const o = half + BORDER;
      const bar = new THREE.Shape([[-o, -o], [o, -o], [half, -half], [-half, -half]].map(([x, y]) => new THREE.Vector2(x, y)));
      for (let side = 0; side < 4; side++) {
        const mesh = solid(bar, BACK, FRONT, FRAMES[frame], true);
        mesh.rotation.z = (side * Math.PI) / 2;
        group.add(mesh);
      }
    }
  }

  if (finish === 'verre') group.add(cover(solid(outline(shape, half), COVER, COVER + 0.025, [glassFace, glassEdge])));
  if (finish === 'acrylique') group.add(cover(solid(outline(shape, half), -0.005, COVER, [acrylicFace, acrylicEdge])));

  group.scale.setScalar(size / 30);
  return group;
}

/** Mur et console : ils donnent l'échelle du tirage. */
export function buildRoom() {
  const room = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 50), new THREE.MeshStandardMaterial({ color: 0x3d4345, roughness: 0.95 }));
  wall.position.z = -0.17;
  const consoleWood = new THREE.MeshStandardMaterial({ map: wood, color: 0x7d746c, roughness: 0.6 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(9, 0.22, 2.4), consoleWood);
  top.position.set(0, -2.8, 1.05);
  const body = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.3, 2.1), consoleWood);
  body.position.set(0, -3.58, 1.0);
  room.add(wall, top, body);
  for (const mesh of room.children) mesh.receiveShadow = mesh.castShadow = true;
  return room;
}

/** Libère les géométries d'un groupe remplacé ; les matériaux sont partagés et restent en mémoire. */
export function disposeGroup(group) {
  group.removeFromParent();
  group.traverse((o) => o.geometry?.dispose());
}

function outline(shape, half) {
  if (shape === 'rond') return new THREE.Shape().absarc(0, 0, half, 0, Math.PI * 2);
  return new THREE.Shape([[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => new THREE.Vector2(x, y)));
}

function solid(shape, from, to, material, bevel = false) {
  const b = bevel ? 0.018 : 0;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: to - from - 2 * b, curveSegments: 96, bevelEnabled: bevel, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 3,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = from + b;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function cover(mesh) {
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return mesh;
}

function woodTexture() {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#85613f';
  ctx.fillRect(0, 0, n, n);
  // Veines horizontales ; les sinus ont un nombre entier de périodes pour que la texture se répète sans couture.
  for (let k = 0; k < 420; k++) {
    const y0 = Math.random() * n, phase = Math.random() * 6.28, amp = 2 + Math.random() * 5;
    ctx.strokeStyle = Math.random() < 0.6 ? `rgb(62 36 16 / ${0.08 + Math.random() * 0.22})` : `rgb(206 158 104 / ${0.06 + Math.random() * 0.16})`;
    ctx.lineWidth = 0.5 + Math.random() * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= n; x += 16) ctx.lineTo(x, y0 + amp * Math.sin((x / n) * 2 * Math.PI + phase));
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.35, 0.9);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
