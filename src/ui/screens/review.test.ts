// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { File } from 'node:buffer'; // jsdom's File cannot be read
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { del } from '../../store/db';
import { scoped } from '../../store/profile';
import { allRosters, saveRoster } from '../../store/records';
import type { Mark } from '../../scoring';
import { score } from '../../scoring';
import { layout } from '../../geometry';
import { chooseSet, readConfig, state, type SessionSheet } from '../state';
import { normalizeName } from '../../excel/classRecord';
import { reviewScreen } from './review';

const key: Mark[] = ['A', 'B', 'C'];
const image = { w: 864, h: 1116, data: new Uint8Array(864 * 1116) };
const centers = layout(readConfig(key.length)).bubbles.map((b) => b.center); // where grading would have located them
const sheet = (label: string, answers: Mark[]): SessionSheet => ({
  label,
  result: { answers, grade: score(answers, key), image, centers },
  resolved: new Set(),
});

const mount = () => {
  const el = document.createElement('section');
  document.body.replaceChildren(el);
  reviewScreen(el);
  return el;
};
const cards = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.sheet-card')];
const type = (card: HTMLElement, value: string) => {
  const input = card.querySelector<HTMLInputElement>('input[type="search"]')!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
};
const suggestions = (card: HTMLElement) => [...card.querySelectorAll<HTMLButtonElement>('.suggestions button')];

describe('review screen', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = () => null; // jsdom cannot draw
    HTMLElement.prototype.scrollIntoView = () => {}; // jsdom has no scrollIntoView
    localStorage.clear();
    state.scored = new Set();
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [
      sheet('one.jpg', ['A', 'B', 'C']),
      sheet('two.jpg', ['A', 'ambiguous', 'blank']),
      { label: 'bad.jpg', result: { error: 'not_detected' }, resolved: new Set() },
    ];
    state.workbooks = [
      {
        handle: {} as FileSystemFileHandle,
        name: 'record.xlsx',
        term: 'prelim',
        roster: [
          { row: 8, name: 'Dela Cruz, Juan' },
          { row: 9, name: 'Santos, Maria' },
          { row: 10, name: 'Santos, Mario' },
        ],
      },
    ];
  });

  test('lists every captured sheet with its score and flags', () => {
    const [one, two, bad] = cards(mount());
    expect(one.textContent).toContain('3 / 3');
    expect(one.querySelectorAll('.flag').length).toBe(0);
    expect(two.textContent).toContain('1 / 3');
    expect(two.querySelectorAll('.flag').length).toBe(2);
    expect(bad.textContent).toContain('not found');
  });

  test('typing filters the roster, in any word order', () => {
    const [one] = cards(mount());
    type(one, 'santos');
    expect(suggestions(one).map((b) => b.textContent)).toEqual(['Santos, Maria', 'Santos, Mario']);
    type(one, 'juan dela');
    expect(suggestions(one).map((b) => b.textContent)).toEqual(['Dela Cruz, Juan']);
  });

  test('picking a name attaches it to that sheet', () => {
    const el = mount();
    type(cards(el)[1], 'maria');
    suggestions(cards(el)[1])[0].click();
    expect(state.sheets.map((s) => s.student)).toEqual([undefined, 'Santos, Maria', undefined]);
    expect(cards(el)[1].textContent).toContain('Santos, Maria');
  });

  test('picking a name focuses the next sheet that still needs one', () => {
    const el = mount();
    type(cards(el)[0], 'maria');
    suggestions(cards(el)[0])[0].click();
    expect(document.activeElement).toBe(el.querySelector('input[data-sheet="1"]'));
  });

  test('settling a flagged item rescores the sheet', () => {
    const el = mount();
    const pick = (flag: number, label: string) =>
      [...cards(el)[1].querySelectorAll('.flag')[flag].querySelectorAll('button')].find((b) => b.textContent === label)!.click();
    pick(0, 'B');
    expect(cards(el)[1].textContent).toContain('2 / 3');
    pick(1, 'No answer');
    expect(state.sheets[1].resolved).toEqual(new Set([1, 2]));
    expect(cards(el)[1].textContent).not.toContain('to check');
  });

  test('warns when two sheets are given to the same student', () => {
    state.sheets[0].student = state.sheets[1].student = 'Santos, Maria';
    expect(cards(mount())[0].textContent).toContain('another sheet');
  });

  test('warns when the assigned student was already scored this session', () => {
    state.scored = new Set([normalizeName('Santos, Maria')]);
    state.sheets[0].student = 'Santos, Maria';
    expect(cards(mount())[0].textContent).toContain('Already scored this session');
  });

  test('does not warn when the student was not scored', () => {
    state.scored = new Set();
    state.sheets[0].student = 'Santos, Maria';
    expect(cards(mount())[0].textContent).not.toContain('Already scored this session');
  });

  test('removes a sheet so it can be retaken', () => {
    const el = mount();
    [...cards(el)[2].querySelectorAll('button')].find((b) => b.textContent === 'Remove sheet')!.click();
    expect(state.sheets.map((s) => s.label)).toEqual(['one.jpg', 'two.jpg']);
    expect(cards(el).length).toBe(2);
  });

  test('asks before removing a sheet that was read', () => {
    const el = mount();
    const remove = () => [...cards(el)[0].querySelectorAll('button')].find((b) => b.textContent === 'Remove sheet')!.click();
    vi.stubGlobal('confirm', () => false);
    remove();
    expect(state.sheets.length).toBe(3);
    vi.stubGlobal('confirm', () => true);
    remove();
    expect(state.sheets.map((s) => s.label)).toEqual(['two.jpg', 'bad.jpg']);
    vi.unstubAllGlobals();
  });

  test('the exam picker switches the current exam', async () => {
    const { saveKey } = await import('../../store/mapping');
    await saveKey('Quiz 2', ['A', 'B', 'C']);
    vi.stubGlobal('confirm', () => true); // switching drops the scanned sheets; approve it
    const el = mount();
    const select = el.querySelector<HTMLSelectElement>('select[aria-label="Exam"]')!;
    await vi.waitFor(() => expect([...select.options].some((o) => o.value === 'Quiz 2')).toBe(true));
    select.value = 'Quiz 2'; select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(state.quiz!.id).toBe('Quiz 2'));
    vi.unstubAllGlobals();
  });

  test('name box suggests students from every open record', () => {
    state.workbooks = [
      { handle: {} as FileSystemFileHandle, name: 'a.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Santos, Maria' }] },
      { handle: {} as FileSystemFileHandle, name: 'b.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Cruz, Ana' }] },
    ];
    const [one] = cards(mount());
    type(one, 'cruz');
    expect(suggestions(one).map((b) => b.textContent)).toContain('Cruz, Ana');
  });
});

