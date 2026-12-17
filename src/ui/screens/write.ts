import { TARGET_COLS, columnInfo, normalizeName, writeScores, type TargetCol, type Term, type WriteItem } from '../../excel/classRecord';
import { buildResultsFile, resultsFileName, type ResultsRecord } from '../../excel/resultsFile';
import { saveWorkbookWithBackup, writeError } from '../../excel/fileAccess';
import { getMapping, saveMapping } from '../../store/mapping';
import { allBonuses, saveBonuses } from '../../store/records';
import type { Screen } from '../app';
import { download, h } from '../dom';
import { state, writePlan, type Workbook, connectedRecords } from '../state';
import { workbookPicker } from '../workbook';

const block = (col: TargetCol) => (col === 'S' ? 'major exam' : col >= 'L' ? 'performance task' : 'class standing');

/** A freshly written score carries no attendance bonus, so the points become available again. */
export async function returnBonus(classId: string, term: Term, col: TargetCol, names: string[]): Promise<void> {
  const students = new Set(names.map(normalizeName));
  const used = (await allBonuses()).filter((b) => b.classId === classId && b.term === term && b.col === col && students.has(b.student));
  await saveBonuses([], used);
}

/** One results sheet per open record: its roster, the scores matched to it (keyed by normalized name), and the maximum. */
export function resultsFromState(workbooks: Workbook[], byRecord: Map<Workbook, WriteItem[]>, max: number): ResultsRecord[] {
  return workbooks.map((wb) => ({
    fileName: wb.name,
    roster: wb.roster,
    scores: new Map((byRecord.get(wb) ?? []).map((i) => [normalizeName(i.name), i.score])),
    max,
  }));
}

