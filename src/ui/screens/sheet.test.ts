// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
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
    set('select', 'short');
    set('input[name=title]', 'Prelim Exam');
    expect(el.querySelectorAll('.preview .title').length).toBe(4);
    expect(el.querySelectorAll('.preview circle').length).toBe(1000);
    expect(el.querySelector('style')!.textContent).toContain('216mm 279mm');
    print.click();
    expect(spy).toHaveBeenCalledOnce();
  });

  test('long bond changes the page size', () => {
    const { el, set } = mount();
    set('select', 'long');
    expect(el.querySelector('style')!.textContent).toContain('216mm 330mm');
  });

  test('refuses more than 50 items', () => {
    const { el, set, print } = mount();
    set('input[type=number]', '60');
    expect(print.disabled).toBe(true);
    expect(el.querySelector('.preview')!.textContent).toContain('1 to 50');
  });
});
