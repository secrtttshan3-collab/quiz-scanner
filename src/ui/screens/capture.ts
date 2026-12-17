import { loadOpenCv } from '../../omr/opencv';
import { gradeImage, type GradeResult, type ImageDataLike } from '../../omr/pipeline';
import type { Gray } from '../../omr/read';
import type { Screen } from '../app';
import { h } from '../dom';
import { needsSet, openFlags, readConfig, state, type Quiz } from '../state';
import { examPicker } from '../workbook';
import { MAX_PAGES, pagesOf } from './pdfPages';

const MAX_FILES = 20;
const MAX_SIDE = 2000;
const AUTO_SIDE = 1000; // long side of the frame read each tick
const TICK_MS = 300;

/** `last` is the previous frame's read; `gone` counts frames without a sheet since the capture. */
export type Auto = { armed: boolean; last: string | null; gone: number; need?: number };
export const AUTO_START: Auto = { armed: true, last: null, gone: 0 };
export const AUTO_DISARMED: Auto = { armed: false, last: null, gone: 0 };
export const GONE_TICKS = 2;
// A tap often means the small read is flaky, so a few misses must not count as the sheet leaving.
export const AUTO_MANUAL: Auto = { ...AUTO_DISARMED, need: 7 };

/** `seen` is a key of the answers read on this frame, null when no sheet was found. */
export function autoStep(s: Auto, seen: string | null): { next: Auto; capture: boolean } {
  if (s.armed) {
    if (seen !== null && seen === s.last) return { next: AUTO_DISARMED, capture: true };
    return { next: { ...s, last: seen }, capture: false };
  }
  const gone = seen === null ? s.gone + 1 : 0;
  return { next: gone >= (s.need ?? GONE_TICKS) ? AUTO_START : { ...s, gone }, capture: false };
}

function pixels(source: CanvasImageSource, width: number, height: number, border = 0, maxSide = MAX_SIDE): ImageData {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.round(width * scale), ht = Math.round(height * scale);
  const pad = Math.round(Math.max(w, ht) * border);
  const canvas = h('canvas', { width: w + 2 * pad, height: ht + 2 * pad });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, pad, pad, w, ht);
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

function addSheet(label: string, img: ImageDataLike, result: GradeResult, source?: string): string {
  const sheet = { label, source, result, thumb: 'error' in result ? thumbOf(img) : undefined, resolved: new Set<number>() };
  state.sheets.push(sheet);
  state.unsaved = true;
  if ('error' in result) return `${label}: sheet not found. Retake it flat, one sheet only, all four corner squares visible, matching the key’s item count.`;
  if (needsSet(sheet)) return `${label}: set not read, choose it in Review`;
  const flags = openFlags(sheet).length;
  return `${label}: ${result.grade.score} / ${result.grade.perItem.length}${flags ? ` · ${flags} to check` : ''}`;
}

const grade = (img: ImageDataLike, quiz: Quiz, scan = false) =>
  gradeImage(img, readConfig(quiz.key.length), quiz.key, quiz.orderB, scan, quiz.bonus);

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

  const files = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', multiple: true });
  files.addEventListener('change', async () => {
    const all = [...(files.files ?? [])];
    if (!all.length) return;
    const chosen = all.slice(0, MAX_FILES);
    files.disabled = true;
    try {
      status.textContent = 'Loading the reader…';
      await loadOpenCv();
      const pages = await pagesOf(chosen, report);
      for (const [i, { label, image, border, source }] of pages.entries()) {
        if (state.quiz !== quiz) break; // the quiz changed mid-batch
        status.textContent = `Reading ${i + 1} of ${pages.length}…`;
        await new Promise((r) => setTimeout(r)); // let the page repaint
        try {
          const bitmap = await createImageBitmap(image);
          const img = pixels(bitmap, bitmap.width, bitmap.height, border);
          bitmap.close();
          // shortcut: reads on the main thread, move to a worker if big batches freeze the page.
          report(addSheet(label, img, grade(img, quiz, true), source));
        } catch {
          report(`${label}: could not be opened as an image. Use JPG, PNG or a scanned PDF.`);
        }
      }
      status.textContent =
        all.length > MAX_FILES ? `Only the first ${MAX_FILES} files were read. Select the rest next.` : 'Done.';
    } catch (e) {
      status.textContent = `The reader could not start: ${(e as Error).message}`;
    } finally {
      files.disabled = false;
      files.value = '';
    }
  });

  const video = h('video', { playsinline: true, muted: true });
  const overlay = h('p', { class: 'camera-status', 'aria-live': 'polite' });
  const view = h('div', { class: 'camera', hidden: true }, video, overlay);
  const shoot = h('button', { type: 'button', class: 'primary', hidden: true, disabled: true }, 'Loading reader…');
  const camera = h('button', { type: 'button' }, 'Use camera');
  let count = 0;
  let auto = AUTO_START;
  let lastText = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Grade a full-size frame, unless `small` reads and the full one does not (motion blur). */
  const capture = (small?: { img: ImageData; result: GradeResult }) => {
    let img = pixels(video, video.videoWidth, video.videoHeight);
    let result = grade(img, quiz, true);
    if (small && 'error' in result) ({ img, result } = small);
    lastText = addSheet(`Camera sheet ${++count}`, img, result);
    report(lastText);
    status.textContent = overlay.textContent = lastText;
    navigator.vibrate?.(200);
    view.classList.add('flash');
    setTimeout(() => view.classList.remove('flash'), 400);
  };

  const tick = () => {
    if (left || state.quiz !== quiz) return;
    try {
      if (video.videoWidth) {
        const img = pixels(video, video.videoWidth, video.videoHeight, 0, AUTO_SIDE);
        const result = grade(img, quiz, true);
        const seen = 'error' in result ? null : `${result.answers.join()}|${result.set ?? ''}`;
        view.classList.toggle('found', seen !== null);
        overlay.textContent = seen === null ? 'Looking for the sheet…' : auto.armed ? 'Hold still…' : `${lastText} · take it away before the next`;
        const step = autoStep(auto, seen);
        auto = step.next;
        if (step.capture) capture({ img, result });
      }
    } catch (e) {
      status.textContent = `The camera could not read: ${(e as Error).message}`;
    }
    // chained, not setInterval: a slow phone never piles reads up
    timer = setTimeout(tick, TICK_MS);
  };

  shoot.addEventListener('click', () => {
    if (!video.videoWidth) return;
    auto = AUTO_MANUAL;
    capture();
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
      view.hidden = shoot.hidden = false;
      await video.play();
    } catch (e) {
      camera.disabled = false;
      status.textContent = `Camera unavailable: ${(e as Error).message}`;
      return;
    }
    try {
      status.textContent = 'Loading the reader…';
      await loadOpenCv();
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      view.hidden = shoot.hidden = true;
      camera.disabled = false;
      status.textContent = `The reader could not start: ${(e as Error).message}`;
      return;
    }
    if (left) return;
    shoot.disabled = false;
    shoot.textContent = 'Capture now';
    status.textContent = 'Hold the sheet flat, all four corner squares in view. It captures by itself.';
    tick();
  });

  el.append(
    h('p', {}, `Quiz: ${quiz.id} (${quiz.key.length} items). One answer sheet per image or PDF page.`),
    examPicker(() => window.dispatchEvent(new Event('hashchange'))),
    h('label', {}, `Photos, scans or scanner PDFs (up to ${MAX_FILES} files, ${MAX_PAGES} pages each)`, files),
    camera,
    view,
    shoot,
    status,
    log,
  );

  return () => {
    left = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
  };
};
