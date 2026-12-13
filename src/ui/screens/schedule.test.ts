// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { allPlans } from '../../store/records';
import { scheduleScreen } from './schedule';

const el = document.createElement('section');
document.body.append(el);
const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();
const type = (name: string, value: string) => {
  const f = el.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  f.value = value;
  f.dispatchEvent(new Event('input'));
};

test('saves a plan, remembers what was taught, and deletes it', async () => {
  scheduleScreen(el);
  await vi.waitFor(() => expect(el.querySelector('form')).not.toBeNull());
  el.querySelector('form')!.requestSubmit();
  await vi.waitFor(() => expect(el.textContent).toContain('Type the class name'));

  type('id', 'BSIT 1-A');
  type('start', '2026-12-14');
  type('topics', 'Intro | 2\nLoops');
  el.querySelector('form')!.requestSubmit();
  await vi.waitFor(() => expect(el.querySelectorAll('tbody tr')).toHaveLength(2));
  expect(el.textContent).toContain('0 of 2 topics taught');

  el.querySelector<HTMLInputElement>('tbody input')!.click();
  await vi.waitFor(async () => expect((await allPlans())[0].topics[0].done).toBe(true));
  await vi.waitFor(() => expect(el.textContent).toContain('1 of 2 topics taught'));

  window.confirm = () => true;
  click('Delete');
  await vi.waitFor(async () => expect(await allPlans()).toEqual([]));
});
