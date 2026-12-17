// Writes scores from the downloaded online-exam spreadsheet into the class record.
import { readExamFile, type Attempt } from '../../examFile';
import { TARGET_COLS, columnInfo, normalizeName, writeScores, type TargetCol } from '../../excel/classRecord';
import { saveWorkbookWithBackup } from '../../excel/fileAccess';
import { getMapping, saveMapping } from '../../store/mapping';
import type { Screen } from '../app';
import { h } from '../dom';
import { state, recordIndex } from '../state';
import { recordChooser, workbookPicker } from '../workbook';
import { returnBonus } from './write';

export const examScreen: Screen = (el) => {
  let data: Awaited<ReturnType<typeof readExamFile>> | undefined;
  let examId = '';
  let section = '';
  let column: TargetCol | undefined;
  let chosen = new Map<Attempt, string>(); // students picked by hand
  let ticked = new Map<Attempt, boolean>(); // ticks the teacher changed
  let message = '';
  let pass = 0;
  let left = false;
  let activeName: string | undefined; // the record this screen acts on, tracked by name so a picker Remove of another record keeps it
  const activeIndex = () => {
    const i = recordIndex(activeName);
    // Stay on this record when an earlier one reconnects: moving would drop what was being edited.
    if (!state.workbooks[i]?.restored) activeName = state.workbooks[i]?.name;
    return i;
  };

  const reset = () => {
    chosen = new Map();
    ticked = new Map();
    message = '';
  };

  const picker = h('input', { type: 'file', accept: '.xlsx' });
  picker.addEventListener('change', async () => {
    const file = picker.files?.[0];
    if (!file) return;
    reset();
    try {
      data = await readExamFile(await file.arrayBuffer());
      examId = data.exams[0]?.id ?? '';
      section = '';
      column = undefined;
    } catch (e) {
      data = undefined;
      message = `Could not read the exam file: ${(e as Error).message}`;
    }
    redraw();
  });

  const redraw = async () => {
    const current = ++pass;
    const top = [
      h('h1', {}, 'Online exam'),
      h('p', { role: 'status' }, message),
      h('p', {}, 'In your exam’s Google Sheet choose File → Download → Microsoft Excel (.xlsx), then pick that file here.'),
      h('label', {}, 'Exam spreadsheet', picker),
    ];
    const wb = state.workbooks[activeIndex()];
    if (!data || !wb || wb.restored) {
      el.replaceChildren(...top, workbookPicker(redraw));
      return;
    }
    if (!data.exams.length) {
      el.replaceChildren(...top, h('p', { class: 'warn' }, 'No exam in this file has any results yet.'));
      return;
    }

    const ofExam = data.attempts.filter((a) => a.examId === examId);
    const sections = [...new Set(ofExam.map((a) => a.section))].sort();
    if (!sections.includes(section)) section = sections[0] ?? '';
    const attempts = ofExam.filter((a) => a.section === section).sort((a, b) => a.name.localeCompare(b.name));

    let col: TargetCol;
    let info: { max: number | null; entries: string[] };
    try {
      col = column ?? (await getMapping(wb.name, `exam:${examId}`))?.col ?? 'C';
      info = await columnInfo(await (await wb.handle.getFile()).arrayBuffer(), wb.term, col);
    } catch (e) {
      el.replaceChildren(...top, workbookPicker(redraw), h('p', { class: 'warn' }, `Could not read the file: ${(e as Error).message}`));
      return;
    }
    if (left || current !== pass) return;

    // Names that appear twice on the roster cannot be written, so they are not offered.
    const counts = new Map<string, number>();
    for (const r of wb.roster) counts.set(normalizeName(r.name), (counts.get(normalizeName(r.name)) ?? 0) + 1);
    const names = wb.roster.map((r) => r.name).filter((n) => counts.get(normalizeName(n)) === 1);
    const byKey = new Map(names.map((n) => [normalizeName(n), n]));

    const rows = attempts.map((a) => {
      const picked = chosen.get(a) ?? byKey.get(normalizeName(a.name)) ?? '';
      const student = byKey.get(normalizeName(picked)) ?? '';
      return { a, student };
    });
    const submissions = new Map<string, number>();
    for (const r of rows) submissions.set(r.student, (submissions.get(r.student) ?? 0) + 1);

    const plan = rows.map(({ a, student }) => {
      const whole = a.score !== null && Number.isInteger(a.score) && a.score >= 0 && a.score <= a.total;
      const writable = whole && student !== '';
      const note = [
        !a.submitted && 'not submitted',
        a.locked && 'locked',
        a.score === null ? 'no score' : !whole && 'not a whole number within the total',
        submissions.get(student)! > 1 && student && 'more than one submission',
      ]
        .filter(Boolean)
        .join(', ');
      return { a, student, writable, note, on: writable && (ticked.get(a) ?? !note) };
    });

    const items = plan.filter((p) => p.on).map((p) => ({ name: p.student, score: p.a.score!, total: p.a.total }));
    const duplicates = [...new Set(items.map((i) => i.name).filter((n, i, all) => all.indexOf(n) !== i))];
    const totals = [...new Set(items.map((i) => i.total))];
    const max = totals[0] ?? 0;
    const blocked = !items.length || duplicates.length > 0 || totals.length > 1;

    const select = <T extends string>(label: string, options: [T, string][], value: T, set: (v: T) => void) => {
      const box = h('select', {}, ...options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
      box.addEventListener('change', () => {
        set(box.value as T);
        redraw();
      });
      return h('label', {}, label, box);
    };

    const had = new Set(info.entries.map(normalizeName));
    const replaced = items.filter((i) => had.has(normalizeName(i.name))).length;
    const regraded = items.length > 0 && info.max !== null && info.max !== max && info.entries.length > 0;
    const needsTick = replaced > 0 || regraded;

    const overwrite = h('input', { type: 'checkbox' });
    const button = h(
      'button',
      { type: 'button', class: 'primary', disabled: blocked || needsTick },
      `Back up and write ${items.length} score${items.length === 1 ? '' : 's'}`,
    );
    overwrite.addEventListener('change', () => (button.disabled = blocked || !overwrite.checked));
    button.addEventListener('click', async () => {
      button.disabled = true;
      const term = wb.term;
      let missed: string[] = [];
      let note = '';
      try {
        await saveWorkbookWithBackup(wb.handle, async (file) => {
          const result = await writeScores(file, term, col, max, items);
          missed = result.unmatched;
          return result.bytes;
        });
        await saveMapping({ workbookId: wb.name, quizId: `exam:${examId}`, term, col });
        await returnBonus(wb.name, term, col, items.map((i) => i.name).filter((n) => !missed.includes(n))).catch(
          () => void (note = ' The attendance points on these scores could not be returned.'),
        );
        const written = items.length - missed.length;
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

    const table = h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ...['Write', 'Name in exam', 'Score', 'Student in class record', 'Note'].map((t) => h('th', {}, t)))),
      h(
        'tbody',
        {},
        ...plan.map(({ a, student, writable, note, on }) => {
          const tick = h('input', { type: 'checkbox', checked: on, disabled: !writable, 'aria-label': `Write ${a.name}` });
          tick.addEventListener('change', () => {
            ticked.set(a, tick.checked);
            message = '';
            redraw();
          });
          const who = h(
            'select',
            { 'aria-label': `Student for ${a.name}` },
            h('option', { value: '' }, 'Not chosen'),
            ...names.map((n) => h('option', { value: n, selected: n === student }, n)),
          );
          who.addEventListener('change', () => {
            chosen.set(a, who.value);
            message = '';
            redraw();
          });
          const shown = a.score === null ? '' : `${a.score} / ${a.total}`;
          return h('tr', {}, h('td', {}, tick), h('td', {}, a.name), h('td', {}, shown), h('td', {}, who), h('td', {}, note));
        }),
      ),
    );

    el.replaceChildren(
      ...[
        ...top,
        select('Exam', data.exams.map((e) => [e.id, e.title]), examId, (v) => {
          examId = v;
          column = undefined;
          reset();
        }),
        select('Section', sections.map((s) => [s, s || '(no section)']), section, (v) => {
          section = v;
          reset();
        }),
        workbookPicker(redraw),
        recordChooser((i) => ((activeName = state.workbooks[i]?.name), (message = ''), redraw()), activeIndex()),
        select('Score column', TARGET_COLS.map((c) => [c, c]), col, (v) => {
          column = v;
          message = '';
        }),
        items.length > 0 && totals.length === 1 && h('p', {}, `Row 7 (maximum) of column ${col} will be ${max}.`),
        h('div', { class: 'scroll' }, table),
        duplicates.length > 0 && h('p', { class: 'warn' }, `Two ticked scores for: ${duplicates.join('; ')}`),
        totals.length > 1 && h('p', { class: 'warn' }, `The ticked scores have different totals (${totals.join(', ')}).`),
        needsTick &&
          h(
            'p',
            { class: 'warn' },
            h(
              'label',
              {},
              overwrite,
              `Column ${col} is already in use: ${replaced} of the ticked students have an entry that will be replaced` +
                (regraded ? `, and other entries will be graded out of ${max}` : '') +
                '. Continue.',
            ),
          ),
        button,
      ].filter((n): n is HTMLElement => !!n),
    );
  };

  redraw();
  return () => {
    left = true;
  };
};
