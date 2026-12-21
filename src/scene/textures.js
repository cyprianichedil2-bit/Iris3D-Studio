/** Textures procédurales du décor : aucune image à télécharger. */
import * as THREE from 'three';

/** Chêne clair : le fil court le long de l'axe x. Coordonnées de texture en mètres. */
export function oakTexture() {
  const n = 1024;
  const { canvas, ctx } = canvas2d(n, n);
  ctx.fillStyle = '#b8966c';
  ctx.fillRect(0, 0, n, n);
  const streak = (color, width, wave) => {
    const y = Math.random() * n, phase = Math.random() * 6.28;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = 0; x <= n; x += 32) ctx.lineTo(x, y + wave * Math.sin((x / n) * 2 * Math.PI + phase)); // période entière : pas de couture
    ctx.stroke();
  };
  for (let i = 0; i < 260; i++) streak(`rgb(96 66 36 / ${0.04 + Math.random() * 0.1})`, 2 + Math.random() * 9, 6);
  for (let i = 0; i < 700; i++) streak(`rgb(${Math.random() < 0.55 ? '88 58 30' : '226 200 160'} / ${0.06 + Math.random() * 0.14})`, 0.6 + Math.random() * 1.4, 4);
  ctx.fillStyle = 'rgb(70 44 22 / 0.35)';
  for (let i = 0; i < 1600; i++) ctx.fillRect(Math.random() * n, Math.random() * n, 8 + Math.random() * 26, 1); // pores
  const texture = tile(new THREE.CanvasTexture(canvas), 1.6, 7);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Enduit ou béton : relief irrégulier et sans couture, en bruit fractal. Renvoie { normal, tone }. */
export function plaster(repeatX, repeatY, strength) {
  const n = 512;
  const height = new Float32Array(n * n);
  for (let cells = 4, gain = 1; cells <= 256; cells *= 2, gain *= 0.62) {
    const grid = Float32Array.from({ length: cells * cells }, Math.random);
    const at = (i, j) => grid[(j % cells) * cells + (i % cells)];
    for (let y = 0, k = 0; y < n; y++) {
      const v = (y / n) * cells, j = v | 0, fv = ease(v - j);
      for (let x = 0; x < n; x++, k++) {
        const u = (x / n) * cells, i = u | 0, fu = ease(u - i);
        height[k] += gain * ((at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv);
      }
    }
  }
  const normal = new Uint8Array(n * n * 4), tone = new Uint8Array(n * n * 4);
  for (let y = 0, k = 0; y < n; y++) {
    for (let x = 0; x < n; x++, k++) {
      const dx = (height[y * n + ((x + 1) % n)] - height[k]) * strength;
      const dy = (height[((y + 1) % n) * n + x] - height[k]) * strength;
      const inv = 127.5 / Math.hypot(dx, dy, 1);
      normal.set([127.5 - dx * inv, 127.5 - dy * inv, 127.5 + inv, 255], k * 4);
      const v = Math.min(255, 150 + height[k] * 42);
      tone.set([v, v, v, 255], k * 4);
    }
  }
  const make = (data) => { const t = tile(new THREE.DataTexture(data, n, n), repeatX, repeatY); t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  return { normal: make(normal), tone: make(tone) };
}

/** Cartel de musée posé à côté de l'œuvre. */
export function labelTexture(lines) {
  const { canvas, ctx } = canvas2d(720, 440);
  ctx.fillStyle = '#efece6';
  ctx.fillRect(0, 0, 720, 440);
  ctx.fillStyle = '#1b1b1b';
  lines.forEach((line, i) => {
    ctx.font = i ? '400 36px system-ui, sans-serif' : '600 50px system-ui, sans-serif';
    ctx.fillText(line, 56, i ? 128 + i * 62 : 104, 610);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const ease = (t) => t * t * (3 - 2 * t);

function canvas2d(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function tile(texture, x, y) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.repeat.set(x, y);
  texture.anisotropy = 8;
  return texture;
}
