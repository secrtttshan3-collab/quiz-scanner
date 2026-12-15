// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveKey } from '../store/mapping';
import { state, switchQuiz, type SessionSheet } from './state';

const aSheet = () => ({ label: 's', result: { error: 'not_detected' }, resolved: new Set<number>() } as SessionSheet);
beforeEach(() => { state.quiz = null; state.sheets = []; localStorage.clear(); });

test('activates a saved exam', async () => {
  await saveKey('A', ['A', 'B']);
  expect(await switchQuiz('A')).toBe(true);
  expect(state.quiz).toMatchObject({ id: 'A' });
  expect(state.quiz!.key).toHaveLength(2);
});
test('no change for the current exam or an unknown one', async () => {
  state.quiz = { id: 'A', key: ['A', 'B'] };
  expect(await switchQuiz('A')).toBe(false);
  expect(await switchQuiz('missing')).toBe(false);
});
test('cancel keeps the exam and its sheets; confirm switches and clears them', async () => {
  await saveKey('A', ['A', 'B']); await saveKey('B', ['C', 'D']);
  state.quiz = { id: 'A', key: ['A', 'B'] }; state.sheets = [aSheet()];
  vi.stubGlobal('confirm', () => false);
  expect(await switchQuiz('B')).toBe(false);
  expect(state.quiz!.id).toBe('A'); expect(state.sheets).toHaveLength(1);
  vi.stubGlobal('confirm', () => true);
  expect(await switchQuiz('B')).toBe(true);
  expect(state.quiz!.id).toBe('B'); expect(state.sheets).toHaveLength(0);
  vi.unstubAllGlobals();
});
