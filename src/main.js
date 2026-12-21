/** État de l'application et branchement du configurateur. */
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import { composeLayout, wholeLayout } from './art/layout.js';
import { dimensions, FINISHES, FORMATS, formatPrice, FRAMES, quote, SIZES } from './catalog.js';
import { BADGE, download, exportPng, exportVideo, videoType } from './export.js';
import { detectIris, detectPair, loadBitmap, prepareIris, prepareWhole } from './iris/photo.js';
import { createViewer } from './scene/viewer.js';

const DEMOS = { azur: 'Azur', ambre: 'Ambre', emeraude: 'Émeraude' };
const VIEWS = { photo: 'Fidélité photo', relief: 'Aperçu 3D interactif', galerie: 'Mise en scène galerie' };
const CHOICES = { 0: 'Iris 1', 1: 'Iris 2', duo: 'Duo diagonal', photo: 'Photo duo' };
const WHOLE = 2; // emplacement de la photo de duo gardée telle quelle
const demoUrl = (name) => `${import.meta.env.BASE_URL}demo/${name}`;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const photos = [null, null]; // { bitmap, framing, example }
const config = { choice: 'duo', format: 'carre', size: 50, finish: 'acrylique', frame: 'aucun' };
const dispersion = { solo: 0, duo: 65 }; // réglage mémorisé pour chaque type de composition
const cart = [];
let whole = null; // { aspect, reach } de la photo de duo, si elle existe
let pairOnly = false; // le sélecteur de fichier a été ouvert pour une photo de duo
let editing = 0; // photo visée par l'import et le recadrage
let viewer;
let busy = false;

/* ---------- Petits outils d'interface ---------- */

let statusTimer;
function say(message, keep = false) {
  $('status').textContent = message;
  clearTimeout(statusTimer);
  if (message && !keep) statusTimer = setTimeout(() => say(''), 5000);
}

/** Remplit un <fieldset> de boutons radio. `render(clé)` renvoie le contenu visible d'une option. */
function radios(id, keys, value, render, onChange) {
  for (const key of keys) {
    const input = el('input', { type: 'radio', name: id, value: key, checked: String(key) === String(value) });
    $(id).append(el('label', {}, input, el('span', { className: 'option' }, ...[render(key)].flat())));
  }
  $(id).addEventListener('change', (e) => onChange(e.target.value));
}
const mark = (id, value) => { $(id).querySelector(`[value="${value}"]`).checked = true; };

function showValue(input) {
  input.parentElement.querySelector('output').textContent = `${Number(input.value).toLocaleString('fr-FR')} ${input.dataset.unit}`;
}
const setRange = (id, value) => { $(id).value = value; showValue($(id)); };

/** Exécute une tâche longue : une seule à la fois, erreurs affichées à l'utilisateur. */
async function run(message, task) {
  if (busy) return;
  busy = true;
  say(message, true);
  await new Promise((resolve) => setTimeout(resolve, 30)); // laisse le message s'afficher avant un calcul bloquant
  try {
    say((await task()) ?? '');
  } catch (error) {
    console.error(error);
    say(error.message);
  } finally {
    busy = false;
  }
}

/* ---------- Composition ---------- */

const isDuo = () => config.choice === 'duo';
const slots = () => (isDuo() ? [0, 1] : [Number(config.choice)]);

/** `reframe` : la caméra revient à son cadrage, utile quand la forme de l'œuvre change. */
function compose(reframe) {
  viewer.setLayout(config.choice === 'photo' ? wholeLayout(config.format, WHOLE, whole) : composeLayout(config.format, slots()), reframe);
}

function updatePrint() {
  viewer.setPrint({
    size: config.size,
    finish: config.finish,
    frame: config.frame,
    label: [isDuo() ? 'Duo, iris 1 et 2' : CHOICES[config.choice], FINISHES[config.finish].label, dimensions(config.format, config.size), config.frame === 'aucun' ? '' : FRAMES[config.frame].label],
  });
  renderQuote();
}

function applyDispersion() {
  const value = dispersion[isDuo() ? 'duo' : 'solo'];
  setRange('dispersion', value);
  viewer.setDispersion(value / 100);
  $('dispersion').disabled = config.choice === 'photo'; // la photo entière porte déjà ses effets
}

/** Met à jour un iris (relief, vignettes) sans recomposer l'œuvre. */
function refreshIris(slot) {
  const { bitmap, framing } = photos[slot];
  const prepared = prepareIris(bitmap, framing, viewer.maxTexture);
  viewer.setIris(slot, prepared);
  drawThumbs(slot, prepared.color);
}