describe('review screen batches', () => {
  const from = (source: string, label: string, written = false): SessionSheet => ({ ...sheet(label, ['A', 'B', 'C']), source, written });
  const clear = (el: HTMLElement, source: string) =>
    [...el.querySelectorAll<HTMLElement>('.batch')].find((b) => b.textContent?.startsWith(source))!.querySelector('button')!.click();

  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
    HTMLElement.prototype.scrollIntoView = () => {};
    localStorage.clear();
    state.quiz = { id: 'Quiz 1', key };
    state.workbooks = [];
    state.sheets = [
      from('a.pdf', 'a.pdf page 1', true),
      from('a.pdf', 'a.pdf page 2', true),
      from('b.pdf', 'b.pdf page 1', true),
      from('b.pdf', 'b.pdf page 2'),
      sheet('Camera sheet 1', ['A', 'B', 'C']),
    ];
  });

  test('groups sheets under the file they came from, camera shots under none', () => {
    const el = mount();
    const heads = [...el.querySelectorAll<HTMLElement>('.batch')].map((b) => b.textContent);
    expect(heads).toEqual(['a.pdf · 2 sheets · 2 recordedClear this batch', 'b.pdf · 2 sheets · 1 recordedClear this batch']);
    expect(cards(el).length).toBe(5);
  });

  test('a recorded sheet is tagged', () => {
    const tags = cards(mount()).map((c) => c.querySelector('.badge')?.textContent ?? '');
    expect(tags).toEqual(['Recorded', 'Recorded', 'Recorded', '', '']);
  });

  test('a fully recorded batch clears without asking', () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal('confirm', ask);
    const el = mount();
    clear(el, 'a.pdf');
    expect(ask).not.toHaveBeenCalled();
    expect(state.sheets.map((s) => s.label)).toEqual(['b.pdf page 1', 'b.pdf page 2', 'Camera sheet 1']);
    expect(cards(el).length).toBe(3);
    vi.unstubAllGlobals();
  });

  test('a batch with unrecorded sheets asks first', () => {
    const el = mount();
    vi.stubGlobal('confirm', () => false);
    clear(el, 'b.pdf');
    expect(state.sheets.length).toBe(5);
    vi.stubGlobal('confirm', () => true);
    clear(el, 'b.pdf');
    expect(state.sheets.map((s) => s.label)).toEqual(['a.pdf page 1', 'a.pdf page 2', 'Camera sheet 1']);
    vi.unstubAllGlobals();
  });
});

