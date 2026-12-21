/** Exports locaux : PNG (avec ou sans filigrane) et courte vidéo en orbite. */

const WATERMARK = 'IRIS3D STUDIO · APERÇU';

/** Motif répété, utilisé à l'écran (fond CSS) et incrusté dans les exports gratuits. */
export function watermarkTile() {
  const tile = document.createElement('canvas');
  tile.width = 340;
  tile.height = 200;
  const ctx = tile.getContext('2d');
  ctx.translate(170, 100);
  ctx.rotate(-Math.PI / 9);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgb(255 255 255 / 0.26)';
  ctx.shadowColor = 'rgb(0 0 0 / 0.5)';
  ctx.shadowBlur = 3;
  ctx.fillText(WATERMARK, 0, 0);
  return tile;
}

export function exportPng(viewer, { size, watermark }) {
  return viewer.withSquare(size, () => {
    // Copie dans la même tâche que le rendu : ensuite le navigateur vide le tampon WebGL.
    const out = document.createElement('canvas');
    out.width = out.height = size;
    const ctx = out.getContext('2d');
    ctx.drawImage(viewer.canvas, 0, 0, size, size);
    if (watermark) {
      ctx.fillStyle = ctx.createPattern(watermarkTile(), 'repeat');
      ctx.fillRect(0, 0, size, size);
    }
    return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('Export PNG impossible.'))), 'image/png'));
  });
}

/** Premier format vidéo accepté par ce navigateur, ou undefined. */
export const videoType = () =>
  ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=vp9', 'video/webm'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t));

export function exportVideo(viewer, { size, seconds, onProgress }) {
  return viewer.withSquare(size, async () => {
    const stream = viewer.canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: videoType(), videoBitsPerSecond: 12e6 });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = () => reject(new Error('L’enregistrement vidéo a échoué.'));
    });
    recorder.start();
    await viewer.playOrbit(seconds, onProgress);
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    return new Blob(chunks, { type: recorder.mimeType });
  });
}

export function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