function drawThumbs(slot, image) {
  for (const canvas of document.querySelectorAll(`[data-slot="${slot}"]`)) {
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, 128, 128);
  }
}

/* ---------- Photos et recadrage ---------- */

async function install(slot, source, example) {
  const bitmap = await loadBitmap(source);
  place(slot, bitmap, detectIris(bitmap), example);
  return photos[slot].framing.found;
}

function place(slot, bitmap, framing, example) {
  const old = photos[slot]?.bitmap;
  photos[slot] = { bitmap, framing, example };
  if (old && !photos.some((p) => p?.bitmap === old)) old.close(); // une photo de duo sert aux deux iris
  refreshIris(slot);
}

function choose(choice) {
  config.choice = choice;
  mark('choice', choice);
  applyDispersion();
}

/** Une photo, deux iris : on la garde entière, et on range chaque iris à part pour pouvoir recomposer le duo. */
function installPair(bitmap, eyes) {
  const prepared = prepareWhole(bitmap, eyes, viewer.maxTexture);
  viewer.setIris(WHOLE, prepared);
  drawThumbs(WHOLE, prepared.color);
  whole = { aspect: prepared.aspect, reach: prepared.reach };
  $('choice').querySelector('[value=photo]').parentElement.hidden = false;
  eyes?.forEach((framing, slot) => place(slot, bitmap, framing, false));
  config.format = prepared.aspect > 1.2 ? 'rectangle' : 'carre';
  mark('format', config.format);
  renderSizes();
  choose('photo');
  compose(true);
  updatePrint();
  if (eyes) edit(0);
  return eyes
    ? 'Deux iris trouvés. « Photo duo » garde votre image, « Duo diagonal » la recompose.'
    : 'Photo gardée telle quelle. Les deux iris n’ont pas pu être séparés pour le duo diagonal.';
}

/** Une photo remplace l'iris en cours (ou le premier exemple d'un duo) ; deux photos forment un duo. */
const importFiles = (files, asPair = false) => run('Analyse de l’iris…', async () => {
  const second = files[1];
  if (!second) {
    const bitmap = await loadBitmap(files[0]);
    const eyes = detectPair(bitmap);
    if (eyes || asPair) return installPair(bitmap, eyes);
    bitmap.close();
    if (config.choice === 'photo') choose('duo');
  }
  let targets = [editing];
  if (second) targets = [0, 1];
  else if (isDuo()) targets = [photos.findIndex((p) => p.example)].map((slot) => (slot < 0 ? editing : slot));
  let missed = null;
  for (const [i, slot] of targets.entries()) if (!(await install(slot, files[i], false))) missed ??= { slot, name: files[i].name };
  if (second) choose('duo');
  compose();
  updatePrint();
  edit(missed?.slot ?? targets[0]);
  if (missed) {
    $('framing').open = true;
    return `Pupille non détectée sur ${missed.name} : cliquez sur son centre dans le recadrage.`;
  }
  return second ? 'Iris 1 et 2 importés.' : `${CHOICES[targets[0]]} importé.`;
});

function edit(slot) {
  editing = slot;
  mark('editing', slot);
  const { bitmap, framing } = photos[slot];
  const side = Math.min(bitmap.width, bitmap.height);
  setRange('pupil', (framing.pupil / side) * 100);
  setRange('iris', (framing.iris / side) * 100);
  drawFraming();
}