describe('review screen with two sets', () => {
  const read = (answers: Mark[], set: 'A' | 'B' | null): SessionSheet => {
    const s = sheet('x.jpg', answers);
    return { ...s, result: { ...(s.result as { answers: Mark[]; grade: ReturnType<typeof score>; image: typeof image; centers: typeof centers }), set } };
  };
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;
  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
    state.quiz = { id: 'Q', key, orderB: [3, 1, 2] };
    state.workbooks = [];
  });

  test('no score and no flags until the set is chosen', () => {
    state.sheets = [read(['C', 'A', 'blank'], null)];
    const el = mount();
    expect(el.textContent).not.toContain('/ 3');
    expect(el.querySelectorAll('.flag')).toHaveLength(0);
    button(el, 'Set B').click();
    expect(el.textContent).toContain('2 / 3');
    expect(button(el, 'Set B').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.flag strong')!.textContent).toBe('Item 3');
  });

  test('flags carry the printed item number and keep their answer when the set changes', () => {
    state.sheets = [read(['A', 'ambiguous', 'C'], 'B')];
    const el = mount();
    expect(el.querySelector('.flag strong')!.textContent).toBe('Item 3');
    [...el.querySelector('.flag')!.querySelectorAll('button')].find((b) => b.textContent === 'B')!.click();
    chooseSet(state.sheets[0], 'A');
    const { result, resolved } = state.sheets[0];
    expect('answers' in result && result.answers).toEqual(['C', 'A', 'B']);
    expect(resolved).toEqual(new Set([2]));
  });
});

