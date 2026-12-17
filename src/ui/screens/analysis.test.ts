// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { score, type Mark } from '../../scoring';
import { allAnalyses } from '../../store/records';
import { state, type SessionSheet } from '../state';
import { analysisScreen } from './analysis';

const key: Mark[] = ['A', 'B'];
const sheet = (answers: Mark[], i: number): SessionSheet => ({
  label: `${i}.jpg`,
  student: `Student ${i}`,
  result: { answers, grade: score(answers, key), image: { w: 1, h: 1, data: new Uint8Array(1) }, centers: [] },
  resolved: new Set(),
});

const el = document.createElement('section');
document.body.append(el);
const click = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();
const mount = () => {
  el.replaceChildren();
  analysisScreen(el);
};

describe('item analysis screen', () => {
  test('waits for flags, saves without names, and reopens after the scans are gone', async () => {
    state.quiz = { id: 'Quiz 2', key };
    state.sheets = Array.from({ length: 10 }, (_, i) => sheet(i === 0 ? ['A', 'blank'] : ['A', 'B'], i));
    mount();
    await vi.waitFor(() => expect(el.textContent).toContain('Review'));
    expect(el.querySelector('table')).toBeNull();

    state.sheets[0].resolved.add(1);
    mount();
    await vi.waitFor(() => expect(el.querySelectorAll('tbody tr')).toHaveLength(2));
    expect(el.textContent).toContain('Not saved yet');

    const section = el.querySelector<HTMLInputElement>('input[name="section"]')!;
    section.value = 'BSIT 1-A';
    section.dispatchEvent(new Event('input'));
    click('Save results');
    await vi.waitFor(async () => expect(await allAnalyses()).toHaveLength(1));
    expect(JSON.stringify(await allAnalyses())).not.toContain('Student');

    state.sheets = [];
    mount();
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Quiz 2');
      expect(el.textContent).toContain('BSIT 1-A');
    });
    click('Open');
    await vi.waitFor(() => expect(el.querySelectorAll('tbody tr')).toHaveLength(2));
    window.confirm = () => true;
    click('Delete');
    await vi.waitFor(async () => expect(await allAnalyses()).toEqual([]));
  });
});

test('waits for the set of every sheet', async () => {
  state.quiz = { id: 'Quiz 3', key, orderB: [2, 1] };
  const s = sheet(['A', 'B'], 1);
  delete s.student;
  if ('answers' in s.result) s.result.set = null;
  state.sheets = [s];
  mount();
  await vi.waitFor(() => expect(el.textContent).toContain('need a set chosen'));
  expect(el.querySelector('table')).toBeNull();
});

test('the section starts as the current record’s name, unless these scans were saved under another', async () => {
  state.quiz = { id: 'Quiz 4', key };
  state.sheets = [sheet(['A', 'B'], 1)];
  state.workbooks = [{ handle: {} as FileSystemFileHandle, name: 'BSIT 1-A.xlsx', term: 'prelim', roster: [] }];
  const value = () => el.querySelector<HTMLInputElement>('input[name="section"]')?.value;
  mount();
  await vi.waitFor(() => expect(value()).toBe('BSIT 1-A'));

  const input = el.querySelector<HTMLInputElement>('input[name="section"]')!;
  input.value = 'Morning group';
  input.dispatchEvent(new Event('input'));
  click('Save results');
  await vi.waitFor(() => expect(el.textContent).toContain('Saved.'));
  mount();
  await vi.waitFor(() => expect(value()).toBe('Morning group'));
  state.workbooks = [];
});
