// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { saveKey } from '../store/mapping';
import { clearQuiz, setQuiz, state, switchQuiz, type SessionSheet } from './state';
import type { Mark } from '../scoring';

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

const scoredKey: Mark[] = ['A', 'B', 'C'];

describe('session scored memory', () => {
  beforeEach(() => { localStorage.clear(); clearQuiz(); });

  test('scored starts empty', () => {
    expect(state.scored).toBeInstanceOf(Set);
    expect(state.scored.size).toBe(0);
  });

  test('switching to a different quiz clears scored', () => {
    setQuiz({ id: 'Quiz 1', key: scoredKey });
    state.scored.add('santos maria');
    setQuiz({ id: 'Quiz 2', key: scoredKey });
    expect(state.scored.size).toBe(0);
  });

  test('clearQuiz clears scored', () => {
    state.scored.add('santos maria');
    clearQuiz();
    expect(state.scored.size).toBe(0);
  });
});
