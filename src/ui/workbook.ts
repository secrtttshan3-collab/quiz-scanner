// Choosing the class record and its term sheet, shared by the review and write screens.
import { TERMS, readRoster, type Term } from '../excel/classRecord';
import { canWriteFiles, openWorkbook } from '../excel/fileAccess';
import { h } from './dom';
import { state } from './state';

export function workbookPicker(onChange: () => void): HTMLElement {
  if (!state.workbook && !canWriteFiles())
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
      const { handle, buf } = await openWorkbook();
      const term = state.workbook?.term ?? 'prelim';
      state.workbook = { handle, name: handle.name, term, roster: await readRoster(buf, term) };
    });

  const wb = state.workbook;
  if (!wb) return h('p', {}, h('button', { type: 'button', onclick: open }, 'Open class record'), error);

  const term = h('select', {}, ...TERMS.map((t) => h('option', { value: t, selected: t === wb.term }, t)));
  term.addEventListener('change', () =>
    attempt(async () => {
      const chosen = term.value as Term;
      wb.roster = await readRoster(await (await wb.handle.getFile()).arrayBuffer(), chosen);
      wb.term = chosen;
    }),
  );

  return h(
    'div',
    {},
    h('p', {}, `Class record: ${wb.name} `, h('button', { type: 'button', onclick: open }, 'Change file')),
    h('label', {}, 'Term sheet', term),
    error,
    !wb.roster.length && h('p', { class: 'warn' }, `No student names in column B of the “${wb.term}” sheet yet.`),
  );
}
