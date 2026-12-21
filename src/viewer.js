/** Scène Three.js : iris en relief, lumière rasante, caméra et limites du mode gratuit. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAP_SIZE } from './pipeline/image.js';
import { buildHeight, buildNormals, downsample } from './pipeline/relief.js';
import { buildBase, buildPrint, buildRoom, disposeGroup, setReflections } from './staging.js';

const MAX_RELIEF = 0.25; // hauteur du relief à 100 %, en rayons d'iris
const GRID = 256; // carte de déplacement, à la densité du maillage
const FOV = 35;

const VIEWS = {
  iris: { target: [0, 0, 0], camera: [0.9, 0.5, 4.2], zoom: [1.5, 8], light: { radius: 2.3, z: 1.0, power: 48 }, fill: 0.7, env: 0.3, background: 0x08090a },
  stage: { target: [0, -0.3, 0], camera: [1.3, 0, 9.7], zoom: [3.5, 13], light: { radius: 5, z: 6.5, power: 360 }, fill: 0.5, env: 0.45, background: 0x1a1c1c },
};

export function createViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping; // conserve la teinte de l'iris
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  setReflections(scene.environment);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;

  const key = new THREE.SpotLight(0xfff4e6, 1, 0, 0.75, 0.9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  const fill = new THREE.DirectionalLight(0xffffff, 1);
  fill.position.set(0.5, 1.5, 6);
  scene.add(key, key.target, fill);

  // Disque en grille polaire : les sommets suivent les fibres de l'iris.
  // Le reflet est teinté par la photo (specularColorMap) : les zones noires ne virent pas au gris.
  const irisMaterial = new THREE.MeshPhysicalMaterial({ roughness: 0.5, specularColor: new THREE.Color(1.6, 1.6, 1.6) });
  const iris = new THREE.Mesh(new THREE.RingGeometry(0, 1, 640, 200), irisMaterial);
  iris.castShadow = iris.receiveShadow = true;
  iris.visible = false;
  // La pupille est un trou : un disque non éclairé reste noir là où un matériau brillant virerait au gris.
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.96, 96), new THREE.MeshBasicMaterial({ color: 0x020202 }));
  pupil.position.z = 0.003;
  iris.add(pupil);

  const room = buildRoom();
  scene.add(room);
  let piece = null;

  const state = { view: 'iris', premium: false, config: null, relief: 0.45, detail: null };
  const light = { mode: 'fixe', angle: Math.PI * 0.75, pointer: new THREE.Vector2(-0.6, 0.6) };
  let orbit = null; // séquence vidéo en cours
  let square = 0; // côté imposé pendant un export, 0 = taille de la page

  function resize() {
    const w = square || canvas.clientWidth, h = square || canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(square ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // En portrait, on élargit le champ pour que l'iris tienne toujours en largeur.
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / Math.min(1, camera.aspect)));
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  function applyLimits() {
    const stage = state.view === 'stage';
    const [near, far] = VIEWS[state.view].zoom;
    const swing = state.premium ? (stage ? 1.2 : Infinity) : 0.4;
    controls.minAzimuthAngle = -swing;
    controls.maxAzimuthAngle = swing;
    const tilt = state.premium ? (stage ? 0.6 : 1.45) : 0.3;
    controls.minPolarAngle = Math.PI / 2 - tilt;
    controls.maxPolarAngle = Math.PI / 2 + (stage ? Math.min(tilt, 0.2) : tilt);
    const home = Math.hypot(...VIEWS[state.view].camera);
    controls.minDistance = state.premium ? near : home * 0.85;
    controls.maxDistance = state.premium ? far : home * 1.15;
  }

  function rebuildPiece() {
    iris.removeFromParent();
    if (piece) disposeGroup(piece);
    piece = state.view === 'stage' ? buildPrint(state.config) : buildBase();
    piece.add(iris);
    piece.visible = Boolean(state.detail);
    scene.add(piece);
  }

  function setView(view) {
    state.view = view;
    const v = VIEWS[view];
    room.visible = view === 'stage';
    scene.background.set(v.background);
    scene.environmentIntensity = v.env;
    fill.intensity = v.fill;
    key.intensity = v.light.power;
    // Sans amorti, update() solde l'élan du dernier geste ; sinon il décalerait la nouvelle vue.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    controls.target.set(...v.target);
    camera.position.set(...v.camera);
    applyLimits();
    rebuildPiece();
    placeLight(1);
  }

  /** `ease` = 1 place la lumière tout de suite, moins l'amène en douceur. */
  function placeLight(ease) {
    const { radius, z } = VIEWS[state.view].light;
    let x = Math.cos(light.angle), y = Math.sin(light.angle), height = z;
    if (light.mode === 'souris' && !orbit) {
      ({ x, y } = light.pointer);
      height = z * (1.8 - 0.8 * Math.min(1, light.pointer.length())); // plus rasante vers les bords
    }
    key.position.lerp(new THREE.Vector3(x * radius, y * radius, height), ease);
  }

  let last = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (orbit) {
      orbit.start ??= now;
      const t = Math.min(1, (now - orbit.start) / orbit.duration);
      const turn = t * 2 * Math.PI;
      camera.position.setFromSphericalCoords(orbit.distance, Math.PI / 2 - 0.12 - 0.12 * Math.cos(turn), 0.7 * Math.sin(turn)).add(controls.target);
      camera.lookAt(controls.target);
      light.angle = orbit.angle + turn;
      orbit.onProgress(t);
      if (t === 1) { const { resolve } = orbit; orbit = null; resolve(); }
    } else {
      if (light.mode === 'animee') light.angle = (light.angle + dt * 0.6) % (2 * Math.PI);
      controls.update();
    }
    placeLight(light.mode === 'souris' ? 0.12 : 1);
    renderer.render(scene, camera);
  });

  canvas.addEventListener('pointermove', (e) => {
    const box = canvas.getBoundingClientRect();
    light.pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
  });
  canvas.addEventListener('keydown', (e) => {
    const act = {
      ArrowLeft: () => controls.rotateLeft(0.15), ArrowRight: () => controls.rotateLeft(-0.15),
      ArrowUp: () => controls.rotateUp(0.12), ArrowDown: () => controls.rotateUp(-0.12),
      '+': () => controls.dollyIn(0.9), '-': () => controls.dollyOut(0.9),
    }[e.key];
    if (act && !orbit) { e.preventDefault(); act(); }
  });

  return {
    canvas,
    light,
    setView,

    /** Nouvelle image : couleur puis relief. */
    setIris({ color, detail }, relief) {
      irisMaterial.map?.dispose();
      irisMaterial.map = new THREE.CanvasTexture(color);
      irisMaterial.map.colorSpace = THREE.SRGBColorSpace;
      irisMaterial.map.anisotropy = 8;
      irisMaterial.specularColorMap = irisMaterial.map;
      state.detail = detail;
      pupil.scale.set(detail.pupilR, detail.pupilR, 1);
      this.setRelief(relief);
      irisMaterial.needsUpdate = true;
      iris.visible = piece.visible = true;
    },

    /** Recalcule heightmap et normales ; appelé aussi quand lissage ou contraste changent. */
    setRelief(options) {
      const height = buildHeight(state.detail, options);
      const half = Uint16Array.from(downsample(height, MAP_SIZE, MAP_SIZE / GRID), THREE.DataUtils.toHalfFloat);
      irisMaterial.displacementMap?.dispose();
      irisMaterial.normalMap?.dispose();
      // Demi-flottants : 256 niveaux feraient des marches visibles en lumière rasante.
      irisMaterial.displacementMap = dataTexture(half, GRID, THREE.RedFormat, THREE.HalfFloatType);
      irisMaterial.normalMap = dataTexture(buildNormals(height, MAP_SIZE, MAX_RELIEF), MAP_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.setIntensity(state.relief);
    },

    /** Intensité 0..1 : simple uniforme, aucun recalcul. */
    setIntensity(value) {
      state.relief = value;
      irisMaterial.displacementScale = value * MAX_RELIEF;
      irisMaterial.normalScale.setScalar(value);
    },

    setPremium(premium) {
      state.premium = premium;
      applyLimits();
    },

    setConfig(config) {
      state.config = config;
      if (state.view === 'stage') rebuildPiece();
    },

    /** Impose un rendu carré de `px` pixels pendant `task`, puis rend sa taille à la page. */
    async withSquare(px, task) {
      square = px;
      resize();
      renderer.render(scene, camera);
      try {
        return await task();
      } finally {
        square = 0;
        resize();
      }
    },

    /** Balayage de caméra en boucle avec un tour complet de lumière. */
    playOrbit(seconds, onProgress) {
      const position = camera.position.clone(), angle = light.angle;
      const distance = Math.hypot(...VIEWS[state.view].camera);
      controls.enabled = false;
      return new Promise((resolve) => { orbit = { duration: seconds * 1000, distance, angle, onProgress, resolve }; }).finally(() => {
        camera.position.copy(position);
        light.angle = angle;
        controls.enabled = true;
      });
    },
  };
}

function dataTexture(data, size, format, type) {
  const texture = new THREE.DataTexture(data, size, size, format, type);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.flipY = true; // même sens que la texture couleur issue d'un canvas
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
