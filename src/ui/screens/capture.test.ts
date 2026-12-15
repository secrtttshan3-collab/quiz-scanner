// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveKey } from '../../store/mapping';
import { state } from '../state';
import { captureScreen } from './capture';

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
