import { TARGET_COLS, columnInfo, normalizeName, writeScores, type TargetCol, type Term } from '../../excel/classRecord';
import { saveWorkbookWithBackup } from '../../excel/fileAccess';
import { getMapping, saveMapping } from '../../store/mapping';
import { allBonuses, saveBonuses } from '../../store/records';
import type { Screen } from '../app';
import { h } from '../dom';
import { state, writePlan } from '../state';
import { workbookPicker } from '../workbook';

const block = (col: TargetCol) => (col === 'S' ? 'major exam' : col >= 'L' ? 'performance task' : 'class standing');

/** A freshly written score carries no attendance bonus, so the points become available again. */
export async function returnBonus(classId: string, term: Term, col: TargetCol, names: string[]): Promise<void> {
  const students = new Set(names.map(normalizeName));
  const used = (await allBonuses()).filter((b) => b.classId === classId && b.term === term && b.col === col && students.has(b.student));
  await saveBonuses([], used);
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
    const wb = state.workbooks[0]; // shortcut: first record only, routed in Task 3
    if (!wb) {
      el.replaceChildren(heading, workbookPicker(redraw));
      return;
    }

    let col: TargetCol;
    let info: { max: number | null; entries: string[] };
    try {
      col = column ?? (await getMapping(wb.name, quiz.id))?.col ?? 'C';
      info = await columnInfo(await (await wb.handle.getFile()).arrayBuffer(), wb.term, col);
    } catch (e) {
      el.replaceChildren(heading, workbookPicker(redraw), h('p', { class: 'warn' }, `Could not read the file: ${(e as Error).message}`));
      return;
    }
    if (left || current !== pass) return;

    const plan = writePlan(state.sheets);
    const onRoster = (name: string) => wb.roster.filter((r) => normalizeName(r.name) === normalizeName(name)).length === 1;
    const writable = plan.items.filter((i) => onRoster(i.name));
    const unmatched = plan.items.filter((i) => !onRoster(i.name)).map((i) => i.name);
    const max = quiz.key.length;
    const blocked = plan.unresolved.length > 0 || plan.duplicates.length > 0 || writable.length === 0;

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

    // Ask only when something would be lost: an entry replaced, or others re-graded under a new maximum.
    const had = new Set(info.entries.map(normalizeName));
    const replaced = writable.filter((i) => had.has(normalizeName(i.name))).length;
    const regraded = info.max !== null && info.max !== max && info.entries.length > 0;
    const needsTick = replaced > 0 || regraded;

    const overwrite = h('input', { type: 'checkbox' });
    const button = h(
      'button',
      { type: 'button', class: 'primary', disabled: blocked || needsTick },
      `Back up and write ${writable.length} score${writable.length === 1 ? '' : 's'}`,
    );
    overwrite.addEventListener('change', () => (button.disabled = blocked || !overwrite.checked));

    button.addEventListener('click', async () => {
      button.disabled = true;
      const term = wb.term;
      let missed: string[] = [];
      let note = '';
      try {
        await saveWorkbookWithBackup(wb.handle, async (file) => {
          const result = await writeScores(file, term, col, max, writable);
          missed = result.unmatched;
          return result.bytes;
        });
        await saveMapping({ workbookId: wb.name, quizId: quiz.id, term, col });
        await returnBonus(wb.name, term, col, writable.map((i) => i.name).filter((n) => !missed.includes(n))).catch(
          () => void (note = ' The attendance points on these scores could not be returned.'),
        );
        const written = writable.length - missed.length;
        state.unsaved = plan.unassigned.length + unmatched.length + missed.length > 0;
        message =
          `Wrote ${written} score${written === 1 ? '' : 's'} to ${term}, column ${col}.` +
          (missed.length ? ` Not written (no longer on the roster): ${missed.join('; ')}.` : '') +
          ' Open the file in Excel to see the updated grades.' +
          note;
      } catch (e) {
        const { name, message: why } = e as Error;
        message =
          name === 'SecurityError'
            ? 'Nothing was written. Click the button again.'
            : name === 'AbortError'
              ? 'Cancelled. Nothing was written.'
              : `Nothing was written: ${why}. If the file is open in Excel, close it and try again.`;
      }
      redraw();
    });

    const warn = (text: string, names: string[]) => names.length > 0 && h('p', { class: 'warn' }, `${text}: ${names.join('; ')}`);

    el.replaceChildren(
      ...[
        heading,
        h('p', { role: 'status' }, message),
        workbookPicker(redraw),
        h('label', {}, 'Score column', select),
        h('p', {}, `${quiz.id}: row 7 (maximum) of column ${col} will be ${max}.`),
        info.max !== null && info.max !== max && h('p', { class: 'warn' }, `Column ${col} currently has a maximum of ${info.max}.`),
        needsTick &&
          h(
            'p',
            { class: 'warn' },
            h(
              'label',
              {},
              overwrite,
              `Column ${col} is already in use: ${replaced} of the students below have an entry that will be replaced` +
                (regraded ? `, and other entries will be graded out of ${max}` : '') +
                '. Continue.',
            ),
          ),
        warn('Check the flagged items or set in Review first', plan.unresolved),
        warn('Two sheets are assigned to', plan.duplicates),
        warn('Not on this term’s roster (or the name appears twice), will not be written', unmatched),
        warn('No student chosen, will not be written', plan.unassigned),
        h('ul', {}, ...writable.map((i) => h('li', {}, `${i.name}: ${i.score} / ${max}`))),
        button,
      ].filter((n): n is HTMLElement => !!n),
    );
  };

  redraw();
  return () => {
    left = true;
  };
};
