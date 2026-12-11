import { loadOpenCv } from '../../omr/opencv';
import { gradeImage, type GradeResult, type ImageDataLike } from '../../omr/pipeline';
import type { Gray } from '../../omr/read';
import type { Screen } from '../app';
import { h } from '../dom';
import { needsSet, openFlags, readConfig, state, type Quiz } from '../state';

const MAX_BATCH = 100;
const MAX_SIDE = 2000;

function pixels(source: CanvasImageSource, width: number, height: number): ImageData {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = h('canvas', { width: Math.round(width * scale), height: Math.round(height * scale) });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Small grey copy of a photo that could not be read, so the teacher can still tell whose it is. */
function thumbOf(img: ImageDataLike): Gray {
  const step = Math.max(1, Math.ceil(img.width / 500));
  const w = Math.floor(img.width / step), ht = Math.floor(img.height / step);
  const data = new Uint8Array(w * ht);
  for (let y = 0; y < ht; y++)
    for (let x = 0; x < w; x++) data[y * w + x] = img.data[(y * step * img.width + x * step) * 4 + 1];
  return { w, h: ht, data };
}

function addSheet(label: string, img: ImageDataLike, result: GradeResult): string {
  const sheet = { label, result, thumb: 'error' in result ? thumbOf(img) : undefined, resolved: new Set<number>() };
  state.sheets.push(sheet);
  state.unsaved = true;
  if ('error' in result) return `${label}: sheet not found. Retake it flat, one sheet only, all four corner squares visible, matching the key’s item count.`;
  if (needsSet(sheet)) return `${label}: set not read, choose it in Review`;
  const flags = openFlags(sheet).length;
  return `${label}: ${result.grade.score} / ${result.grade.perItem.length}${flags ? ` · ${flags} to check` : ''}`;
}

const grade = (img: ImageDataLike, quiz: Quiz) => gradeImage(img, readConfig(quiz.key.length), quiz.key, quiz.orderB);

export const captureScreen: Screen = (el) => {
  const quiz = state.quiz;
  el.append(h('h1', {}, 'Scan sheets'));
  if (!quiz) {
    el.append(h('p', { class: 'warn' }, 'Save an answer key first. ', h('a', { href: '#/key' }, 'Go to Answer key')));
    return;
  }

  const log = h('ol', { 'aria-live': 'polite' });
  const status = h('p', { role: 'status' });
  const report = (text: string) => log.append(h('li', {}, text));
  let left = false;
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const files = h('input', { type: 'file', accept: 'image/*', multiple: true });
  files.addEventListener('change', async () => {
    const chosen = [...(files.files ?? [])];
    if (!chosen.length) return;
    files.disabled = true;
    try {
      status.textContent = 'Loading the reader…';
      await loadOpenCv();
      const batch = chosen.slice(0, MAX_BATCH);
      for (const [i, file] of batch.entries()) {
        if (state.quiz !== quiz) break; // the quiz changed mid-batch
        status.textContent = `Reading ${i + 1} of ${batch.length}…`;
        await new Promise((r) => setTimeout(r)); // let the page repaint
        try {
          const bitmap = await createImageBitmap(file);
          const img = pixels(bitmap, bitmap.width, bitmap.height);
          bitmap.close();
          // shortcut: reads on the main thread, move to a worker if big batches freeze the page.
          report(addSheet(file.name, img, grade(img, quiz)));
        } catch {
          report(`${file.name}: could not be opened as an image. Use JPG or PNG.`);
        }
      }
      status.textContent =
        chosen.length > MAX_BATCH ? `Only the first ${MAX_BATCH} images were read. Select the rest next.` : 'Done.';
    } catch (e) {
      status.textContent = `The reader could not start: ${(e as Error).message}`;
    } finally {
      files.disabled = false;
      files.value = '';
    }
  });

  const video = h('video', { playsinline: true, muted: true, hidden: true });
  const next = h('button', { type: 'button', class: 'primary', hidden: true }, 'Scan next sheet');
  const camera = h('button', { type: 'button' }, 'Use camera');
  let previous = '';
  let count = 0;

  const watch = () => {
    if (left || state.quiz !== quiz) return;
    if (video.videoWidth) {
      const img = pixels(video, video.videoWidth, video.videoHeight);
      const result = grade(img, quiz);
      const seen = 'error' in result ? '' : `${result.set} ${result.answers.join()}`;
      // Accept only two identical readings in a row, so a moving or blurred frame is not recorded.
      if (seen && seen === previous) {
        const text = addSheet(`Camera sheet ${++count}`, img, result);
        report(text);
        status.textContent = text;
        next.hidden = false;
        return;
      }
      previous = seen;
    }
    timer = setTimeout(watch, 400);
  };

  next.addEventListener('click', () => {
    next.hidden = true;
    previous = '';
    status.textContent = 'Point the camera at the next sheet.';
    watch();
  });

  camera.addEventListener('click', async () => {
    camera.disabled = true;
    try {
      status.textContent = 'Starting the camera…';
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (left) return opened.getTracks().forEach((t) => t.stop());
      stream = opened;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      await loadOpenCv();
      status.textContent = 'Hold the sheet flat with all four corner squares in view.';
      watch();
    } catch (e) {
      camera.disabled = false;
      status.textContent = `Camera unavailable: ${(e as Error).message}`;
    }
  });

  el.append(
    h('p', {}, `Quiz: ${quiz.id} (${quiz.key.length} items). One answer sheet per image.`),
    h('label', {}, `Scanned images or photos (up to ${MAX_BATCH})`, files),
    camera,
    next,
    status,
    video,
    log,
  );

  return () => {
    left = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
  };
};
