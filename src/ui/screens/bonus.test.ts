// @vitest-environment jsdom
// The bonus step against a copy of the real template, with a stand-in for the file picker.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, test, vi } from 'vitest';
import { readRoster, writeScores } from '../../excel/classRecord';
import { score, type Mark } from '../../scoring';
import { allBonuses, saveMeeting } from '../../store/records';
import { state } from '../state';
import { fakeFile, recordFile } from '../testFiles';
import { bonusScreen } from './bonus';
import { writeScreen } from './write';

const buffer = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
const cell = async (bytes: Uint8Array, ref: string) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer(bytes));
  return wb.getWorksheet('prelim')!.getCell(ref).value;
};
const slow = { timeout: 20_000 };

describe('bonus screen', () => {
  test('adds points once, records them only after the file is saved, and a rewrite returns them', async () => {
    const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
    const xml = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
    zip.file('xl/worksheets/sheet2.xml', xml.replace(/<c r="B8"([^>]*?)\/>/, '<c r="B8"$1 t="inlineStr"><is><t>Santos, Maria</t></is></c>'));
    const named = await zip.generateAsync({ type: 'uint8array' });
    const original = (await writeScores(buffer(named), 'prelim', 'S', 50, [{ name: 'Santos, Maria', score: 38 }])).bytes;

    const record = fakeFile('record.xlsx', original), backup = fakeFile('backup.xlsx', new Uint8Array());
    state.workbooks = [
      {
        handle: record as unknown as FileSystemFileHandle,
        name: 'record.xlsx',
        term: 'prelim',
        roster: await readRoster(buffer(original), 'prelim'),
      },
    ];
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03'])
      await saveMeeting({ classId: 'record.xlsx', term: 'prelim', date, marks: { 'santos, maria': 'P' } });

    const el = document.createElement('section');
    document.body.replaceChildren(el);
    const button = () => el.querySelector<HTMLButtonElement>('button.primary')!;
    const row = () => [...el.querySelectorAll<HTMLTableRowElement>('tbody tr')].find((r) => r.textContent!.includes('Santos'))!;
    const mount = async () => {
      el.replaceChildren();
      bonusScreen(el);
      await vi.waitFor(() => expect(el.querySelector('select[name="column"]')).not.toBeNull(), slow);
      const column = el.querySelector<HTMLSelectElement>('select[name="column"]')!;
      column.value = 'S';
      column.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(row().textContent).toContain('Santos'), slow);
    };

    await mount();
    await vi.waitFor(() => expect([...row().cells].map((c) => c.textContent)).toEqual(['Santos, Maria', '38', '6', '+6', '44']), slow);

    // With no bonus on record, the teacher confirms none was added before, or points could go in twice.
    expect(button().disabled).toBe(true);
    el.querySelector<HTMLInputElement>('input[name="first"]')!.click();
    window.showSaveFilePicker = async () => {
      throw new DOMException('', 'AbortError');
    };
    button().click();
    await vi.waitFor(() => expect(el.textContent).toContain('cancelled'), slow);
    expect(await cell(record.content, 'S8')).toBe(38);
    expect(await allBonuses()).toEqual([]);

    window.showSaveFilePicker = async () => backup as unknown as FileSystemFileHandle;
    await vi.waitFor(() => expect(button().disabled).toBe(false), slow);
    button().click();
    await vi.waitFor(() => expect(el.textContent).toContain('Added bonus'), slow);
    expect([await cell(record.content, 'S7'), await cell(record.content, 'S8')]).toEqual([50, 44]);
    expect(await allBonuses()).toMatchObject([{ base: 38, bonus: 6, written: 44 }]);
    expect(Buffer.from(backup.content).equals(Buffer.from(original))).toBe(true);

    await mount();
    await vi.waitFor(() => expect(el.textContent).toContain('Nothing to add'), slow);
    expect(button().disabled).toBe(true);

    // The old file put back from the backup: every changed score can be accepted at once.
    record.content = original.slice();
    await mount();
    await vi.waitFor(() => expect(row().textContent).toContain('score changed'), slow);
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Use current numbers for all')!.click();
    await vi.waitFor(() => expect([...row().cells].map((c) => c.textContent).slice(3)).toEqual(['+6', '44']), slow);

    // New quiz scores over the same column carry no bonus, so the points come back.
    const key: Mark[] = ['A'];
    state.quiz = { id: 'Exam', key };
    state.sheets = [
      { label: 'one.jpg', student: 'Santos, Maria', result: { answers: ['A'], grade: score(['A'], key), image: { w: 1, h: 1, data: new Uint8Array(1) }, centers: [] }, resolved: new Set() },
    ];
    const { saveMapping } = await import('../../store/mapping');
    await saveMapping({ workbookId: 'record.xlsx', quizId: 'Exam', term: 'prelim', col: 'S' });
    el.replaceChildren();
    writeScreen(el);
    await vi.waitFor(() => expect(button()).not.toBeNull(), slow);
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button().click();
    await vi.waitFor(() => expect(el.textContent).toContain('Wrote 1 score'), slow);
    expect(await allBonuses()).toEqual([]);
  });
});

test('acts on the current record', async () => {
  state.workbooks = await Promise.all(
    [['a.xlsx', 'Alice, Ann'], ['b.xlsx', 'Bravo, Ben']].map(async ([name, student]) => ({
      handle: (await recordFile(name, student)) as unknown as FileSystemFileHandle,
      name,
      term: 'prelim' as const,
      roster: [{ row: 8, name: student }],
    })),
  );
  state.current = 'b.xlsx';
  const el = document.createElement('section');
  bonusScreen(el);
  await vi.waitFor(() => expect(el.textContent).toContain('No attendance is recorded here for b.xlsx'), slow);
  state.current = '';
});