describe('review screen without an open record', () => {
  const saved = () => ({ classId: 'Grade 7.xlsx', term: 'prelim' as const, names: ['Santos, Maria', 'Santos, Mario'] });
  const forget = async () => {
    for (const r of await allRosters()) await del('rosters', JSON.stringify([r.classId, r.term]));
  };
  const box = (el: HTMLElement) => cards(el)[0].querySelector<HTMLInputElement>('input[type="search"]')!;
  const ready = (el: HTMLElement) => vi.waitFor(() => expect(box(el).disabled).toBe(false));
  const select = (el: HTMLElement, name: string) => el.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  const pick = (el: HTMLElement, name: string, value: string) => {
    const s = select(el, name);
    s.value = value;
    s.dispatchEvent(new Event('change'));
  };
  const names = (el: HTMLElement, typed: string) => {
    type(cards(el)[0], typed);
    return suggestions(cards(el)[0]).map((b) => b.textContent);
  };
  const PARSING = { timeout: 30_000 }; // the template is parsed once per term; slow when the whole suite runs
  /** Chooses a file in the upload control: the real template, with these names typed on the prelim sheet. */
  const upload = async (el: HTMLElement, fileName: string, students: string[]) => {
    const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
    let xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
    students.forEach((name, i) => {
      xml = xml.replace(new RegExp(`<c r="B${8 + i}"([^>]*?)/>`), (_m, attrs) => `<c r="B${8 + i}"${attrs} t="inlineStr"><is><t>${name}</t></is></c>`);
    });
    zip.file('xl/worksheets/sheet2.xml', xml);
    const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array(await zip.generateAsync({ type: 'arraybuffer' }))], fileName);
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
  };

  beforeEach(async () => {
    HTMLCanvasElement.prototype.getContext = () => null;
    HTMLElement.prototype.scrollIntoView = () => {};
    localStorage.clear();
    await forget();
    await saveRoster(saved());
    state.scored = new Set();
    state.quiz = { id: 'Quiz 1', key };
    state.sheets = [sheet('one.jpg', ['A', 'B', 'C'])];
    state.workbooks = [];
  });

  test('suggests names from a saved roster when no record is open', async () => {
    const el = mount();
    await ready(el);
    expect(names(el, 'santos')).toEqual(['Santos, Maria', 'Santos, Mario']);
  });

  test('an open record takes precedence over saved rosters', async () => {
    state.workbooks = [{ handle: {} as FileSystemFileHandle, name: 'record.xlsx', term: 'prelim', roster: [{ row: 8, name: 'Cruz, Ana' }] }];
    const el = mount();
    await new Promise((done) => setTimeout(done, 50)); // let the saved rosters load
    expect(names(el, 'a')).toEqual(['Cruz, Ana']);
    expect(el.querySelector('select[name="roster-class"]')).toBeNull();
  });

  test('an open record with a blank term sheet does not borrow saved names', async () => {
    state.workbooks = [{ handle: {} as FileSystemFileHandle, name: 'record.xlsx', term: 'final', roster: [] }];
    state.sheets = [sheet('one.jpg', ['A', 'ambiguous', 'C'])];
    const el = mount();
    await new Promise((done) => setTimeout(done, 50)); // let the saved rosters load
    el.querySelector<HTMLButtonElement>('.flag button')!.click(); // any tap redraws the screen
    type(cards(el)[0], 'santos');
    expect(box(el).disabled).toBe(true);
    expect(suggestions(cards(el)[0])).toEqual([]);
  });

  test('the name box is disabled with guidance when nothing is uploaded and no record is open', async () => {
    await forget();
    const el = mount();
    expect(box(el).disabled).toBe(true);
    expect(box(el).placeholder).toContain('upload');
  });

  test('the class and term dropdowns pick which saved roster feeds names', async () => {
    await saveRoster({ classId: 'Grade 8.xlsx', term: 'midterm', names: ['Reyes, Ben'] });
    const el = mount();
    await ready(el);
    pick(el, 'roster-class', 'Grade 8.xlsx');
    pick(el, 'roster-term', 'midterm');
    expect(names(el, 'reyes')).toEqual(['Reyes, Ben']);
  });

  test('a term with no names disables the box and says why', async () => {
    const el = mount();
    await ready(el);
    pick(el, 'roster-term', 'final');
    expect(select(el, 'roster-term').value).toBe('final');
    expect(box(el).disabled).toBe(true);
    expect(el.textContent).toContain('No names on the “final” sheet');
  });

  test('a remembered selection that is gone falls back to a saved roster', async () => {
    localStorage.setItem(scoped('grade-roster'), JSON.stringify(['Gone.xlsx', 'final']));
    const el = mount();
    await ready(el);
    expect(names(el, 'santos')).toHaveLength(2);
  });

  test('an uploaded roster is selected, and still selected next time', async () => {
    const el = mount();
    await ready(el);
    await upload(el, 'Grade 9.xlsx', ['Lim, Carla']);
    await vi.waitFor(() => expect(select(el, 'roster-class').value).toBe('Grade 9.xlsx'), PARSING);
    expect(names(el, 'lim')).toEqual(['Lim, Carla']);
    const again = mount(); // Grade 7 sorts first, so this only passes if the choice was remembered
    await vi.waitFor(() => expect(select(again, 'roster-class')?.value).toBe('Grade 9.xlsx'));
  });

  test('a file with no names is reported and leaves the selection alone', async () => {
    const el = mount();
    await ready(el);
    await upload(el, 'Blank.xlsx', []);
    await vi.waitFor(() => expect(el.textContent).toContain('No student names found'), PARSING);
    expect(select(el, 'roster-class').value).toBe('Grade 7.xlsx');
    expect(names(el, 'santos')).toHaveLength(2);
  });
});
