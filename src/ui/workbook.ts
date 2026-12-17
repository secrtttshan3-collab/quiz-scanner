// Choosing the class records and their term sheet, shared by the review, write, class-list, bonus and exam screens.
import { TERMS, readRoster, type Term } from '../excel/classRecord';
import { canWriteFiles, openWorkbooks, writeError } from '../excel/fileAccess';
import { forgetFile, rememberFiles } from '../store/files';
import { listKeys } from '../store/mapping';
import { importRoster } from '../store/records';
import { h } from './dom';
import { connectedRecords, state, switchQuiz, type Workbook } from './state';

// Why a record could not be read for the chosen term, by record name. Module-level so it survives the
// screen redraw that follows an open or term change (the picker is rebuilt fresh on every redraw).
const rosterErrors = new Map<string, string>();

/** Reads every open record's roster for the term, keeping a record whose read fails (empty roster) and noting why. */
async function loadRosters(term: Term): Promise<void> {
  rosterErrors.clear();
  for (const wb of state.workbooks) {
    wb.term = term;
    if (wb.restored) continue; // reading would fail until the browser is asked again
    try {
      wb.roster = await readRoster(await (await wb.handle.getFile()).arrayBuffer(), term);
    } catch (e) {
      wb.roster = [];
      rosterErrors.set(wb.name, (e as Error).message);
    }
  }
}

/** Saves the names for Attendance. A failure here never stops the record opening; reading it reports its own. */
const saveNames = async (handle: FileSystemFileHandle) => {
  try {
    await importRoster(await handle.getFile());
  } catch {
    // storage unavailable, or a file that loadRosters will warn about
  }
};

const currentTerm = (): Term => state.workbooks[0]?.term ?? 'prelim';

/** Picks class records, adds them to the list and remembers them. Returns the names opened. */
export async function openRecords(): Promise<string[]> {
  const handles = (await openWorkbooks()).map((f) => f.handle);
  if (!handles.length) return [];
  const term = currentTerm();
  for (const handle of handles) {
    const wb: Workbook = { handle, name: handle.name, term, roster: [] };
    const i = state.workbooks.findIndex((w) => w.name === handle.name);
    if (i < 0) state.workbooks.push(wb);
    else state.workbooks[i] = wb;
  }
  await rememberFiles(handles).catch(() => {}); // private windows have no storage
  for (const handle of handles) await saveNames(handle);
  await loadRosters(term);
  return handles.map((h) => h.name);
}

async function reconnect(): Promise<void> {
  const granted: Workbook[] = [];
  const refused = new Map<string, string>();
  // Ask for every permission before reading anything: the browser only prompts shortly after the click.
  for (const wb of state.workbooks.filter((w) => w.restored)) {
    try {
      if ((await wb.handle.requestPermission({ mode: 'readwrite' })) === 'granted') granted.push(wb);
      else refused.set(wb.name, 'permission was not given');
    } catch (e) {
      refused.set(wb.name, writeError(e));
    }
  }
  for (const wb of granted) {
    delete wb.restored;
    await saveNames(wb.handle);
  }
  await loadRosters(currentTerm());
  for (const [name, why] of refused) rosterErrors.set(name, why);
}

/** A dropdown for the single-file screens to pick which open record they act on; null unless two or more are open. */
export function recordChooser(onPick: (index: number) => void, current: number): HTMLElement | null {
  if (connectedRecords().length < 2) return null;
  const options = state.workbooks.flatMap((w, i) => (w.restored ? [] : [h('option', { value: String(i), selected: i === current }, w.name)]));
  const select = h('select', {}, ...options);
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

  const openButton = h('button', { type: 'button', onclick: () => attempt(async () => void (await openRecords())) }, 'Open class records');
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
        h(
          'button',
          {
            type: 'button',
            onclick: () =>
              attempt(async () => {
                await forgetFile(wb.name).catch(() => {});
                state.workbooks.splice(i, 1);
              }),
          },
          'Remove',
        ),
      ),
    ),
  );

  const warnings = state.workbooks.flatMap((wb) => {
    const why = rosterErrors.get(wb.name);
    if (why) return [h('p', { class: 'warn' }, `${wb.name}: ${why}`)];
    if (wb.restored) return [h('p', { class: 'warn' }, `${wb.name}: click “Reconnect class records” to use it.`)];
    if (!wb.roster.length) return [h('p', { class: 'warn' }, `${wb.name}: no student names in the “${wb.term}” sheet yet.`)];
    return [];
  });

  return h(
    'div',
    {},
    h('p', {}, 'Class records ', openButton),
    list,
    ...(state.workbooks.some((w) => w.restored)
      ? [h('button', { type: 'button', class: 'primary', onclick: () => attempt(reconnect) }, 'Reconnect class records')]
      : []),
    h('label', {}, 'Term sheet', term),
    error,
    ...warnings,
  );
}
