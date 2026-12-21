/** État de l'application et branchement de l'interface. */
import { CATALOG, describe, formatPrice, quote } from './catalog.js';
import { download, exportPng, exportVideo, videoType, watermarkTile } from './export.js';
import { detectIris, loadBitmap, prepareIris } from './pipeline/image.js';
import { createViewer } from './viewer.js';

const DEMOS = { ambre: 'Ambre', azur: 'Azur', emeraude: 'Émeraude' };
const demoUrl = (name) => `${import.meta.env.BASE_URL}demo/${name}.jpg`;
const $ = (id) => document.getElementById(id);

const config = { shape: 'carre', size: '30', frame: 'noir', finish: 'mat' };
const cart = [];
let viewer;
let photo = null; // { bitmap, framing }
let premium = false;
let busy = false;

/* ---------- Petits outils d'interface ---------- */

let statusTimer;
function say(message, keep = false) {
  $('status').textContent = message;
  clearTimeout(statusTimer);
  if (message && !keep) statusTimer = setTimeout(() => say(''), 5000);
}

/** Remplit un <fieldset class="segment"> de boutons radio. `options` : { valeur: libellé }. */
function segment(id, options, value, onChange) {
  for (const [key, label] of Object.entries(options)) {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: id, value: key, checked: key === value });
    const row = document.createElement('label');
    row.append(input, Object.assign(document.createElement('span'), { textContent: label }));
    $(id).append(row);
  }
  $(id).addEventListener('change', (e) => onChange(e.target.value));
}
const select = (id, value) => $(id).querySelector(`[value="${value}"]`).click();

function showValue(input) {
  const { unit = '', divide = 1 } = input.dataset;
  input.parentElement.querySelector('output').textContent = `${(input.value / divide).toLocaleString('fr-FR')} ${unit}`.trim();
}

/** Laisse le navigateur afficher le message en cours avant un calcul bloquant. */
const nextPaint = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Exécute une tâche longue : une seule à la fois, erreurs affichées à l'utilisateur. */
async function run(message, task) {
  if (busy) return;
  busy = true;
  say(message, true);
  await nextPaint();
  try {
    say((await task()) ?? '');
  } catch (error) {
    console.error(error);
    say(error.message);
  } finally {
    busy = false;
  }
}

/* ---------- Photo et centrage ---------- */

const openPhoto = (source) => run('Analyse de l’iris…', async () => {
  const bitmap = await loadBitmap(source);
  photo?.bitmap.close();
  photo = { bitmap, framing: detectIris(bitmap) };
  applyFraming();
  $('empty').hidden = true;
  $('tools').inert = false;
  if (!photo.framing.found) {
    $('framing').open = true;
    return 'Pupille non détectée : cliquez sur son centre dans « Centrage de la pupille ».';
  }
});

const reliefOptions = () => ({ contrast: $('contrast').value / 10, smoothing: Number($('smoothing').value) });

function applyFraming() {
  const { bitmap, framing } = photo;
  const prepared = prepareIris(bitmap, framing);
  viewer.setIris(prepared, reliefOptions());
  document.documentElement.style.setProperty('--iris', prepared.tint);
  const side = Math.min(bitmap.width, bitmap.height);
  $('pupil').value = (framing.pupil / side) * 100;
  $('iris').value = (framing.iris / side) * 100;
  drawFraming();
}

function drawFraming() {
  const { bitmap, framing } = photo;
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
  for (const id of ['pupil', 'iris']) showValue($(id));
}

const recompute = () => run('Recentrage…', applyFraming);

function setupFraming() {
  const crop = $('crop');
  crop.addEventListener('click', (e) => {
    if (busy) return;
    const box = crop.getBoundingClientRect(), { bitmap } = photo;
    const center = { x: ((e.clientX - box.left) / box.width) * bitmap.width, y: ((e.clientY - box.top) / box.height) * bitmap.height };
    photo.framing = detectIris(bitmap, center);
    recompute();
  });
  crop.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!move || busy) return;
    e.preventDefault();
    const { bitmap, framing } = photo, step = bitmap.width / 200;
    framing.x = Math.min(bitmap.width, Math.max(0, framing.x + move[0] * step));
    framing.y = Math.min(bitmap.height, Math.max(0, framing.y + move[1] * step));
    recompute();
  });
  for (const id of ['pupil', 'iris']) {
    $(id).addEventListener('input', () => {
      const { bitmap, framing } = photo;
      framing[id] = ($(id).value / 100) * Math.min(bitmap.width, bitmap.height);
      // La pupille reste nettement plus petite que l'iris, sinon il ne reste plus d'anneau à mettre en relief.
      if (id === 'iris') framing.pupil = Math.min(framing.pupil, framing.iris * 0.8);
      else framing.iris = Math.max(framing.iris, framing.pupil / 0.8);
      drawFraming();
    });
    $(id).addEventListener('change', recompute);
  }
}

function setupPhoto() {
  for (const [name, label] of Object.entries(DEMOS)) {
    const button = Object.assign(document.createElement('button'), { type: 'button' });
    button.append(Object.assign(new Image(), { src: demoUrl(name), alt: '' }), label);
    button.addEventListener('click', () => openPhoto(demoUrl(name)));
    $('demos').append(button);
  }
  $('demo').addEventListener('click', () => openPhoto(demoUrl('ambre')));
  for (const button of document.querySelectorAll('[data-pick]')) button.addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', () => {
    if ($('file').files[0]) openPhoto($('file').files[0]);
    $('file').value = ''; // permet de rechoisir le même fichier
  });
  addEventListener('dragover', (e) => { e.preventDefault(); $('viewer').classList.add('dropping'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('viewer').classList.remove('dropping'); });
  addEventListener('drop', (e) => {
    e.preventDefault();
    $('viewer').classList.remove('dropping');
    const file = e.dataTransfer.files[0];
    if (file) openPhoto(file);
    else say('Déposez un fichier image depuis votre ordinateur.');
  });
}

