// Adds attendance points to a quiz or exam column of the class record.
import { pointsEarned } from '../../attendance';
import { BONUS_COLS, applyPlan, planBonus, type BonusRow } from '../../bonus';
import { columnCells, normalizeName, writeScores, type TargetCol } from '../../excel/classRecord';
import { saveWorkbookWithBackup } from '../../excel/fileAccess';
import { allBonuses, allMeetings, backupStatus, saveBonuses } from '../../store/records';
import type { Screen } from '../app';
import { h } from '../dom';
import { state } from '../state';
import { recordChooser, workbookPicker } from '../workbook';

const REASONS: Record<Exclude<BonusRow['status'], 'ok'>, string> = {
  'no-score': 'no score, skipped',
  'not-whole': 'not a whole number, skipped',
  'over-max': 'outside 0 to the maximum, skipped',
  changed: 'score changed since the bonus was added, skipped',
  duplicate: 'two students with this name, skipped',
};

export const bonusScreen: Screen = (el) => {
  let col: TargetCol = 'C';
  let limit = '';
  let fresh = new Set<string>();
  let message = '';
  let confirmedFirst = ''; // the class and term the teacher says never had a bonus
  let pass = 0;
  let left = false;
  let activeName: string | undefined; // the record this screen acts on, tracked by name so a picker Remove of another record keeps it
  const activeIndex = () => {
    const i = state.workbooks.findIndex((w) => w.name === activeName);
    return i < 0 ? 0 : i;
  };

  const redraw = async () => {
    const current = ++pass;
    const heading = h('h1', {}, 'Attendance bonus');
    const wb = state.workbooks[activeIndex()];
    if (!wb) {
      el.replaceChildren(heading, workbookPicker(redraw));
      return;
    }
    const { term } = wb;
    const where = { classId: wb.name, term, col };
    const most = limit === '' ? null : Math.max(0, Math.floor(Number(limit)) || 0);

    /** The plan for a given state of the file, with attendance and used points as they are now. */
    const plan = async (buf: ArrayBuffer) => {
      const [{ max, cells }, meetings, bonuses] = await Promise.all([columnCells(buf, term, where.col), allMeetings(), allBonuses()]);
      const entries = bonuses.filter((b) => b.classId === wb.name && b.term === term);
      const recorded = meetings.filter((m) => m.classId === wb.name && m.term === term).length;
      const earned = (name: string) => pointsEarned(meetings, wb.name, term, name);
      const rows = max === null ? [] : planBonus({ cells, max, col: where.col, limit: most, earned, entries, fresh });
      const applied = applyPlan(rows, where);
      const returned = applied.drop.some((d) => entries.some((e) => e.col === d.col && e.student === d.student));
      return { max, rows, recorded, applied, history: entries.length > 0, pending: applied.items.length > 0 || returned };
    };

    let now: Awaited<ReturnType<typeof plan>>;
    try {
      now = await plan(await (await wb.handle.getFile()).arrayBuffer());
    } catch (e) {
      el.replaceChildren(heading, workbookPicker(redraw), h('p', { class: 'warn' }, `Could not read: ${(e as Error).message}`));
      return;
    }
    if (left || current !== pass) return;

    const column = h(
      'select',
      { name: 'column' },
      ...BONUS_COLS.map((c) => h('option', { value: c, selected: c === col }, c === 'S' ? 'S (major exam)' : `${c} (class standing)`)),
    );
    column.addEventListener('change', () => {
      col = column.value as TargetCol;
      fresh = new Set();
      message = '';
      redraw();
    });
    const cap = h('input', { name: 'limit', type: 'number', min: 0, value: limit, placeholder: 'no limit' });
    cap.addEventListener('change', () => {
      limit = cap.value;
      message = '';
      redraw();
    });

    // Without a record of earlier bonuses (new or cleared browser), a bonused score looks like a plain one.
    const here = JSON.stringify([wb.name, term]);
    const unsure = now.pending && !now.history && confirmedFirst !== here;
    const first = h('input', { type: 'checkbox', name: 'first', checked: confirmedFirst === here });
    const button = h('button', { type: 'button', class: 'primary', disabled: !now.pending || unsure }, 'Back up and add bonus');
    first.addEventListener('change', () => {
      confirmedFirst = first.checked ? here : '';
      button.disabled = !now.pending || !first.checked;
    });
    button.addEventListener('click', async () => {
      button.disabled = true;
      let done: ReturnType<typeof applyPlan> | undefined;
      let missed: string[] = [];
      try {
        // Planned again from the file as it is at this moment, so an edit made in Excel is not overwritten.
        await saveWorkbookWithBackup(wb.handle, async (file) => {
          const { max, applied } = await plan(file);
          if (max === null) throw new Error(`Column ${where.col} has no maximum in row 7`);
          const result = await writeScores(file, term, where.col, max, applied.items, true);
          done = applied;
          missed = result.unmatched;
          return result.bytes;
        });
      } catch (e) {
        const { name, message: why } = e as Error;
        message =
          name === 'SecurityError'
            ? 'Nothing was written. Click the button again.'
            : name === 'AbortError'
              ? 'Cancelled. Nothing was written.'
              : `Nothing was written: ${why}. If the file is open in Excel, close it and try again.`;
        return redraw();
      }
      try {
        const gone = new Set(missed.map(normalizeName));
        await saveBonuses(
          done!.keep.filter((b) => !gone.has(b.student)),
          done!.drop.filter((b) => !gone.has(b.student)),
        );
        const count = done!.items.length - missed.length;
        message = `Added bonus: ${count} score${count === 1 ? '' : 's'} updated in ${term}, column ${where.col}. Save a backup now on the Attendance screen.`;
        fresh = new Set();
      } catch {
        message = 'Scores were written but the points could not be recorded. Do not run this again; restore the backup file.';
      }
      redraw();
    });

    const rows = now.rows.map((r) => {
      const tick = h('input', { type: 'checkbox' });
      tick.addEventListener('change', () => {
        fresh.add(r.name);
        redraw();
      });
      return h(
        'tr',
        {},
        h('td', {}, r.name),
        h('td', {}, r.current === null ? '' : String(r.current)),
        h('td', {}, String(r.left)),
        h('td', {}, r.status === 'ok' ? `+${r.bonus}` : ''),
        h(
          'td',
          {},
          r.status === 'ok' ? String(r.written) : REASONS[r.status],
          r.status === 'changed' && h('label', {}, tick, 'Use current number as the score'),
        ),
      );
    });
    const table = h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ...['Name', 'Score', 'Points left', 'Bonus', 'Written'].map((t) => h('th', {}, t)))),
      h('tbody', {}, ...rows),
    );

    el.replaceChildren(
      ...([
        heading,
        h('p', { role: 'status' }, message),
        workbookPicker(redraw),
        recordChooser((i) => ((activeName = state.workbooks[i]?.name), (message = ''), redraw()), activeIndex()),
        backupStatus().stale && h('p', { class: 'warn' }, 'Attendance has changed since the last backup. Save one on the Attendance screen.'),
        h('label', {}, 'Score column', column),
        h('label', {}, 'At most this many points per student', cap),
        !now.recorded && h('p', { class: 'warn' }, `No attendance is recorded here for ${wb.name}, ${term}.`),
        now.max === null
          ? h('p', { class: 'warn' }, `Column ${col} has no maximum in row 7, so there is nothing to add to.`)
          : h('p', {}, `Maximum of column ${col}: ${now.max}.`),
        now.rows.some((r) => r.status === 'changed') &&
          h(
            'p',
            {},
            h(
              'button',
              {
                type: 'button',
                onclick: () => {
                  now.rows.filter((r) => r.status === 'changed').forEach((r) => fresh.add(r.name));
                  redraw();
                },
              },
              'Use current numbers for all',
            ),
            ' Only if these scores carry no bonus any more.',
          ),
        h('div', { class: 'scroll' }, table),
        !now.pending && h('p', {}, 'Nothing to add.'),
        now.pending &&
          !now.history &&
          h(
            'p',
            { class: 'warn' },
            h(
              'label',
              {},
              first,
              'This device has no record of any bonus for this class and term. I have not added one before. (If you have, open your latest backup first.)',
            ),
          ),
        button,
      ].filter(Boolean) as HTMLElement[]),
    );
  };

  redraw();
  return () => {
    left = true;
  };
};
