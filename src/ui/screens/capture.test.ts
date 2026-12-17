// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { saveKey } from '../../store/mapping';
import { state } from '../state';
import { AUTO_DISARMED, AUTO_MANUAL, AUTO_START, autoStep, captureScreen } from './capture';

const cv = vi.hoisted(() => ({ load: vi.fn(), grade: vi.fn() }));
vi.mock('../../omr/opencv', () => ({ loadOpenCv: cv.load }));
vi.mock('../../omr/pipeline', () => ({ gradeImage: cv.grade }));

const read = { answers: ['A', 'B'], grade: { score: 2, perItem: ['correct', 'correct'] } };
const stop = vi.fn();
let resolveCv: () => void;
let failCv: (e: Error) => void;
let leave: (() => void) | void;

/** Fake camera, canvas and reader, then tap Use camera. */
async function openCamera() {
  state.quiz = { id: 'Quiz 1', key: ['A', 'B'] };
  cv.load.mockReturnValue(new Promise<void>((ok, fail) => ((resolveCv = ok), (failCv = fail))));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1920);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(1080);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect() {},
    drawImage() {},
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height }),
  } as never);
  const el = document.createElement('section'); document.body.replaceChildren(el);
  leave = captureScreen(el);
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Use camera')!.click();
  await vi.waitFor(() => expect(el.querySelector('.camera video')).not.toBeNull());
  const btn = el.querySelector<HTMLButtonElement>('.camera + button')!;
  return { el, btn, overlay: el.querySelector('.camera-status')! };
}

afterEach(() => {
  leave?.();
  leave = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  cv.load.mockReset();
  cv.grade.mockReset();
  stop.mockReset();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  state.quiz = null;
  state.sheets = [];
  localStorage.clear();
});

test('the exam picker switches the current exam', async () => {
  state.quiz = { id: 'Quiz 1', key: ['A', 'B'] }; state.sheets = [];
  await saveKey('Quiz 2', ['A', 'B', 'C']);
  const el = document.createElement('section'); document.body.replaceChildren(el);
  captureScreen(el);
  const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
  await vi.waitFor(() => expect([...select.options].some((o) => o.value === 'Quiz 2')).toBe(true));
  select.value = 'Quiz 2'; select.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(state.quiz!.id).toBe('Quiz 2'));
});

/** Feed one read per frame through autoStep; returns the frames that captured. */
function run(seq: (string | null)[]): number[] {
  let auto = AUTO_START;
  return seq.flatMap((seen, i) => {
    const { next, capture } = autoStep(auto, seen);
    auto = next;
    return capture ? [i] : [];
  });
}

test('captures on the second identical read', () => expect(run(['a', 'a'])).toEqual([1]));
test('waits while the reads disagree', () => expect(run(['a', 'b', 'c', 'c'])).toEqual([3]));
test('a frame without the sheet resets the wait', () => expect(run(['a', null, 'a'])).toEqual([]));
test('never captures the same sheet twice while it stays in view', () => expect(run(['a', 'a', 'a', 'a', 'a'])).toEqual([1]));
test('re-arms only after the sheet has left for GONE_TICKS frames', () => {
  expect(run(['a', 'a', null, 'b', 'b'])).toEqual([1]);
  expect(run(['a', 'a', null, null, 'b', 'b'])).toEqual([1, 5]);
});
test('a manual capture disarms', () => expect(autoStep(AUTO_DISARMED, 'a')).toEqual({ next: AUTO_DISARMED, capture: false }));

test('Capture now shows under the camera while the reader loads', async () => {
  cv.grade.mockReturnValue({ error: 'not_detected' });
  const { btn, overlay } = await openCamera();
  expect(btn.disabled).toBe(true);
  expect(btn.textContent).toBe('Loading reader…');
  resolveCv();
  await vi.waitFor(() => expect(btn.textContent).toBe('Capture now'));
  expect(btn.disabled).toBe(false);
  expect(overlay.textContent).toBe('Looking for the sheet…');
});

test('a held-up sheet is captured once, scored on the picture', async () => {
  // the full-size read (long side over 1000) fails, as with motion blur
  cv.grade.mockImplementation((img: { width: number }) => (img.width > 1000 ? { error: 'not_detected' } : read));
  const { el, overlay } = await openCamera();
  resolveCv();
  await vi.waitFor(() => expect(state.sheets).toHaveLength(1), { timeout: 3000 });
  await wait(700);
  expect(state.sheets).toHaveLength(1);
  expect(state.sheets[0].result).toBe(read);
  expect(overlay.textContent).toBe('Camera sheet 1: 2 / 2 · take it away before the next');
  expect(el.querySelector('.camera')!.classList.contains('found')).toBe(true);
});

test('tapping Capture now keeps auto-capture from adding the same sheet', async () => {
  cv.grade.mockReturnValue(read);
  const { btn } = await openCamera();
  resolveCv();
  await vi.waitFor(() => expect(btn.disabled).toBe(false));
  btn.click();
  await wait(900);
  expect(state.sheets).toHaveLength(1);
});

test('leaving stops the camera and the loop', async () => {
  cv.grade.mockReturnValue({ error: 'not_detected' });
  await openCamera();
  resolveCv();
  await vi.waitFor(() => expect(cv.grade).toHaveBeenCalled());
  leave!();
  const calls = cv.grade.mock.calls.length;
  await wait(900);
  expect(stop).toHaveBeenCalled();
  expect(cv.grade).toHaveBeenCalledTimes(calls);
});

test('if the reader cannot load, the camera is released and can be retried', async () => {
  const { el } = await openCamera();
  cv.load.mockReset();
  failCv(new Error('offline'));
  await vi.waitFor(() => expect(el.querySelector('[role="status"]')!.textContent).toBe('The reader could not start: offline'));
  expect(stop).toHaveBeenCalled();
  expect(el.querySelector<HTMLElement>('.camera')!.hidden).toBe(true);
  expect([...el.querySelectorAll('button')].find((b) => b.textContent === 'Use camera')!.disabled).toBe(false);
});

test('after a manual capture, a couple of missed frames do not re-arm', () => {
  let auto = AUTO_MANUAL;
  const captured = [null, null, 'a', 'a'].filter((seen) => {
    const step = autoStep(auto, seen);
    auto = step.next;
    return step.capture;
  });
  expect(captured).toEqual([]);
  for (let i = 0; i < 7; i++) auto = autoStep(auto, null).next;
  expect(auto).toEqual(AUTO_START);
});
