/** Exports locaux de la vue affichée : image haute définition et courte vidéo en orbite. */
export const BADGE = 'Aperçu 3D interactif — Non contractuel';

/** Dimensions paires au format du viewer, dont le grand côté vaut `long`. */
function sizeFor({ canvas }, long) {
  const k = long / Math.max(canvas.clientWidth, canvas.clientHeight);
  return [canvas.clientWidth, canvas.clientHeight].map((v) => Math.round((v * k) / 2) * 2);
}

export function exportPng(viewer) {
  const [w, h] = sizeFor(viewer, 3200);
  return viewer.withSize(w, h, () => {
    // Copie dans la même tâche que le rendu : ensuite le navigateur vide le tampon WebGL.
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.drawImage(viewer.canvas, 0, 0, w, h);
    ctx.font = '400 26px Poppins, sans-serif';
    ctx.fillStyle = 'rgb(255 255 255 / 0.55)';
    ctx.fillText(BADGE, 44, h - 44);
    return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('Export de l’image impossible.'))), 'image/png'));
  });
}

/** Premier format vidéo accepté par ce navigateur, ou undefined. */
export const videoType = () =>
  ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=vp9', 'video/webm'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t));

export function exportVideo(viewer, { seconds, onProgress }) {
  return viewer.withSize(...sizeFor(viewer, 1920), async () => {
    const stream = viewer.canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: videoType(), videoBitsPerSecond: 20e6 });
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
