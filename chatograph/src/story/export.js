// Turning story cards into files: one PNG, a ZIP of all of them, or a video.

import { W, H } from './draw.js';
import { renderSlide, FINAL } from './slides.js';
import { writeZip } from '../core/zip.js';

const toBlob = (canvas, type = 'image/png') => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), type));

function stage() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  return canvas;
}

/** The finished card as a 1080 × 1920 PNG. */
export async function slidePng(slide) {
  const canvas = stage();
  renderSlide(canvas, slide, FINAL);
  return toBlob(canvas);
}

export const slideFileName = (i, slide, ext = 'png') => `chatograph-${String(i + 1).padStart(2, '0')}-${slide.id}.${ext}`;

/** Every card in one archive. */
export async function slidesZip(slides, onProgress = () => {}) {
  const files = [];
  const canvas = stage();
  for (let i = 0; i < slides.length; i++) {
    renderSlide(canvas, slides[i], FINAL);
    const blob = await toBlob(canvas);
    files.push({ name: slideFileName(i, slides[i]), data: new Uint8Array(await blob.arrayBuffer()) });
    onProgress((i + 1) / slides.length);
  }
  return new Blob([writeZip(files)], { type: 'application/zip' });
}

const VIDEO_TYPES = [
  ['video/mp4;codecs=avc1.42E01E', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9', 'webm'],
  ['video/webm;codecs=vp8', 'webm'],
  ['video/webm', 'webm'],
];

export function videoSupport() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
  for (const [type, ext] of VIDEO_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return { type, ext };
    } catch {
      /* keep looking */
    }
  }
  return null;
}

/**
 * Play the whole story into a recorder, in real time.
 * @param {{onProgress?: (p: number) => void, signal?: AbortSignal, perSlide?: number}} [opts]
 * @returns {Promise<{blob: Blob, ext: string}>}
 */
export function recordVideo(slides, opts = {}) {
  const support = videoSupport();
  if (!support) return Promise.reject(new Error('no_video'));
  const { onProgress = () => {}, signal, perSlide = 4.2 } = opts;
  const canvas = stage();
  renderSlide(canvas, slides[0], 0);
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: support.type, videoBitsPerSecond: 8000000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
  const total = slides.length * perSlide;

  return new Promise((resolve, reject) => {
    let raf = 0;
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((tr) => tr.stop());
      if (err) reject(err);
    };
    recorder.onerror = () => finish(new Error('recorder'));
    recorder.onstop = () => {
      if (done) return;
      done = true;
      stream.getTracks().forEach((tr) => tr.stop());
      resolve({ blob: new Blob(chunks, { type: support.type.split(';')[0] }), ext: support.ext });
    };
    if (signal) {
      signal.addEventListener('abort', () => {
        finish(new Error('aborted'));
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      });
    }
    const t0 = performance.now();
    const frame = () => {
      if (done) return;
      const elapsed = (performance.now() - t0) / 1000;
      if (elapsed >= total) {
        renderSlide(canvas, slides[slides.length - 1], FINAL);
        // Give the encoder the last frame before closing the file.
        setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), 150);
        return;
      }
      const i = Math.min(slides.length - 1, Math.floor(elapsed / perSlide));
      renderSlide(canvas, slides[i], elapsed - i * perSlide);
      onProgress(elapsed / total);
      raf = requestAnimationFrame(frame);
    };
    recorder.start(1000);
    raf = requestAnimationFrame(frame);
  });
}
