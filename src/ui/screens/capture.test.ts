// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveKey } from '../../store/mapping';
import { state } from '../state';
import { AUTO_DISARMED, AUTO_START, autoStep, captureScreen } from './capture';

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
