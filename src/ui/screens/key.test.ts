// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { loadKey } from '../../store/mapping';
import { state } from '../state';
import { keyScreen } from './key';

const mount = () => {
  const el = document.createElement('section');
  document.body.replaceChildren(el); // radios only fire change when attached
  keyScreen(el);
  const type = (name: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const pick = (q: number, letter: string) => el.querySelector<HTMLInputElement>(`input[name="q${q}"][value="${letter}"]`)!.click();
  const save = () => el.querySelector<HTMLButtonElement>('button')!.click();
  return { el, type, pick, save };
};

describe('key screen', () => {
  beforeEach(() => {
    state.quiz = null;
    state.sheets = [];
    localStorage.clear();
  });

  test('saves a 50-item key', async () => {
    const { type, pick, save } = mount();
    type('quiz', 'Quiz 1');
    type('count', '50');
    for (let q = 1; q <= 50; q++) pick(q, 'ABCDE'[q % 5]);
    save();
    await vi.waitFor(() => expect(state.quiz?.id).toBe('Quiz 1'));
    const saved = await loadKey('Quiz 1');
    expect(saved!.key).toHaveLength(50);
    expect(saved!.key.slice(0, 3)).toEqual(['B', 'C', 'D']);
  });

  test('will not save a key with gaps', async () => {
    const { el, type, pick, save } = mount();
    type('quiz', 'Quiz 2');
    type('count', '3');
    pick(1, 'A');
    save();
    expect(el.textContent).toContain('item 2, 3.');
    expect(await loadKey('Quiz 2')).toBeUndefined();
  });

  test('shows the current quiz again when reopened', () => {
    state.quiz = { id: 'Quiz 3', key: ['E', 'D'] };
    const { el } = mount();
    expect(el.querySelector<HTMLInputElement>('input[name="quiz"]')!.value).toBe('Quiz 3');
    expect([...el.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((r) => r.value)).toEqual(['E', 'D']);
  });
});
