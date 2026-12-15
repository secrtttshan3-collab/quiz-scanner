// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { loadKey, saveKey } from '../../store/mapping';
import { state, type SessionSheet } from '../state';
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
  const save = () => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Save key')!.click();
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
    for (let q = 1; q <= 50; q++) pick(q, 'ABCD'[q % 4]);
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
    state.quiz = { id: 'Quiz 3', key: ['C', 'D'] };
    const { el } = mount();
    expect(el.querySelector<HTMLInputElement>('input[name="quiz"]')!.value).toBe('Quiz 3');
    expect([...el.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((r) => r.value)).toEqual(['C', 'D']);
  });

  test('offers A to D, and asks again for an E saved earlier', async () => {
    state.quiz = { id: 'Old five', key: ['E', 'A'] };
    const { el, save } = mount();
    expect(el.querySelectorAll('input[name="q1"]')).toHaveLength(4);
    save();
    expect(el.textContent).toContain('item 1.');
  });
});

describe('key screen: sets and the saved list', () => {
  beforeEach(() => {
    state.quiz = null;
    state.sheets = [];
    localStorage.clear();
  });
  const order = (el: HTMLElement, value: string) => {
    const box = el.querySelector<HTMLInputElement>('input[name="setb"]')!;
    if (!box.checked) box.click();
    const text = el.querySelector<HTMLTextAreaElement>('textarea[name="order"]')!;
    text.value = value;
    text.dispatchEvent(new Event('input'));
  };
  const row = async (el: HTMLElement, name: string, action: 'Open' | 'Delete') => {
    const find = () => [...el.querySelectorAll('li')].find((li) => li.querySelector('.card-title')?.textContent === name);
    await vi.waitFor(() => expect(find()).toBeDefined());
    [...find()!.querySelectorAll('button')].find((b) => b.textContent === action)!.click();
  };

  test('saves the Set B order and shows the Set B key', async () => {
    const { el, type, pick, save } = mount();
    type('quiz', 'Sets');
    type('count', '3');
    ['A', 'B', 'C'].forEach((l, i) => pick(i + 1, l));
    order(el, '3,1,2');
    expect(el.textContent).toContain('Set B key: 1 C, 2 A, 3 B');
    save();
    await vi.waitFor(() => expect(state.quiz?.orderB).toEqual([3, 1, 2]));
    expect((await loadKey('Sets'))!.orderB).toEqual([3, 1, 2]);
    await vi.waitFor(() => {
      const li = [...el.querySelectorAll('li')].find((x) => x.querySelector('.card-title')?.textContent === 'Sets');
      expect(li?.textContent).toContain('3 items');
      expect(li?.textContent).toContain('Set A / B');
    });
  });

  test('will not save an order that no longer covers every item', async () => {
    const { el, type, pick, save } = mount();
    type('quiz', 'Grown');
    type('count', '3');
    order(el, '3,1,2');
    type('count', '4');
    [1, 2, 3, 4].forEach((q) => pick(q, 'A'));
    save();
    expect(el.textContent).toContain('missing 4');
    expect(await loadKey('Grown')).toBeUndefined();
  });

  test('opens a saved two-set quiz with its order', async () => {
    await saveKey('Reuse', ['C', 'D'], [2, 1]);
    const { el } = mount();
    await row(el, 'Reuse', 'Open');
    await vi.waitFor(() => expect(el.querySelector<HTMLInputElement>('input[name="quiz"]')!.value).toBe('Reuse'));
    expect(el.querySelector<HTMLInputElement>('input[name="count"]')!.value).toBe('2');
    expect([...el.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((r) => r.value)).toEqual(['C', 'D']);
    expect(el.querySelector<HTMLInputElement>('input[name="setb"]')!.checked).toBe(true);
    expect(el.querySelector<HTMLTextAreaElement>('textarea[name="order"]')!.value).toBe('2, 1');
    expect(el.textContent).toContain('Now using “Reuse”.');
  });

  test('deletes only after a yes, and drops the quiz in use', async () => {
    await saveKey('Gone', ['A']);
    state.quiz = { id: 'Gone', key: ['A'] };
    const { el } = mount();
    window.confirm = () => false;
    await row(el, 'Gone', 'Delete');
    expect(await loadKey('Gone')).toBeDefined();
    window.confirm = () => true;
    await row(el, 'Gone', 'Delete');
    await vi.waitFor(() => expect(state.quiz).toBeNull());
    expect(await loadKey('Gone')).toBeUndefined();
  });

  test('Open makes the exam current without pressing Save', async () => {
    await saveKey('Quiz A', ['A', 'B']);
    state.quiz = null;
    const { el } = mount();
    await vi.waitFor(() => expect([...el.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Open Quiz A')).toBe(true));
    [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open Quiz A')!.click();
    await vi.waitFor(() => expect(state.quiz?.id).toBe('Quiz A'));
  });
  test('Open keeps the current exam and its sheets when the discard is declined', async () => {
    await saveKey('Quiz A', ['A', 'B']);
    state.quiz = { id: 'Quiz B', key: ['C'] };
    state.sheets = [{ label: 's', result: { error: 'not_detected' }, resolved: new Set() } as SessionSheet];
    const { el } = mount();
    vi.stubGlobal('confirm', () => false);
    await vi.waitFor(() => expect([...el.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Open Quiz A')).toBe(true));
    [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open Quiz A')!.click();
    await Promise.resolve();
    expect(state.quiz!.id).toBe('Quiz B'); expect(state.sheets).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