export const writeScreen: Screen = (el) => {
  let column: TargetCol | undefined; // chosen on this visit; otherwise the remembered one
  let message = '';
  let pass = 0;
  let left = false;

  const redraw = async () => {
    const current = ++pass;
    const quiz = state.quiz;
    const heading = h('h1', {}, 'Class record');
    if (!quiz || !state.sheets.length) {
      el.replaceChildren(heading, h('p', {}, 'Nothing to write yet. ', h('a', { href: '#/capture' }, 'Go to Scan')));
      return;
    }
    const books = connectedRecords();
    if (!books.length) {
      el.replaceChildren(heading, workbookPicker(redraw));
      return;
    }

    const col: TargetCol = column ?? (await getMapping(books[0].name, quiz.id))?.col ?? 'C';
    const max = quiz.key.length;
    const plan = writePlan(state.sheets);

    // Each name belongs to the one open record that holds it exactly once; none means off every roster, several a collision.
    const holders = (name: string) =>
      books.filter((wb) => wb.roster.filter((r) => normalizeName(r.name) === normalizeName(name)).length === 1);
    const byRecord = new Map<Workbook, WriteItem[]>();
    const unmatched: string[] = [];
    const collisions: string[] = [];
    for (const item of plan.items) {
      const where = holders(item.name);
      if (where.length === 0) unmatched.push(item.name);
      else if (where.length > 1) collisions.push(item.name);
      else byRecord.set(where[0], [...(byRecord.get(where[0]) ?? []), item]);
    }

    // A side export built from the in-memory rosters alone: never reads or writes the record, never
    // blocked, and leaves state.unsaved alone. Built before the file read so it survives a read failure.
    const downloadBtn = h('button', { type: 'button' }, 'Download results (Excel)');
    downloadBtn.addEventListener('click', async () => {
      try {
        const bytes = await buildResultsFile(resultsFromState(books, byRecord, max));
        download(resultsFileName(quiz.id), bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      } catch (e) {
        message = `Could not build the results file: ${(e as Error).message}`;
        redraw();
      }
    });

    // The column as it stands in each record that will be written, for the overwrite warning.
    let infos: { wb: Workbook; items: WriteItem[]; replaced: number; regraded: boolean; max0: number | null }[];
    try {
      infos = await Promise.all(
        [...byRecord].map(async ([wb, items]) => {
          const info = await columnInfo(await (await wb.handle.getFile()).arrayBuffer(), wb.term, col);
          const had = new Set(info.entries.map(normalizeName));
          return {
            wb,
            items,
            replaced: items.filter((i) => had.has(normalizeName(i.name))).length,
            regraded: info.max !== null && info.max !== max && info.entries.length > 0,
            max0: info.max,
          };
        }),
      );
    } catch (e) {
      el.replaceChildren(heading, workbookPicker(redraw), h('p', { class: 'warn' }, `Could not read the file: ${(e as Error).message}`), h('p', { role: 'status' }, message), downloadBtn);
      return;
    }
    if (left || current !== pass) return;

    const totalWritable = infos.reduce((n, x) => n + x.items.length, 0);
    const replacedTotal = infos.reduce((n, x) => n + x.replaced, 0);
    const regradedAny = infos.some((x) => x.regraded);
    const needsTick = replacedTotal > 0 || regradedAny;
    const blocked = plan.unresolved.length > 0 || plan.duplicates.length > 0 || totalWritable === 0;

    const select = h(
      'select',
      {},
      ...TARGET_COLS.map((c) => h('option', { value: c, selected: c === col }, `${c} (${block(c)})`)),
    );
    select.addEventListener('change', () => {
      column = select.value as TargetCol;
      message = '';
      redraw();
    });

    const overwrite = h('input', { type: 'checkbox' });
    const button = h(
      'button',
      { type: 'button', class: 'primary', disabled: blocked || needsTick },
      `Back up and write ${totalWritable} score${totalWritable === 1 ? '' : 's'}`,
    );
    overwrite.addEventListener('change', () => (button.disabled = blocked || !overwrite.checked));

    button.addEventListener('click', async () => {
      button.disabled = true;
      const wrote: string[] = [];
      const failed: string[] = [];
      const missedAll: string[] = [];
      const scoredNames: string[] = []; // names whose score actually landed this write
      let note = '';
      // Separate files cannot share a transaction, so each is written on its own and a failure leaves the rest.
      for (const { wb, items } of infos) {
        let missed: string[] = [];
        try {
          await saveWorkbookWithBackup(wb.handle, async (file) => {
            const result = await writeScores(file, wb.term, col, max, items);
            missed = result.unmatched;
            return result.bytes;
          });
          await saveMapping({ workbookId: wb.name, quizId: quiz.id, term: wb.term, col });
          await returnBonus(wb.name, wb.term, col, items.map((i) => i.name).filter((n) => !missed.includes(n))).catch(
            () => void (note = ' Some attendance points on these scores could not be returned.'),
          );
          const n = items.length - missed.length;
          wrote.push(`Wrote ${n} score${n === 1 ? '' : 's'} to ${wb.name} (${wb.term}, column ${col}).`);
          missedAll.push(...missed);
          scoredNames.push(...items.filter((i) => !missed.includes(i.name)).map((i) => i.name));
        } catch (e) {
          failed.push(`${wb.name}: ${writeError(e)}`);
        }
      }
      for (const name of scoredNames) {
        state.scored.add(normalizeName(name));
        for (const s of state.sheets) if (s.student === name) s.written = true;
      }
      state.unsaved = plan.unassigned.length + unmatched.length + collisions.length + missedAll.length + failed.length > 0;
      message = [
        ...wrote,
        failed.length ? `Not written — ${failed.join('; ')}.` : '',
        collisions.length ? `On two open records, not written: ${collisions.join('; ')}.` : '',
        unmatched.length ? `On no open record, not written: ${unmatched.join('; ')}.` : '',
        missedAll.length ? `No longer on the roster, not written: ${missedAll.join('; ')}.` : '',
        wrote.length ? 'Open the files in Excel to see the updated grades.' : '',
        note,
      ]
        .filter(Boolean)
        .join(' ');
      redraw();
    });

    const warn = (text: string, names: string[]) => names.length > 0 && h('p', { class: 'warn' }, `${text}: ${names.join('; ')}`);
    const inUse = infos.filter((x) => x.replaced > 0).map((x) => x.wb.name);

    el.replaceChildren(
      ...[
        heading,
        h('p', { role: 'status' }, message),
        workbookPicker(redraw),
        h('label', {}, 'Score column', select),
        h('p', {}, `${quiz.id}: row 7 (maximum) of column ${col} will be ${max}.`),
        ...infos
          .filter((x) => x.max0 !== null && x.max0 !== max)
          .map((x) => h('p', { class: 'warn' }, `${x.wb.name}: column ${col} currently has a maximum of ${x.max0}.`)),
        needsTick &&
          h(
            'p',
            { class: 'warn' },
            h(
              'label',
              {},
              overwrite,
              `Column ${col} is already in use${inUse.length ? ` in ${inUse.join(', ')}` : ''}: ${replacedTotal} entr${replacedTotal === 1 ? 'y' : 'ies'} will be replaced` +
                (regradedAny ? `, and other entries will be graded out of ${max}` : '') +
                '. Continue.',
            ),
          ),
        warn('Check the flagged items or set in Review first', plan.unresolved),
        warn('Two sheets are assigned to', plan.duplicates),
        warn('On two open records, will not be written', collisions),
        warn('On no open record, will not be written', unmatched),
        warn('No student chosen, will not be written', plan.unassigned),
        ...infos.map(({ wb, items }) =>
          h('div', {}, h('p', {}, `${wb.name}:`), h('ul', {}, ...items.map((i) => h('li', {}, `${i.name}: ${i.score} / ${max}`)))),
        ),
        button,
        downloadBtn,
        state.sheets.some((s) => s.written) &&
          h('button', { type: 'button', onclick: () => { state.sheets = state.sheets.filter((s) => !s.written); redraw(); } }, 'Done with this batch'),
      ].filter((n): n is HTMLElement => !!n),
    );
  };

  redraw();
  return () => {
    left = true;
  };
};
