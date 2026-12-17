// Roll call. Works on a phone or a laptop; every tap is saved at once.
import { localDate, pointsEarned, type Status } from '../../attendance';
import { TERMS, normalizeName, type Term } from '../../excel/classRecord';
import { canWriteFiles } from '../../excel/fileAccess';
import { allMeetings, allRosters, deleteMeeting, importRoster, saveMeeting } from '../../store/records';
import type { Screen } from '../app';
import { h } from '../dom';
import { currentRecord } from '../state';
import { transferPanel } from '../transfer';
import { openRecords, recordNotice } from '../workbook';

const STATUSES: [Status, string][] = [['P', 'Present'], ['L', 'Late'], ['A', 'Absent']];

const chosen = { classId: '', term: 'prelim' as Term }; // used while no record is open; kept while the app is open

// Outside the screen: opening a record remounts it, and the job that opened it still has to report here.
const status = { message: '', error: '' };
let queue = Promise.resolve(); // taps are saved one after another, across remounts too
let repaint: () => unknown = () => {};
// A date the teacher picked outlives a remount (record or term switch), but not leaving the screen.
let pickedDate = '';
window.addEventListener('hashchange', () => (pickedDate = '')); // added on import, so it runs before mountApp's

export const attendanceScreen: Screen = (el) => {
  let date = pickedDate || localDate();
  let picked = !!pickedDate; // a date the teacher chose stays; otherwise it follows today
  let pass = 0;
  let left = false;
  let inUse = ''; // the class on show, for the transfer panel
  status.message = status.error = '';

  const run = (job: () => Promise<void>) => {
    queue = queue
      .then(async () => {
        status.error = '';
        await job();
      })
      .catch((e) => void (status.error = `Not saved: ${(e as Error).message}`))
      .then(async () => void (await repaint()))
      .catch(() => {}); // a failed redraw must not skip the next job
  };

  const addClass = async (file: File) => {
    const { classId, found } = await importRoster(file);
    if (found) chosen.classId = classId;
    status.message = found ? `Class list of ${classId} is ready.` : `No student names found in column B of ${classId}.`;
  };

  /** On a computer the file goes on the shared class record list, so it is picked only once. */
  const openClasses = async () => {
    let opened: string[];
    try {
      opened = await openRecords();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      throw e;
    }
    if (!opened.length) return void (status.message = recordNotice());
    const named = new Set((await allRosters()).map((r) => r.classId));
    const ready = opened.filter((n) => named.has(n));
    if (ready.length) chosen.classId = ready[0];
    status.message = !ready.length
      ? `No student names found in column B of ${opened.join(', ')}.`
      : ready.length === 1
        ? `Class list of ${ready[0]} is ready.`
        : `${ready.length} class lists are ready.`;
    if (recordNotice()) status.message += ` ${recordNotice()}`;
  };

  const transfer = transferPanel(
    () => inUse,
    () => void redraw(),
  );

  const redraw = async () => {
    const current = ++pass;
    const [rosters, meetings] = await Promise.all([allRosters(), allMeetings()]);
    if (left || current !== pass) return;
    const classes = [...new Set(rosters.map((r) => r.classId))];
    if (!classes.includes(chosen.classId)) chosen.classId = classes[0] ?? '';
    // An open record is the class, even with no names: never fall back to another one.
    const wb = currentRecord();
    const classId = wb?.name ?? chosen.classId;
    const term = wb ? wb.term : chosen.term; // wb.term always matches wb.roster
    const names = wb ? wb.roster.map((r) => r.name) : (rosters.find((r) => r.classId === classId && r.term === term)?.names ?? []);
    inUse = classId;
    const meeting = meetings.find((m) => m.classId === classId && m.term === term && m.date === date);
    const marks = meeting?.marks ?? {};
    const at = { classId, term, date };

    const change = (edit: (marks: Record<string, Status>) => void) =>
      run(async () => {
        const now = (await allMeetings()).find((m) => m.classId === at.classId && m.term === at.term && m.date === at.date);
        const next = { ...now?.marks };
        edit(next);
        if (Object.keys(next).length) await saveMeeting({ ...at, marks: next });
        else await deleteMeeting(at);
      });

    const file = h('input', { type: 'file', accept: '.xlsx', name: 'class-list' });
    file.addEventListener('change', () => file.files?.[0] && run(() => addClass(file.files![0])));

    const classSelect = h('select', { name: 'class' }, ...classes.map((c) => h('option', { value: c, selected: c === classId }, c)));
    classSelect.addEventListener('change', () => ((chosen.classId = classSelect.value), (status.message = ''), void redraw()));
    const termSelect = h('select', { name: 'term' }, ...TERMS.map((t) => h('option', { value: t, selected: t === term }, t)));
    termSelect.addEventListener('change', () => ((chosen.term = termSelect.value as Term), void redraw()));
    const dateInput = h('input', { name: 'date', type: 'date', value: date });
    dateInput.addEventListener('change', () => {
      date = dateInput.value || date;
      picked = date !== localDate();
      pickedDate = picked ? date : '';
      redraw();
    });

    const rows = names.map((name) => {
      const student = normalizeName(name);
      const mark = Object.hasOwn(marks, student) ? marks[student] : undefined;
      return h(
        'li',
        { 'data-student': name },
        h('span', { class: 'name' }, name),
        ...STATUSES.map(([status, label]) =>
          h(
            'button',
            {
              type: 'button',
              class: mark === status ? 'primary' : '',
              'aria-pressed': String(mark === status),
              'aria-label': `${label}: ${name}`,
              onclick: () => change((m) => void (m[student] === status ? delete m[student] : (m[student] = status))),
            },
            status,
          ),
        ),
        h('span', { class: 'points' }, `${pointsEarned(meetings, classId, term, name)} pts`),
      );
    });

    const unmarked = names.filter((n) => !Object.hasOwn(marks, normalizeName(n)));
    const shared = new Set(names.map(normalizeName)).size < names.length;

    el.replaceChildren(
      ...([
        h('h1', {}, 'Attendance'),
        h('p', { role: 'status' }, status.message),
        status.error && h('p', { class: 'warn', role: 'alert' }, status.error),
        !canWriteFiles()
          ? h('p', {}, h('label', {}, 'Add or refresh a class list', file))
          : !wb && h('p', {}, 'Add or refresh a class list ', h('button', { type: 'button', onclick: () => run(openClasses) }, 'Open class records')),
        (wb || classes.length > 0) &&
          h(
            'div',
            {},
            !wb && h('label', {}, 'Class', classSelect),
            !wb && h('label', {}, 'Term', termSelect),
            h('label', {}, 'Date', dateInput),
          ),
        !wb && !classes.length && h('p', {}, 'Start by choosing your class record file. Only the names in column B are read.'),
        (wb || classes.length > 0) && !names.length && h('p', { class: 'warn' }, `No names on the “${term}” sheet of this class.`),
        shared && h('p', { class: 'warn' }, 'Two students have the same name, so they share one mark. Make the names different in the class record.'),
        names.length > 0 &&
          h(
            'p',
            {},
            `${unmarked.length} unmarked `,
            h(
              'button',
              {
                type: 'button',
                disabled: !unmarked.length,
                onclick: () => change((m) => unmarked.forEach((n) => (m[normalizeName(n)] ??= 'P'))),
              },
              'Mark the rest present',
            ),
          ),
        names.length > 0 && h('ul', { class: 'roll' }, ...rows),
        meeting &&
          h(
            'button',
            {
              type: 'button',
              onclick: () =>
                confirm(`Delete the attendance of ${date}? If you already sent it to another device, delete it there too.`) &&
                run(() => deleteMeeting(at)),
            },
            'Delete this meeting',
          ),
        transfer,
      ].filter(Boolean) as HTMLElement[]),
    );
    transfer.dispatchEvent(new Event('refresh'));
  };

  repaint = redraw;
  redraw().catch((e) => el.replaceChildren(h('p', { class: 'warn' }, `Attendance cannot be opened: ${(e as Error).message}`)));
  // A phone resumes the app on the same screen, possibly a day later.
  const resumed = () => {
    if (document.visibilityState !== 'visible' || picked || date === localDate()) return;
    date = localDate();
    redraw();
  };
  document.addEventListener('visibilitychange', resumed);
  return () => {
    left = true;
    document.removeEventListener('visibilitychange', resumed);
  };
};
