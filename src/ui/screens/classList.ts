// Adds, fixes and removes students in the class record. Changes are held until saved; rows never move.
import { cleanName, readClassList, writeClassList, type Change, type ClassRow } from '../../excel/classList';
import { TERMS, normalizeName, readRoster } from '../../excel/classRecord';
import { saveWorkbookWithBackup } from '../../excel/fileAccess';
import { allRosters, renameStudents, saveRoster } from '../../store/records';
import type { Screen } from '../app';
import { h } from '../dom';
import { state, recordIndex } from '../state';
import { recordChooser, workbookPicker } from '../workbook';

export const classListScreen: Screen = (el) => {
  let list: { rows: ClassRow[]; problems: string[] } | undefined;
  let handle: FileSystemFileHandle | undefined;
  const pending = new Map<number, Change>(); // `from` is the name as first read, so a later outside edit is noticed
  let message = '';
  let left = false;
  let activeName: string | undefined; // the record being edited, tracked by name so a picker Remove of another record keeps it
  const activeIndex = () => {
    const i = recordIndex(activeName);
    // Stay on this record when an earlier one reconnects: moving would drop what was being edited.
    if (!state.workbooks[i]?.restored) activeName = state.workbooks[i]?.name;
    return i;
  };

  const load = async () => {
    const wb = state.workbooks[activeIndex()];
    if (wb && !wb.restored && wb.handle !== handle) {
      handle = wb.handle;
      list = undefined;
      pending.clear();
      try {
        list = await readClassList(await (await wb.handle.getFile()).arrayBuffer());
      } catch (e) {
        handle = undefined;
        message = `Could not read the file: ${(e as Error).message}`;
      }
    }
    if (!left) draw();
  };

  /** Writes the pending changes, then lets this device's attendance records follow. */
  const save = async () => {
    const wb = state.workbooks[activeIndex()]!;
    const changes = [...pending.values()];
    const names = list!.rows.map((r) => normalizeName(r.name)).filter(Boolean);
    const shared = names.filter((n, i) => names.indexOf(n) !== i);
    let written: Uint8Array | undefined;
    try {
      await saveWorkbookWithBackup(wb.handle, async (file) => (written = await writeClassList(file, changes)));
    } catch (e) {
      const { name, message: why } = e as Error;
      message =
        name === 'SecurityError'
          ? 'Nothing was written. Click the button again.'
          : name === 'AbortError'
            ? 'Cancelled. Nothing was written.'
            : `Nothing was written: ${why}. If the file is open in Excel, close it and try again.`;
      // The file may have been edited since it was read; show it as it is now, keeping the pending changes.
      list = await readClassList(await (await wb.handle.getFile()).arrayBuffer()).catch(() => list);
      return draw();
    }

    message = 'Saved the class list. Open the file in Excel to see it.';
    handle = undefined; // read the file again
    try {
      const buf = written!.slice().buffer as ArrayBuffer;
      wb.roster = await readRoster(buf, wb.term);
      await renameStudents(wb.name, changes, shared);
      const saved = (await allRosters()).filter((r) => r.classId === wb.name);
      for (const term of TERMS)
        if (saved.some((r) => r.term === term))
          await saveRoster({ classId: wb.name, term, names: (await readRoster(buf, term)).map((s) => s.name) });
    } catch {
      message += ' The attendance records on this device were not updated.';
    }
    await load();
  };

  const draw = () => {
    const top = [
      h('h1', {}, 'Class list'),
      h('p', { role: 'status' }, message),
      workbookPicker(() => ((message = ''), void load())),
      recordChooser((i) => ((activeName = state.workbooks[i]?.name), (message = ''), void load()), activeIndex()),
    ].filter((n): n is HTMLElement => !!n);
    const active = state.workbooks[activeIndex()];
    if (!active || active.restored || !list) return el.replaceChildren(...top);

    const { rows, problems } = list;
    const nameAt = (r: ClassRow) => pending.get(r.row)?.to ?? r.name;
    const removed = (row: number) => pending.get(row)?.to === '';
    const change = (r: ClassRow, to: string) => {
      const from = pending.get(r.row)?.from ?? r.name;
      if (to === from) pending.delete(r.row);
      else pending.set(r.row, { row: r.row, from, to });
      message = '';
    };

    // Only the footer is refreshed while typing, so the click that ends an edit still lands on its button.
    const footer = h('div', {});
    const button = h('button', { type: 'button', class: 'primary' }, 'Back up and save to class record');
    button.addEventListener('click', () => {
      button.disabled = true;
      void save();
    });
    let agreed = false;
    const check = () => {
      const changes = [...pending.values()];
      const all = rows.map(nameAt).filter(Boolean).map(normalizeName);
      const twice = [...new Set(changes.filter((c) => c.to && all.filter((n) => n === normalizeName(c.to)).length > 1).map((c) => c.to))];
      const losses = changes
        .filter((c) => !c.to)
        .map((c) => {
          const scores = rows.find((r) => r.row === c.row)?.scores ?? [];
          return `Removing ${c.from} empties their scores (${scores.join(', ') || 'none entered'}).`;
        });
      const blocked = !changes.length || problems.length > 0 || twice.length > 0;
      const tick = h('input', { type: 'checkbox', checked: agreed });
      tick.addEventListener('change', () => {
        agreed = tick.checked;
        button.disabled = blocked || !agreed;
      });
      button.disabled = blocked || (losses.length > 0 && !agreed);
      footer.replaceChildren(
        ...[
          twice.length > 0 && h('p', { class: 'warn' }, `Same name twice: ${twice.join('; ')}`),
          losses.length > 0 && h('p', { class: 'warn' }, h('label', {}, tick, `${losses.join(' ')} Continue.`)),
          button,
        ].filter((n) => n !== false),
      );
    };

    const body = rows
      .filter((r) => r.name || pending.has(r.row))
      .map((r) => {
        const no = r.row - 7;
        const input = h('input', { type: 'text', value: removed(r.row) ? r.name : nameAt(r), disabled: removed(r.row), 'aria-label': `Name for no. ${no}` });
        input.addEventListener('change', () => {
          const to = cleanName(input.value);
          if (to) change(r, to);
          input.value = nameAt(r); // an emptied box goes back: removing is done with the button
          check();
        });
        const toggle = h('button', { type: 'button' }, removed(r.row) ? 'Undo' : 'Remove');
        toggle.addEventListener('click', () => {
          if (removed(r.row) || !r.name) pending.delete(r.row);
          else change(r, '');
          draw();
        });
        return h('tr', {}, h('td', {}, String(no)), h('td', {}, input), h('td', {}, toggle));
      });

    const box = h('textarea', { rows: 4 });
    const add = h('button', { type: 'button' }, 'Add to list');
    add.addEventListener('click', () => {
      const names = box.value.split('\n').map(cleanName).filter(Boolean);
      const free = rows.filter((r) => r.free && !pending.has(r.row));
      if (names.length > free.length) {
        message = `Only ${free.length} free row${free.length === 1 ? '' : 's'} left. Nothing was added.`;
      } else {
        names.forEach((name, i) => change(free[i], name));
      }
      draw();
    });

    check();
    el.replaceChildren(
      ...top,
      ...problems.map((p) => h('p', { class: 'warn' }, p)),
      h(
        'div',
        { class: 'scroll' },
        h('table', {}, h('thead', {}, h('tr', {}, ...['No.', 'Name', ''].map((t) => h('th', {}, t)))), h('tbody', {}, ...body)),
      ),
      h('label', { class: 'wide' }, 'New students (one per line)', box),
      add,
      footer,
    );
  };

  void load();
  return () => {
    left = true;
  };
};