function drawFraming() {
  const { bitmap, framing } = photos[editing];
  const canvas = $('crop'), scale = 640 / bitmap.width;
  canvas.width = 640;
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const [color, width] of [['#000', 6], ['#fff', 2.5]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const r of [framing.pupil, framing.iris]) {
      ctx.beginPath();
      ctx.arc(framing.x * scale, framing.y * scale, r * scale, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
}

const recrop = () => run('Recadrage…', () => { refreshIris(editing); compose(); edit(editing); });

const loadExample = (name) => run('Chargement…', async () => {
  await install(editing, demoUrl(`${name}.webp`), true);
  compose();
  edit(editing);
});

function setupPhotos() {
  radios('choice', ['0', '1', 'duo', 'photo'], config.choice, (key) => {
    const thumbs = ({ duo: [1, 0], photo: [WHOLE] }[key] ?? [key]).map((slot) => {
      const canvas = el('canvas');
      canvas.dataset.slot = slot;
      return canvas;
    });
    return [el('span', { className: { duo: 'thumb pair', photo: 'thumb whole' }[key] ?? 'thumb' }, ...thumbs), CHOICES[key]];
  }, (value) => {
    config.choice = value;
    applyDispersion();
    compose();
    updatePrint();
    if (value in photos) edit(Number(value));
  });
  $('choice').querySelector('[value=photo]').parentElement.hidden = true; // visible une fois la photo importée
  radios('editing', [0, 1], 0, (key) => CHOICES[key], (value) => edit(Number(value)));

  for (const [name, label] of Object.entries(DEMOS)) {
    const thumb = el('img', { src: demoUrl(`${name}-mini.webp`), alt: '' });
    $('demos').append(el('button', { type: 'button', onclick: () => loadExample(name) }, thumb, label));
  }

  for (const [id, asPair] of [['pick', false], ['pick-pair', true]]) {
    $(id).addEventListener('click', () => {
      pairOnly = asPair;
      $('file').multiple = !asPair;
      $('file').click();
    });
  }
  $('file').addEventListener('change', () => {
    const files = [...$('file').files];
    $('file').value = ''; // permet de rechoisir le même fichier
    if (files.length) importFiles(files, pairOnly);
  });
  addEventListener('dragover', (e) => { e.preventDefault(); $('viewer').classList.add('dropping'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('viewer').classList.remove('dropping'); });
  addEventListener('drop', (e) => {
    e.preventDefault();
    $('viewer').classList.remove('dropping');
    const files = [...e.dataTransfer.files];
    if (files.length) importFiles(files);
    else say('Déposez un fichier image depuis votre ordinateur.');
  });

  const crop = $('crop');
  crop.addEventListener('click', (e) => {
    if (busy) return;
    const box = crop.getBoundingClientRect(), photo = photos[editing];
    const { other } = photo.framing; // le voisin d'une photo de duo reste à effacer
    photo.framing = detectIris(photo.bitmap, {
      x: ((e.clientX - box.left) / box.width) * photo.bitmap.width,
      y: ((e.clientY - box.top) / box.height) * photo.bitmap.height,
    });
    photo.framing.other = other;
    recrop();
  });
  crop.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!move || busy) return;
    e.preventDefault();
    const { bitmap, framing } = photos[editing], step = bitmap.width / 200;
    framing.x = Math.min(bitmap.width, Math.max(0, framing.x + move[0] * step));
    framing.y = Math.min(bitmap.height, Math.max(0, framing.y + move[1] * step));
    recrop();
  });
  for (const id of ['pupil', 'iris']) {
    $(id).addEventListener('input', () => {
      const { bitmap, framing } = photos[editing];
      framing[id] = ($(id).value / 100) * Math.min(bitmap.width, bitmap.height);
      // La pupille reste nettement plus petite que l'iris, sinon il ne reste plus d'anneau à imprimer.
      if (id === 'iris') framing.pupil = Math.min(framing.pupil, framing.iris * 0.8);
      else framing.iris = Math.max(framing.iris, framing.pupil / 0.8);
      drawFraming();
    });
    $(id).addEventListener('change', recrop);
  }
}

/* ---------- Tirage et réglages ---------- */

const optionsOf = (id) => [...$(id).querySelectorAll('label')].map((label) => [label.querySelector('input').value, label]);

function renderSizes() {
  for (const [size, label] of optionsOf('size')) label.querySelector('.option').textContent = dimensions(config.format, Number(size)).replace(' cm', '').replaceAll(' ', ' ');
}

function setupPrint() {
  radios('format', Object.keys(FORMATS), config.format, (key) => [el('i', { className: `shape ${key}` }), FORMATS[key].label], (value) => {
    config.format = value;
    compose(true);
    updatePrint();
    renderSizes();
  });
  radios('size', SIZES, config.size, String, (value) => { config.size = Number(value); updatePrint(); });
  radios('finish', Object.keys(FINISHES), config.finish, (key) => [
    el('i', { className: `finish ${key}` }),
    el('span', { className: 'text' }, el('b', { textContent: FINISHES[key].label }), el('small', { textContent: FINISHES[key].note })),
    el('span', { className: 'price' }),
  ], (value) => { config.finish = value; updatePrint(); });
  radios('frame', Object.keys(FRAMES), config.frame, (key) => [el('i', { className: `frame ${key}` }), FRAMES[key].label], (value) => { config.frame = value; updatePrint(); });
  renderSizes();
}

