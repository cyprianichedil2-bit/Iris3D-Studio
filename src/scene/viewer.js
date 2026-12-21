/** Scène Three.js : trois vues sur la même œuvre, éclairage, caméra et rendu à la demande. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createArtwork } from '../art/artwork.js';
import { buildGallery } from './gallery.js';
import { buildPiece, disposeGroup } from './piece.js';

const MAX_TEXTURE = 4096;
const VIEWS = {
  photo: { fov: 26, margin: 1.1, swing: 0, tilt: 0, near: 0.12, far: 1.05 },
  relief: { fov: 26, margin: 1.16, swing: 1.15, tilt: 0.8, near: 0.14, far: 1.6 },
  galerie: { fov: 38, swing: 0.75, tilt: 0.42, near: 0.16, far: 1.15 },
};

export function createViewer(canvas, { motion }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  scene.environment = studioLight(renderer);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.zoomToCursor = true;
  controls.rotateSpeed = 0.6;

  const artwork = createArtwork(renderer);
  const { uniforms } = artwork;
  const gallery = buildGallery();
  const work = new THREE.Group().add(artwork.group); // l'œuvre et son montage, en mètres
  scene.add(work, gallery.group);

  // Spot de galerie, puis un second très large qui débouche les ombres et baigne le bas du mur.
  const spot = new THREE.SpotLight(0xfff0dd, 1, 0, 0.4, 1);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.camera.near = 0.5;
  spot.shadow.camera.far = 9;
  spot.shadow.bias = -0.0002;
  spot.shadow.normalBias = 0.004;
  spot.shadow.radius = 7;
  const wash = new THREE.SpotLight(0xecedf0, 180, 0, 1.15, 1);
  wash.position.set(-1.2, 2.2, 5);
  wash.target.position.set(0, -0.7, 0.2);
  scene.add(spot, spot.target, wash, wash.target);

  // Reçoit l'ombre du cadre sur l'image, que le shader de l'œuvre ne connaît pas.
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.6 }));
  shade.receiveShadow = true;
  shade.renderOrder = 2;
  work.add(shade);

  const state = { view: 'relief', layout: null, print: null, angle: 2.3, spin: false };
  const home = { distance: 1, target: new THREE.Vector3() };
  let piece = null;
  let orbit = null; // séquence vidéo en cours
  let fixed = null; // dimensions imposées pendant un export
  let dirty = true;
  const invalidate = () => { dirty = true; };

  function resize() {
    const w = fixed?.w ?? canvas.clientWidth, h = fixed?.h ?? canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(fixed ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const fov = THREE.MathUtils.degToRad(VIEWS[state.view].fov);
    // En portrait, le champ s'élargit pour que l'œuvre tienne en largeur.
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(fov / 2) / Math.min(1, camera.aspect)));
    camera.updateProjectionMatrix();
    uniforms.uPixels.value = (h * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    invalidate();
  }
  new ResizeObserver(resize).observe(canvas);

  /** Demi-hauteur affichée : échelle réelle dans la galerie, taille constante ailleurs pour garder le même cadrage. */
  const halfHeight = () => (state.view === 'galerie' ? state.print.size / 200 : 0.25);

  /** Cadre la vue courante et règle les limites de la caméra. */
  function frame() {
    const v = VIEWS[state.view];
    const hh = halfHeight(), hw = hh * state.layout.halfWidth;
    // Sans amorti, update() solde l'élan du dernier geste ; sinon il décalerait la nouvelle vue.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    resize();

    const slope = Math.tan(THREE.MathUtils.degToRad(v.fov) / 2);
    let azimuth = 0, elevation = 0;
    if (state.view === 'galerie') {
      // Recul fixe de visiteur : un 20 cm paraît petit, un 100 cm imposant. Le bas de l'image descend sous la plinthe.
      home.distance = 3.9;
      home.target.set(0, -1.82 + home.distance * slope, 0);
      azimuth = -0.12;
    } else {
      home.distance = (Math.max(hh, hw / Math.max(1, camera.aspect)) / slope) * v.margin;
      home.target.set(0, 0, 0);
      if (state.view === 'relief') { azimuth = -0.42; elevation = 0.12; }
    }
    controls.target.copy(home.target);
    camera.position.setFromSphericalCoords(home.distance, Math.PI / 2 - elevation, azimuth).add(home.target);
    camera.near = home.distance * 0.02;
    camera.far = home.distance * 12;
    camera.updateProjectionMatrix();
    controls.enableRotate = v.swing > 0;
    controls.minAzimuthAngle = -v.swing;
    controls.maxAzimuthAngle = v.swing;
    controls.minPolarAngle = Math.PI / 2 - v.tilt;
    controls.maxPolarAngle = Math.PI / 2 + (state.view === 'galerie' ? 0.06 : v.tilt); // jamais sous le sol
    controls.minDistance = home.distance * v.near;
    controls.maxDistance = home.distance * v.far;
    controls.update();
  }

  // Le zoom vise le curseur : on garde l'œuvre dans le champ, et on revient au centre en reculant.
  controls.addEventListener('change', () => {
    const near = 1 - Math.min(1, camera.position.distanceTo(controls.target) / home.distance);
    const hh = halfHeight(), hw = hh * state.layout.halfWidth;
    const clampTo = (value, centre, reach) => THREE.MathUtils.clamp(value, centre - reach, centre + reach);
    const lift = state.view === 'galerie' ? Math.abs(home.target.y) : 0;
    const x = clampTo(controls.target.x, home.target.x, hw * near * 1.4);
    const y = clampTo(controls.target.y, home.target.y, (hh * 1.4 + lift * 1.4) * near);
    const shift = new THREE.Vector3(x, y, 0).sub(controls.target);
    camera.position.add(shift);
    controls.target.add(shift);
    invalidate();
  });

  function placeLight() {
    const hh = halfHeight(), extent = Math.max(hh, hh * state.layout.halfWidth);
    if (state.view === 'galerie') {
      // Le spot coulisse sur son rail, au plafond : l'orientation devient une position gauche-droite.
      spot.position.set(1.7 * Math.cos(state.angle), 1.9, 2.4);
      const throwLength = spot.position.length();
      spot.angle = Math.atan((extent * 1.7 + 0.85) / throwLength);
      spot.intensity = 11 * throwLength * throwLength;
      uniforms.uLight.value.copy(spot.position);
    } else {
      const reach = extent * 2.6;
      uniforms.uLight.value.set(Math.cos(state.angle) * reach, Math.sin(state.angle) * reach, extent * 1.45);
      spot.position.copy(uniforms.uLight.value);
      spot.intensity = 6 * reach * reach;
      spot.angle = 1.2;
    }
    invalidate();
  }

  function rebuild() {
    if (!state.layout || !state.print) return;
    const { view, layout, print } = state;
    if (piece) disposeGroup(piece.group);
    const hh = print.size / 200, hw = hh * layout.halfWidth, zoom = halfHeight() / hh;
    work.scale.setScalar(zoom);
    piece = buildPiece({ hw, hh, round: layout.round }, print.finish, print.frame, uniforms);
    work.add(piece.group);

    const inRoom = view === 'galerie', flat = view === 'photo';
    piece.group.visible = !flat;
    const halo = piece.group.getObjectByName('halo');
    if (halo) halo.visible = inRoom;
    gallery.group.visible = wash.visible = spot.castShadow = inRoom;
    scene.environmentIntensity = inRoom ? 0.16 : 1.3;

    artwork.group.scale.setScalar(hh);
    artwork.group.position.z = piece.artZ;
    shade.visible = inRoom && print.frame !== 'aucun' && !layout.round && !piece.glow;
    shade.scale.set(hw * 2, hh * 2, 1);
    shade.position.z = piece.artZ + 0.0008;

    const { grain, sheen, gloss, black } = piece.surface;
    uniforms.uCentre.value.set(0, 0, piece.artZ * zoom);
    uniforms.uScale.value = halfHeight();
    uniforms.uMetres.value = hh;
    uniforms.uLit.value = flat ? 0 : 1;
    uniforms.uGrain.value = grain;
    uniforms.uSheen.value = sheen;
    uniforms.uGloss.value = gloss;
    uniforms.uBacklight.value = piece.glow ? 1 : 0;
    uniforms.uBlack.value.set(inRoom ? black : 0); // hors galerie, le noir reste absolu
    uniforms.uExposure.value = flat ? 1 : inRoom ? 1.08 : 1.2;
    uniforms.uLift.value = view === 'relief' ? 1 : 0; // les pigments ne flottent que dans l'aperçu 3D
    gallery.setLabel(print.label, hw + (print.frame === 'aucun' ? 0 : 0.02));
    placeLight();
  }

  let last = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!piece) return;
    if (orbit) {
      orbit.start ??= now;
      const t = Math.min(1, (now - orbit.start) / orbit.duration), turn = t * 2 * Math.PI;
      const swing = state.view === 'galerie' ? 0.5 : 0.62;
      camera.position.setFromSphericalCoords(home.distance * (1 - 0.08 * (1 - Math.cos(turn))), Math.PI / 2 - 0.08 - 0.06 * Math.cos(turn), swing * Math.sin(turn)).add(home.target);
      camera.lookAt(home.target);
      state.angle = orbit.angle + turn;
      placeLight();
      orbit.onProgress(t);
      if (t === 1) { const { resolve } = orbit; orbit = null; resolve(); }
    } else {
      controls.update();
      if (state.spin && state.view !== 'photo') { state.angle = (state.angle + dt * 0.45) % (2 * Math.PI); placeLight(); }
    }
    if (motion && state.view === 'relief' && uniforms.uDispersion.value > 0) { uniforms.uTime.value += dt; dirty = true; }
    if (!dirty) return; // rien n'a bougé : la carte graphique se repose
    dirty = false;
    renderer.render(scene, camera);
  });

  canvas.addEventListener('keydown', (e) => {
    const act = {
      ArrowLeft: () => controls.rotateLeft(0.12), ArrowRight: () => controls.rotateLeft(-0.12),
      ArrowUp: () => controls.rotateUp(0.1), ArrowDown: () => controls.rotateUp(-0.1),
      '+': () => controls.dollyIn(0.88), '-': () => controls.dollyOut(0.88), 0: frame,
    }[e.key];
    if (act && !orbit) { e.preventDefault(); act(); invalidate(); }
  });

  return {
    canvas,
    maxTexture: Math.min(MAX_TEXTURE, renderer.capabilities.maxTextureSize),
    get angle() { return state.angle; },

    setIris(slot, prepared) { artwork.setIris(slot, prepared); invalidate(); },

    /** `reframe` : à demander quand le format change, sinon la caméra reste où le client l'a mise. */
    setLayout(layout, reframe) {
      state.layout = layout;
      artwork.setLayout(layout);
      rebuild();
      if (reframe) frame();
    },
    setPrint(print, reframe) {
      state.print = print;
      rebuild();
      if (reframe) frame();
    },
    setView(view) {
      state.view = view;
      rebuild();
      frame();
      if (motion) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
    },

    setRelief(value) { uniforms.uRelief.value = value; invalidate(); },
    setDispersion(value) { uniforms.uDispersion.value = value; invalidate(); },
    setAngle(value) { state.angle = value; placeLight(); },
    setSpin(on) { state.spin = on; },

    /** Rend à `w` × `h` pixels pendant `task`, puis rend sa taille à la page. */
    async withSize(w, h, task) {
      fixed = { w, h };
      resize();
      renderer.render(scene, camera);
      try {
        return await task();
      } finally {
        fixed = null;
        resize();
      }
    },

    /** Balayage de caméra en boucle avec un tour complet de lumière. */
    playOrbit(seconds, onProgress) {
      const position = camera.position.clone(), { angle } = state;
      controls.enabled = false;
      return new Promise((resolve) => { orbit = { duration: seconds * 1000, angle, onProgress, resolve }; }).finally(() => {
        camera.position.copy(position);
        state.angle = angle;
        placeLight();
        controls.enabled = true;
      });
    },
  };
}

/** Environnement de studio : pièce noire et trois boîtes à lumière, reflétées par l'alu et les chants polis. */
function studioLight(renderer) {
  const room = new THREE.Scene();
  const panel = (w, h, power, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(2.5, 6, 7, -6, 1, 3);
  panel(7, 1.2, 9, 1, 6, 2);
  panel(1.5, 5, 3, 6, 0, 1);
  panel(12, 12, 0.10, 0, 0, 8);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  return texture;
}
