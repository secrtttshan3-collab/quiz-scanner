import { loadOpenCv } from '../../omr/opencv';
import { gradeImage, type GradeResult, type ImageDataLike } from '../../omr/pipeline';
import type { Gray } from '../../omr/read';
import { jpegsInPdf } from '../../pdfScans';
import type { Screen } from '../app';
import { h } from '../dom';
import { needsSet, openFlags, readConfig, state, type Quiz } from '../state';

const MAX_FILES = 20;
const MAX_PAGES = 100; // per scanned PDF
const MAX_SIDE = 2000;

function pixels(source: CanvasImageSource, width: number, height: number, border = 0): ImageData {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.round(width * scale), ht = Math.round(height * scale);
  const pad = Math.round(Math.max(w, ht) * border);
  const canvas = h('canvas', { width: w + 2 * pad, height: ht + 2 * pad });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, pad, pad, w, ht);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// A scanner app crops its pages right up to the corner squares; a white border keeps them from being taken as cut off.
const PDF_BORDER = 0.03;

type Page = { label: string; image: Blob; border?: number };

/** The files chosen, with each scanned PDF split into its pages. */
async function pagesOf(files: File[], report: (text: string) => void): Promise<Page[]> {
  const out: Page[] = [];
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name)) {
      out.push({ label: file.name, image: file });
      continue;
    }
    const scans = jpegsInPdf(new Uint8Array(await file.arrayBuffer()));
    if (!scans.length) report(`${file.name}: no scanned pages found. Export the scans as JPG instead.`);
    if (scans.length > MAX_PAGES) report(`${file.name}: only the first ${MAX_PAGES} pages were read.`);
    out.push(
      ...scans.slice(0, MAX_PAGES).map((jpg, i) => ({
        label: `${file.name} page ${i + 1}`,
        image: new Blob([jpg as BlobPart], { type: 'image/jpeg' }),
        border: PDF_BORDER,
      })),
    );
  }
  return out;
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
  let timer: ReturnType<typeof setTimeout> | undefined;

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
      for (const [i, { label, image, border }] of pages.entries()) {
        if (state.quiz !== quiz) break; // the quiz changed mid-batch
        status.textContent = `Reading ${i + 1} of ${pages.length}…`;
        await new Promise((r) => setTimeout(r)); // let the page repaint
        try {
          const bitmap = await createImageBitmap(image);
          const img = pixels(bitmap, bitmap.width, bitmap.height, border);
          bitmap.close();
          // shortcut: reads on the main thread, move to a worker if big batches freeze the page.
          report(addSheet(label, img, grade(img, quiz, true)));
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
    h('p', {}, `Quiz: ${quiz.id} (${quiz.key.length} items). One answer sheet per image or PDF page.`),
    h('label', {}, `Photos, scans or scanner PDFs (up to ${MAX_FILES} files, ${MAX_PAGES} pages each)`, files),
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