function setupTuning() {
  for (const input of document.querySelectorAll('input[type=range]')) {
    showValue(input);
    input.addEventListener('input', () => showValue(input));
  }
  $('relief').addEventListener('input', () => viewer.setRelief($('relief').value / 100));
  $('dispersion').addEventListener('input', () => {
    dispersion[isDuo() ? 'duo' : 'solo'] = Number($('dispersion').value);
    viewer.setDispersion($('dispersion').value / 100);
  });
  $('angle').addEventListener('input', () => {
    $('spin').checked = false;
    viewer.setSpin(false);
    viewer.setAngle(($('angle').value * Math.PI) / 180);
  });
  $('spin').addEventListener('change', () => {
    viewer.setSpin($('spin').checked);
    if (!$('spin').checked) setRange('angle', Math.round((viewer.angle * 180) / Math.PI));
  });
  viewer.setRelief($('relief').value / 100);
  viewer.setAngle(($('angle').value * Math.PI) / 180);
}

function setupViews(initial) {
  const show = (view) => {
    viewer.setView(view);
    const flat = view === 'photo';
    for (const id of ['relief', 'angle', 'spin', 'video']) $(id).disabled = flat; // la photo seule n'a ni relief ni lampe
    $('badge').textContent = flat ? 'Couleurs de la photo, sans éclairage ajouté' : BADGE;
  };
  radios('view', Object.keys(VIEWS), initial, (key) => VIEWS[key], show);
  show(initial);

  $('png').addEventListener('click', () => run('Rendu de l’image…', async () => {
    download(await exportPng(viewer), 'iris3d-studio.png');
    return 'Image téléchargée.';
  }));
  $('video').hidden = !videoType();
  $('video').addEventListener('click', () => run('Enregistrement…', async () => {
    const onProgress = (t) => say(`Enregistrement de la vidéo : ${Math.round(t * 100)} %. Gardez cet onglet ouvert.`, true);
    const blob = await exportVideo(viewer, { seconds: 8, onProgress });
    download(blob, `iris3d-studio.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    return 'Vidéo téléchargée.';
  }));
}

/* ---------- Prix et panier ---------- */

const priceRow = (tag, label, price) => el(tag, {}, el('span', { textContent: label }), el('span', { textContent: formatPrice(price) }));

function renderQuote() {
  const { lines, total } = quote(config);
  $('quote').replaceChildren(...lines.map((l) => priceRow('div', l.label, l.price)), priceRow('div', 'Total', total));
  for (const [finish, label] of optionsOf('finish')) label.querySelector('.price').textContent = formatPrice(FINISHES[finish].prices[SIZES.indexOf(config.size)]);
}

function renderCart() {
  $('cart-count').textContent = cart.length;
  $('cart-items').replaceChildren(...cart.map((item, i) => {
    const name = `${CHOICES[item.choice]} : ${quote(item).lines.map((l) => l.label).join(', ')}`;
    const li = priceRow('li', name, quote(item).total);
    const remove = el('button', { type: 'button', textContent: 'Retirer', className: 'link', onclick: () => { cart.splice(i, 1); renderCart(); } });
    remove.setAttribute('aria-label', `Retirer ${name}`);
    li.append(remove);
    return li;
  }));
  if (!cart.length) $('cart-items').textContent = 'Votre panier est vide.';
  $('cart-total').textContent = formatPrice(cart.reduce((sum, item) => sum + quote(item).total, 0));
  $('confirm').disabled = !cart.length;
}

function setupCart() {
  const add = () => { cart.push({ ...config }); renderCart(); };
  $('add').addEventListener('click', () => { add(); say('Ajouté au panier.'); });
  $('order').addEventListener('click', () => { add(); $('cart').showModal(); });
  $('cart-open').addEventListener('click', () => $('cart').showModal());
  $('confirm').addEventListener('click', () => { cart.length = 0; renderCart(); $('cart').close(); say('Commande simulée. Rien n’a été débité.'); });
  renderCart();
}

/* ---------- Démarrage ---------- */

try {
  viewer = createViewer($('scene'), { motion: !matchMedia('(prefers-reduced-motion: reduce)').matches });
} catch (error) {
  console.error(error);
  say('La 3D ne démarre pas : ce navigateur ou cet appareil ne prend pas en charge WebGL 2.', true);
}
if (viewer) {
  await run('Préparation de l’exemple…', async () => {
    setupPhotos();
    setupPrint();
    await Promise.all([install(0, demoUrl('azur.webp'), true), install(1, demoUrl('ambre.webp'), true)]);
    compose();
    updatePrint();
    setupTuning();
    edit(0);
    applyDispersion();
    setupViews('relief');
    setupCart();
  });
}
