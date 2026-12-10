// Sending, merging and backing up attendance. Shown under the roll call.
import { localDate, type Meeting } from '../attendance';
import { mergeMeetings, parseAttendanceFile, type AttendanceFile, type Conflict } from '../attendanceFile';
import { normalizeName } from '../excel/classRecord';
import {
  allBonuses,
  allMeetings,
  allRosters,
  backupStatus,
  markBackedUp,
  saveBonuses,
  saveMeeting,
  saveRoster,
  wasDeleted,
} from '../store/records';
import { download, h } from './dom';

const fileText = async (classId?: string): Promise<string> => {
  const mine = <T extends { classId: string }>(all: T[]) => (classId ? all.filter((x) => x.classId === classId) : all);
  const [rosters, meetings, bonuses] = await Promise.all([allRosters(), allMeetings(), allBonuses()]);
  const data: AttendanceFile = {
    app: 'omr-attendance',
    version: 1,
    rosters: mine(rosters),
    meetings: mine(meetings),
    bonuses: classId ? [] : bonuses,
  };
  return JSON.stringify(data);
};

/** Phones refuse to share .json, so the file is plain text. */
async function send(classId: string): Promise<void> {
  const name = `attendance ${classId.replace(/\.xlsx$/i, '')} ${localDate()}.txt`;
  const text = await fileText(classId);
  const files = [new File([text], name, { type: 'text/plain' })];
  if (navigator.canShare?.({ files })) await navigator.share({ files });
  else download(name, text, 'text/plain');
}

type Outcome = { message: string; conflicts: Conflict[]; skipped: Meeting[] };

async function merge(data: AttendanceFile, into: Map<string, string>): Promise<Outcome> {
  const renamed = <T extends { classId: string }>(all: T[]) => all.map((x) => ({ ...x, classId: into.get(x.classId) ?? x.classId }));
  const rosters = await allRosters();
  for (const r of renamed(data.rosters))
    if (!rosters.some((have) => have.classId === r.classId && have.term === r.term)) await saveRoster(r);

  const theirs = renamed(data.meetings);
  const skipped = theirs.filter(wasDeleted);
  const { changed, conflicts } = mergeMeetings(await allMeetings(), theirs.filter((m) => !wasDeleted(m)));
  for (const m of changed) await saveMeeting(m);

  const used = await allBonuses();
  await saveBonuses(
    renamed(data.bonuses).filter(
      (b) => !used.some((u) => u.classId === b.classId && u.term === b.term && u.col === b.col && u.student === b.student),
    ),
    [],
  );

  const known = await allRosters();
  const strangers = new Set(
    theirs.flatMap((m: Meeting) => {
      const names = known.find((r) => r.classId === m.classId && r.term === m.term)?.names.map(normalizeName) ?? [];
      return names.length ? Object.keys(m.marks).filter((s) => !names.includes(s)) : [];
    }),
  );
  return {
    message:
      `${changed.length} meeting${changed.length === 1 ? '' : 's'} added or filled in.` +
      (strangers.size ? ` Not on the class list: ${[...strangers].join('; ')}.` : ''),
    conflicts,
    skipped,
  };
}

async function bringBack(meetings: Meeting[]): Promise<void> {
  for (const m of mergeMeetings(await allMeetings(), meetings).changed) await saveMeeting(m);
}

async function useTheirs(conflicts: Conflict[]): Promise<void> {
  for (const c of conflicts) {
    const now = (await allMeetings()).find((m) => m.classId === c.classId && m.term === c.term && m.date === c.date);
    if (now) await saveMeeting({ ...now, marks: { ...now.marks, [c.student]: c.theirs } });
  }
}

/**
 * Built once per screen visit, so an opened file and its open questions survive redraws.
 * `classId` names the class on show; `done` redraws the screen after anything changes.
 */
