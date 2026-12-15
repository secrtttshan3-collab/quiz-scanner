// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { state } from '../state';
import { sheetScreen } from './sheet';

const mount = () => {
  const el = document.createElement('section');
  sheetScreen(el);
  const set = (selector: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { el, set, print: el.querySelector<HTMLButtonElement>('button')! };
};

describe('sheet screen', () => {
  test('shows the chosen sheet and prints it', () => {
    const spy = vi.fn();
    window.print = spy;
    const { el, set, print } = mount();
    set('input[type=number]', '50');
    set('select:not([aria-label="Exam"])', 'short');
    set('input[name=title]', 'Prelim Exam');
    expect(el.querySelectorAll('.preview .title').length).toBe(4);
    expect(el.querySelectorAll('.preview circle[data-q]').length).toBe(800);
    expect(el.querySelector('style')!.textContent).toContain('216mm 279mm');
    print.click();
    expect(spy).toHaveBeenCalledOnce();
  });

  test('long bond changes the page size', () => {
    const { el, set } = mount();
    set('select:not([aria-label="Exam"])', 'long');
    expect(el.querySelector('style')!.textContent).toContain('216mm 330mm');
  });

  test('prints a page per set, only for the item count of that quiz', () => {
    state.quiz = { id: 'Q', key: ['A', 'B'], orderB: [2, 1] };
    const { el, set } = mount();
    expect(el.querySelectorAll('.preview svg')).toHaveLength(2);
    set('input[type=number]', '3');
    expect(el.querySelectorAll('.preview svg')).toHaveLength(1);
    expect(el.querySelector('.preview')!.textContent).toContain('Set B');
    state.quiz = null;
  });

  test('refuses more than 50 items', () => {
    const { el, set, print } = mount();
    set('input[type=number]', '60');
    expect(print.disabled).toBe(true);
    expect(el.querySelector('.preview')!.textContent).toContain('1 to 51');
  });

  test('shows the exam picker and reflects the current exam', () => {
    state.quiz = { id: 'Prelim', key: Array(10).fill('A') };
    const { el } = mount();
    expect(el.querySelector('select[aria-label="Exam"]')).not.toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe('Prelim');
    state.quiz = null;
  });

  test('prints a manually typed count when no exam is open', () => {
    state.quiz = null;
    const { el, set } = mount();
    set('input[type=number]', '5');
    expect(el.querySelectorAll('.preview svg').length).toBe(1);
  });
});
