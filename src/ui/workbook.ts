// The opened class records, the current one and the term: every change goes through the actions here.
import { TERMS, readRoster, type Term } from '../excel/classRecord';
import { canWriteFiles, openWorkbooks, writeError } from '../excel/fileAccess';
import { forgetFile, rememberFiles, rememberedFiles } from '../store/files';
import { listKeys } from '../store/mapping';
import { recall, remember } from '../store/openRecords';
import { importRoster } from '../store/records';
import { h } from './dom';
import { connectedRecords, currentRecord, state, switchQuiz, type Workbook } from './state';

// Why a record could not be read for the chosen term, by record name. Module-level so it survives the
// screen redraw that follows an open or term change (the picker is rebuilt fresh on every redraw).
const rosterErrors = new Map<string, string>();

/** Reads every open record's roster for the term, keeping a record whose read fails (empty roster) and noting why. */
async function loadRosters(): Promise<void> {
  for (const wb of state.workbooks) {
    const term = state.term;
    wb.term = term;
    rosterErrors.delete(wb.name);
    if (wb.restored) continue; // reading would fail until the browser is asked again
    let roster: Workbook['roster'] = [];
    let why = '';
    try {
      roster = await readRoster(await (await wb.handle.getFile()).arrayBuffer(), term);
    } catch (e) {
      why = (e as Error).message;
    }
    if (term !== state.term) continue; // the term changed while reading; that change reads it again
    wb.roster = roster;
    if (why) rosterErrors.set(wb.name, why);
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

const listeners = new Set<(currentChanged: boolean) => void>();
let notice = '';
let actions = 0; // lets the start-up restore see that the teacher has acted meanwhile

/** Calls fn after every change; currentChanged says the current record or the term is now another one. */
export function onRecordsChange(fn: (currentChanged: boolean) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The last refusal or error, until the next action. */
export const recordNotice = (): string => notice;

/** The read error or empty-sheet warning of every listed record. */
export const recordWarnings = (): string[] =>
  state.workbooks.flatMap((wb) => {
    const why = rosterErrors.get(wb.name);
    if (why) return [`${wb.name}: ${why}`];
    if (wb.restored) return [`${wb.name}: click “Reconnect class records” to use it.`];
    if (!wb.roster.length) return [`${wb.name}: no student names in the “${wb.term}” sheet yet.`];
    return [];
  });

const currentKey = () => `${currentRecord()?.name ?? ''}|${state.term}`;

/** Tells the listeners; a current roster that has arrived since they last heard counts as a change. */
function notify(changed: boolean): void {
  const current = currentRecord();
  if (current?.unseen && current.roster.length) {
    delete current.unseen;
    changed = true;
  }
  listeners.forEach((fn) => fn(changed));
}

/** Runs one change, remembers where it left things and tells the listeners. */
async function change(action: () => unknown): Promise<void> {
  const before = currentKey();
  notice = '';
  actions++;
  try {
    await action(); // nothing is awaited before this: permission prompts need the click that led here
  } catch (e) {
    if ((e as Error).name !== 'AbortError') notice = (e as Error).message;
    throw e;
  } finally {
    // a lost remember only costs a re-open next visit
    await remember({ current: state.current, term: state.term }).catch(() => {});
    notify(currentKey() !== before);
  }
}

/** Picks class records, adds them to the list and remembers them. Returns the names opened. */
export async function openRecords(): Promise<string[]> {
  const opened: FileSystemFileHandle[] = [];
  await change(async () => {
    const hadCurrent = !!currentRecord(); // asked before the list grows
    for (const { handle } of await openWorkbooks()) {
      const i = state.workbooks.findIndex((w) => w.name === handle.name);
      // Names are the record ids for attendance and bonuses, so two files may not share one.
      const same = i < 0 || (await handle.isSameEntry(state.workbooks[i].handle));
      if (!same) {
        notice = `${handle.name} is already open from another folder. Rename one of the files first.`;
        continue;
      }
      const wb: Workbook = { handle, name: handle.name, term: state.term, roster: [] };
      const at = state.workbooks.findIndex((w) => w.name === handle.name); // the list may have changed during the await
      if (at < 0) state.workbooks.push(wb);
      else state.workbooks[at] = wb;
      opened.push(handle);
    }
    if (!opened.length) return;
    if (!hadCurrent) state.current = opened[0].name;
    await rememberFiles(opened).catch(() => {}); // private windows have no storage
    for (const handle of opened) await saveNames(handle);
    await loadRosters();
  });
  return opened.map((h) => h.name);
}

/** openRecords for callers that show recordNotice() instead of catching. */
export const addRecords = (): Promise<void> => openRecords().then(() => {}, () => {});

export const removeRecord = (name: string) =>
  change(async () => {
    await forgetFile(name).catch(() => {});
    rosterErrors.delete(name);
    state.workbooks = state.workbooks.filter((w) => w.name !== name);
    if (state.current === name) state.current = connectedRecords()[0]?.name ?? '';
  });

export const pickRecord = (name: string) => change(() => void (state.current = name));

export const setTerm = (term: Term) =>
  change(() => {
    state.term = term;
    return loadRosters();
  });

/** Lists the records opened before, once at start. Unless the browser kept every permission, they wait for Reconnect. */
export async function restoreRecords(): Promise<void> {
  // Not through change(): a failed recall must not overwrite what is stored.
  const start = actions;
  const last = await recall();
  if (last && actions === start) ({ current: state.current, term: state.term } = last);
  const found = await rememberedFiles();
  const answers = await Promise.all(found.map(async (h) => h.queryPermission({ mode: 'readwrite' })).map((p) => p.catch(() => 'prompt')));
  // Filtered only now: the teacher may have opened one of them while the browser was answering.
  const handles = found.filter((h) => !state.workbooks.some((w) => w.name === h.name));
  const before = currentKey();
  const granted = answers.every((a) => a === 'granted');
  for (const handle of handles)
    state.workbooks.push({ handle, name: handle.name, term: state.term, roster: [], ...(granted ? { unseen: true } : { restored: true }) });
  if (granted) {
    for (const handle of handles) await saveNames(handle);
    await loadRosters();
  }
  // If the teacher has acted, their action already told the screens; a second remount would drop what they typed.
  notify(actions === start && currentKey() !== before);
}

async function askAgain(): Promise<void> {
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
  await loadRosters();
  for (const [name, why] of refused) rosterErrors.set(name, why);
}

/** Asks the browser to let the remembered records be read again. Call from a click. */
export const reconnect = () => change(askAgain);

/** The opened records, the current one and the term, shown above every screen. Redraws itself after each change. */
export function recordBar(): HTMLElement {
  const bar = h('div', { class: 'record-bar no-print' });
  const button = (text: string, onclick: () => Promise<unknown>) =>
    // a failure is already in recordNotice(), which the redraw shows
    h('button', { type: 'button', onclick: () => void onclick().catch(() => {}) }, text);
  const dropdown = (label: string, values: readonly string[], chosen: string, pick: (value: string) => Promise<void>) => {
    const select = h('select', { 'aria-label': label }, ...values.map((v) => h('option', { value: v, selected: v === chosen }, v)));
    select.addEventListener('change', () => void pick(select.value).catch(() => {}));
    return h('label', {}, label, select);
  };

  const draw = () => {
    const open = connectedRecords().map((w) => w.name);
    const waiting = state.workbooks.length - open.length;
    if (!state.workbooks.length && !canWriteFiles())
      return bar.replaceChildren(h('p', { class: 'warn' }, 'Opening class records needs Chrome or Edge on a computer.'));

    // Redrawing must not close the list being worked through or drop a keyboard user's place.
    const listOpen = !!bar.querySelector('details')?.open;
    const focused = bar.contains(document.activeElement) ? document.activeElement!.getAttribute('aria-label') : null;
    bar.replaceChildren(
      ...(waiting
        ? [h('span', {}, `${waiting} class record${waiting === 1 ? '' : 's'} from last time`), button('Reconnect', reconnect)]
        : []),
      ...(open.length
        ? [
            dropdown('Record', open, currentRecord()!.name, pickRecord),
            dropdown('Term', TERMS, state.term, (term) => setTerm(term as Term)),
          ]
        : []),
      button('Open class records', addRecords),
      ...(state.workbooks.length
        ? [
            h(
              'details',
              { open: listOpen },
              h('summary', {}, `Records (${state.workbooks.length})`),
              h('ul', {}, ...state.workbooks.map((w) => h('li', {}, `${w.name} `, button('Remove', () => removeRecord(w.name))))),
            ),
          ]
        : []),
      ...[recordNotice(), ...recordWarnings()].filter(Boolean).map((text) => h('p', { class: 'warn' }, text)),
    );
    if (focused) bar.querySelector<HTMLElement>(`[aria-label="${focused}"]`)?.focus();
  };

  const off = onRecordsChange(() => (bar.isConnected ? draw() : off()));
  draw();
  return bar;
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

  const error = h('span', { role: 'alert' }, recordNotice() && ` ${recordNotice()}`);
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

  const term = h('select', {}, ...TERMS.map((t) => h('option', { value: t, selected: t === state.term }, t)));
  term.addEventListener('change', () => attempt(() => setTerm(term.value as Term)));

  const list = h(
    'ul',
    {},
    ...state.workbooks.map((wb) =>
      h(
        'li',
        {},
        `${wb.name} `,
        h(
          'button',
          {
            type: 'button',
            onclick: () => attempt(() => removeRecord(wb.name)),
          },
          'Remove',
        ),
      ),
    ),
  );

  const warnings = recordWarnings().map((text) => h('p', { class: 'warn' }, text));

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