/* ---------- Relief, lumière, vue ---------- */

function setupScene() {
  for (const input of document.querySelectorAll('input[type=range]')) {
    showValue(input);
    input.addEventListener('input', () => showValue(input));
  }
  $('relief').addEventListener('input', () => viewer.setIntensity($('relief').value / 100));
  let pending = 0;
  for (const id of ['smoothing', 'contrast']) {
    $(id).addEventListener('input', () => { // un seul recalcul par image affichée
      pending ||= requestAnimationFrame(() => { pending = 0; viewer.setRelief(reliefOptions()); });
    });
  }

  const setLight = (mode) => { viewer.light.mode = mode; $('angle-row').hidden = mode !== 'fixe'; };
  const mode = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'fixe' : 'animee';
  segment('light', { animee: 'Animée', souris: 'Souris', fixe: 'Fixe' }, mode, setLight);
  setLight(mode);
  $('angle').addEventListener('input', () => { viewer.light.angle = ($('angle').value * Math.PI) / 180; });

  segment('view', { iris: 'Iris 3D', stage: 'Mise en scène' }, 'iris', (view) => {
    viewer.setView(view);
    $('print').hidden = view !== 'stage';
  });
}

/* ---------- Gratuit / Premium et exports ---------- */

function setPremium(value) {
  premium = value;
  viewer.setPremium(premium);
  $('watermark').hidden = $('notice').hidden = premium;
  $('png').textContent = premium ? 'Image PNG HD, 2160 px' : 'Image PNG 1080 px avec filigrane';
  const type = videoType();
  $('video').textContent = !type ? 'Vidéo non prise en charge par ce navigateur' : premium ? 'Vidéo en orbite, 6 s' : 'Vidéo en orbite, 6 s (Premium)';
  $('video').disabled = !premium || !type;
}

function setupAccess() {
  $('watermark').style.backgroundImage = `url(${watermarkTile().toDataURL()})`;
  segment('access', { free: 'Aperçu gratuit', premium: 'Premium (démo)' }, 'free', (v) => setPremium(v === 'premium'));
  $('unlock').addEventListener('click', () => select('access', 'premium'));
  setPremium(false);

  $('png').addEventListener('click', () => run('Rendu de l’image…', async () => {
    const blob = await exportPng(viewer, { size: premium ? 2160 : 1080, watermark: !premium });
    download(blob, premium ? 'iris3d-hd.png' : 'iris3d-apercu.png');
    return 'Image téléchargée.';
  }));
  $('video').addEventListener('click', () => run('Enregistrement…', async () => {
    const onProgress = (t) => say(`Enregistrement de la vidéo : ${Math.round(t * 100)} %. Gardez cet onglet ouvert.`, true);
    const blob = await exportVideo(viewer, { size: 1080, seconds: 6, onProgress });
    download(blob, `iris3d-orbite.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    return 'Vidéo téléchargée.';
  }));
}

/* ---------- Tirage et panier ---------- */

function row(tag, label, price) {
  const el = document.createElement(tag);
  el.append(Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('span'), { textContent: formatPrice(price) }));
  return el;
}

function renderQuote() {
  const { lines, total } = quote(config);
  $('quote').replaceChildren(...lines.map((l) => row('div', l.label, l.price)), row('div', 'Total estimé', total));
}

function renderCart() {
  $('cart-count').textContent = cart.length;
  $('cart-items').replaceChildren(...cart.map((item, i) => {
    const li = row('li', describe(item), quote(item).total);
    const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Retirer', className: 'link' });
    remove.setAttribute('aria-label', `Retirer ${describe(item)}`);
    remove.addEventListener('click', () => { cart.splice(i, 1); renderCart(); });
    li.append(remove);
    return li;
  }));
  if (!cart.length) $('cart-items').textContent = 'Votre panier est vide.';
  $('cart-total').textContent = formatPrice(cart.reduce((sum, item) => sum + quote(item).total, 0));
  $('order').disabled = !cart.length;
}

function setupPrint() {
  for (const key of ['shape', 'size', 'frame', 'finish']) {
    const labels = Object.fromEntries(Object.entries(CATALOG[key]).map(([k, option]) => [k, option.label]));
    segment(key, labels, config[key], (value) => { config[key] = value; viewer.setConfig(config); renderQuote(); });
  }
  viewer.setConfig(config);
  renderQuote();
  renderCart();
  $('add').addEventListener('click', () => { cart.push({ ...config }); renderCart(); say('Ajouté au panier.'); });
  $('cart-open').addEventListener('click', () => $('cart').showModal());
  $('order').addEventListener('click', () => { cart.length = 0; renderCart(); $('cart').close(); say('Commande simulée. Rien n’a été débité.'); });
}

/* ---------- Démarrage ---------- */

try {
  viewer = createViewer($('scene'));
  viewer.setView('iris');
  setupScene();
  setupAccess();
  setupPrint();
  setupFraming();
  setupPhoto();
} catch (error) {
  console.error(error);
  say('La 3D ne démarre pas : ce navigateur ou cet appareil ne prend pas en charge WebGL 2.', true);
}
