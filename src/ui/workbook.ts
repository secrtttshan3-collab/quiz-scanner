// Choosing the class records and their term sheet, shared by the review, write, class-list, bonus and exam screens.
import { TERMS, readRoster, type Term } from '../excel/classRecord';
import { canWriteFiles, openWorkbooks } from '../excel/fileAccess';
import { listKeys } from '../store/mapping';
import { h } from './dom';
import { state, switchQuiz, type Workbook } from './state';

// Why a record could not be read for the chosen term, by record name. Module-level so it survives the
// screen redraw that follows an open or term change (the picker is rebuilt fresh on every redraw).
const rosterErrors = new Map<string, string>();

/** Reads every open record's roster for the term, keeping a record whose read fails (empty roster) and noting why. */
async function loadRosters(term: Term): Promise<void> {
  rosterErrors.clear();
  for (const wb of state.workbooks) {
    wb.term = term;
    try {
      wb.roster = await readRoster(await (await wb.handle.getFile()).arrayBuffer(), term);
    } catch (e) {
      wb.roster = [];
      rosterErrors.set(wb.name, (e as Error).message);
    }
  }
}

/** A dropdown for the single-file screens to pick which open record they act on; null unless two or more are open. */
export function recordChooser(onPick: (index: number) => void, current: number): HTMLElement | null {
  if (state.workbooks.length < 2) return null;
  const select = h('select', {}, ...state.workbooks.map((w, i) => h('option', { value: String(i), selected: i === current }, w.name)));
  select.addEventListener('change', () => onPick(Number(select.value)));
  return h('label', {}, 'Which record', select);
}

/** A dropdown of saved exams; choosing one makes it the current exam everywhere, then calls onChange. */
export function examPicker(onChange: () => void): HTMLElement {
  const select = h('select', { 'aria-label': 'Exam' });
  select.addEventListener('change', async () => {
    if (await switchQuiz(select.value)) onChange();
    else select.value = state.quiz?.id ?? '';
  });
  void listKeys().then((keys) =>
    select.replaceChildren(
      ...(keys.length
        ? keys.map(({ id, key }) => h('option', { value: id, selected: id === state.quiz?.id }, `${id} (${key.length})`))
        : [h('option', { disabled: true }, 'No saved exams')]),
    ),
  );
  return h('label', {}, 'Exam', select);
}

export function workbookPicker(onChange: () => void): HTMLElement {
  if (!state.workbooks.length && !canWriteFiles())
    return h('p', { class: 'warn' }, 'Opening the class record needs Chrome or Edge on a computer.');

  const error = h('span', { role: 'alert' });
  const attempt = async (action: () => Promise<void>) => {
    try {
      await action();
      onChange();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') error.textContent = ` ${(e as Error).message}`;
    }
  };

  const open = () =>
    attempt(async () => {
      const files = await openWorkbooks();
      if (!files.length) return;
      const term = state.workbooks[0]?.term ?? 'prelim';
      state.workbooks = files.map(({ handle }) => ({ handle, name: handle.name, term, roster: [] as Workbook['roster'] }));
      await loadRosters(term);
    });

  const openButton = h('button', { type: 'button', onclick: open }, 'Open class records');
  if (!state.workbooks.length) return h('p', {}, openButton, error);

  const term = h('select', {}, ...TERMS.map((t) => h('option', { value: t, selected: t === state.workbooks[0].term }, t)));
  term.addEventListener('change', () => attempt(() => loadRosters(term.value as Term)));

  const list = h(
    'ul',
    {},
    ...state.workbooks.map((wb, i) =>
      h(
        'li',
        {},
        `${wb.name} `,
        h('button', { type: 'button', onclick: () => attempt(async () => void state.workbooks.splice(i, 1)) }, 'Remove'),
      ),
    ),
  );

  const warnings = state.workbooks.flatMap((wb) => {
    const why = rosterErrors.get(wb.name);
    if (why) return [h('p', { class: 'warn' }, `${wb.name}: ${why}`)];
    if (!wb.roster.length) return [h('p', { class: 'warn' }, `${wb.name}: no student names in the “${wb.term}” sheet yet.`)];
    return [];
  });

  return h(
    'div',
    {},
    h('p', {}, 'Class records ', openButton),
    list,
    h('label', {}, 'Term sheet', term),
    error,
    ...warnings,
  );
}