export function transferPanel(classId: () => string, done: () => void): HTMLElement {
  const status = h('p', { role: 'status' });
  const questions = h('div');
  const backup = h('div');

  const fail = (e: unknown) => {
    if ((e as Error).name !== 'AbortError') status.textContent = (e as Error).message;
  };

  const refreshBackup = () => {
    const { last, stale } = backupStatus();
    backup.replaceChildren(
      h('p', {}, last ? `Last backup: ${new Date(last).toLocaleString()}` : 'No backup yet.'),
      ...(stale ? [h('p', { class: 'warn' }, 'Attendance has changed since the last backup.')] : []),
    );
  };

  const finish = async (data: AttendanceFile, into: Map<string, string>) => {
    const { message, conflicts, skipped } = await merge(data, into);
    status.textContent = message;
    const back = h('div');
    if (skipped.length)
      back.append(
        h('p', { class: 'warn' }, `Left out, because you deleted them here: ${skipped.map((m) => `${m.term} ${m.date}`).join('; ')}.`),
        h(
          'button',
          {
            type: 'button',
            onclick: async () => {
              await bringBack(skipped).catch(fail);
              back.replaceChildren();
              done();
            },
          },
          'Bring them back',
        ),
      );
    const picks = conflicts.map((c) =>
      h('select', {}, h('option', { value: 'mine' }, `Keep ${c.mine}`), h('option', { value: 'theirs' }, `Use ${c.theirs} from the file`)),
    );
    const apply = async () => {
      await useTheirs(conflicts.filter((_, i) => picks[i].value === 'theirs')).catch(fail);
      choices.replaceChildren();
      done();
    };
    const choices = h('div');
    if (conflicts.length)
      choices.append(
        h('p', { class: 'warn' }, 'The file disagrees with this device:'),
        ...conflicts.map((c, i) => h('p', {}, h('label', {}, `${c.date} ${c.student}`, picks[i]))),
        h('button', { type: 'button', onclick: apply }, 'Apply choices'),
      );
    questions.replaceChildren(choices, back);
    done();
  };

  const open = async (file: File) => {
    questions.replaceChildren();
    status.textContent = '';
    const data = parseAttendanceFile(await file.text());
    const here = [...new Set((await allRosters()).map((r) => r.classId))];
    const unknown = [...new Set([...data.rosters, ...data.meetings].map((x) => x.classId))].filter((c) => !here.includes(c));
    if (!unknown.length || !here.length) return finish(data, new Map());

    const picks = unknown.map((c) =>
      h(
        'select',
        { name: 'into' },
        ...here.map((mine) => h('option', { value: mine }, mine)),
        h('option', { value: c, selected: true }, `Add as ${c}`),
      ),
    );
    const go = () => {
      questions.replaceChildren();
      finish(data, new Map(unknown.map((c, i) => [c, picks[i].value]))).catch(fail);
    };
    questions.replaceChildren(
      ...unknown.map((c, i) => h('p', {}, h('label', {}, `Which class is “${c}”?`, picks[i]))),
      h('button', { type: 'button', onclick: go }, 'Merge'),
    );
  };

  const input = h('input', { type: 'file', accept: '.txt,.json', name: 'attendance-file' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = ''; // so the same file can be opened again
    if (file) open(file).catch(fail);
  });

  const saveBackup = async () => {
    try {
      download(`attendance backup ${localDate()}.txt`, await fileText(), 'text/plain');
      markBackedUp();
      refreshBackup();
    } catch (e) {
      fail(e);
    }
  };

  const root = h(
    'div',
    {},
    h('h2', {}, 'Phone, laptop and backup'),
    h('p', {}, h('button', { type: 'button', onclick: () => classId() && send(classId()).catch(fail) }, 'Send attendance')),
    h('p', {}, h('label', {}, 'Open attendance file', input)),
    h('p', {}, h('button', { type: 'button', onclick: saveBackup }, 'Save backup')),
    status,
    questions,
    backup,
  );
  root.addEventListener('refresh', refreshBackup);
  refreshBackup();
  return root;
}
