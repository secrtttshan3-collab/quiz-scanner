// @vitest-environment jsdom
// The shared record actions every screen and the bar go through.
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { allRosters } from '../store/records';
import { currentRecord, state } from './state';
import { recordFile } from './testFiles';
import {
  addRecords,
  onRecordsChange,
  openRecords,
  pickRecord,
  reconnect,
  recordNotice,
  recordWarnings,
  removeRecord,
  restoreRecords,
  setTerm,
} from './workbook';

const saved = new Map<string, unknown>();
let kept: unknown;
let storageFails = false;
vi.mock('../store/files', () => ({
  rememberFiles: async (hs: { name: string }[]) => {
    if (storageFails) throw new Error('no storage');
    hs.forEach((x) => saved.set(x.name, x));
  },
  forgetFile: async (n: string) => void saved.delete(n),
  rememberedFiles: async () => [...saved.values()],
}));
vi.mock('../store/openRecords', () => ({
  remember: async (r: unknown) => {
    if (storageFails) throw new Error('no storage');
    kept = r;
  },
  recall: async () => kept,
}));

type File = Awaited<ReturnType<typeof recordFile>>;
const pick = (...files: unknown[]) => void (window.showOpenFilePicker = async () => files as FileSystemFileHandle[]);
const add = async (...files: File[]) => (pick(...files), await addRecords());
const names = () => state.workbooks.map((w) => w.name);
const a = () => recordFile('a.xlsx', 'Santos, Maria');
const b = () => recordFile('b.xlsx', 'Cruz, Ana');
const remembered = (file: File, permission: string, request = permission) => {
  Object.assign(file, { queryPermission: async () => permission, requestPermission: async () => request });
  saved.set(file.name, file);
  return file;
};

const changed = vi.fn();
let off = () => {};

beforeEach(async () => {
  off();
  state.workbooks = [];
  state.current = '';
  state.term = 'prelim';
  saved.clear();
  kept = undefined;
  storageFails = false;
  changed.mockClear();
  off = onRecordsChange(changed);
});

test('addRecords opens several records, reads each roster and makes the first current', async () => {
  await add(await a(), await b());
  expect(names()).toEqual(['a.xlsx', 'b.xlsx']);
  expect(currentRecord()!.name).toBe('a.xlsx');
  expect(state.workbooks.every((w) => w.roster.length)).toBe(true);
  expect(await allRosters()).toContainEqual(expect.objectContaining({ classId: 'a.xlsx', term: 'prelim' }));
  expect([...saved.keys()]).toEqual(['a.xlsx', 'b.xlsx']);
  expect(kept).toEqual({ current: 'a.xlsx', term: 'prelim' });
  expect(changed).toHaveBeenLastCalledWith(true);
});

test('adding more keeps the open ones', async () => {
  await add(await a());
  await add(await b());
  expect(names()).toEqual(['a.xlsx', 'b.xlsx']);
  expect(currentRecord()!.name).toBe('a.xlsx');
});

test('the same file again replaces its entry', async () => {
  const file = await a();
  await add(file);
  await add(file);
  expect(names()).toEqual(['a.xlsx']);
  expect(recordNotice()).toBe('');
});

test('another file with an open name is refused', async () => {
  const first = await a();
  await add(first);
  pick(await recordFile('a.xlsx', 'Lim, Jo'));
  expect(await openRecords()).toEqual([]);
  expect(names()).toEqual(['a.xlsx']);
  expect(state.workbooks[0].handle).toBe(first);
  expect(saved.get('a.xlsx')).toBe(first);
  expect(recordNotice()).toBe('a.xlsx is already in Records. If it is the same class, Remove it there first, then open this file. If it is another class, rename one of the files.');
  await pickRecord('a.xlsx');
  expect(recordNotice()).toBe('');
});

test('a picker error becomes the notice, cancelling does not', async () => {
  window.showOpenFilePicker = async () => { throw new DOMException('cancelled', 'AbortError'); };
  await addRecords();
  expect(recordNotice()).toBe('');
  window.showOpenFilePicker = async () => { throw new Error('boom'); };
  await addRecords();
  expect(recordNotice()).toBe('boom');
});

test('pickRecord changes the current record and tells listeners it changed', async () => {
  await add(await a(), await b());
  await pickRecord('b.xlsx');
  expect(currentRecord()!.name).toBe('b.xlsx');
  expect(changed).toHaveBeenLastCalledWith(true);
});

test('removing a record that is not current tells listeners nothing current changed', async () => {
  await add(await a(), await b());
  await removeRecord('b.xlsx');
  expect(names()).toEqual(['a.xlsx']);
  expect([...saved.keys()]).toEqual(['a.xlsx']);
  expect(changed).toHaveBeenLastCalledWith(false);
});

test('removing the current record moves to the first left', async () => {
  await add(await a(), await b());
  await removeRecord('a.xlsx');
  expect(state.current).toBe('b.xlsx');
  expect(changed).toHaveBeenLastCalledWith(true);
});

test('setTerm rereads every roster for the new term', async () => {
  await add(await a(), await b());
  await setTerm('midterm');
  expect(state.term).toBe('midterm');
  expect(state.workbooks.map((w) => [w.term, w.roster.length])).toEqual([['midterm', 0], ['midterm', 0]]);
  expect(recordWarnings()).toContain('a.xlsx: no student names in the “midterm” sheet yet.');
  expect(changed).toHaveBeenLastCalledWith(true);
});

test("a record's term and roster change together", async () => {
  const file = await a();
  await add(file);
  const read = file.getFile;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  file.getFile = async () => (await held, read());
  const done = setTerm('midterm');
  await new Promise((tick) => setTimeout(tick, 0));
  const wb = state.workbooks[0];
  expect([wb.term, wb.roster.length]).toEqual(['prelim', 1]);
  release();
  await done;
  expect([wb.term, wb.roster.length]).toEqual(['midterm', 0]);
});

test('restoreRecords with permission kept opens them at once', async () => {
  remembered(await a(), 'granted');
  remembered(await b(), 'granted');
  kept = { current: 'b.xlsx', term: 'prelim' };
  await restoreRecords();
  expect(names()).toEqual(['a.xlsx', 'b.xlsx']);
  expect(currentRecord()!.name).toBe('b.xlsx');
  expect(state.workbooks.every((w) => !w.restored && w.roster.length)).toBe(true);
});

test('restoreRecords without permission for all waits for Reconnect', async () => {
  remembered(await a(), 'granted');
  const second = remembered(await b(), 'prompt');
  const read = vi.spyOn(second, 'getFile');
  kept = { current: 'b.xlsx', term: 'midterm' };
  await restoreRecords();
  expect(read).not.toHaveBeenCalled();
  expect(state.workbooks.map((w) => w.restored)).toEqual([true, true]);
  expect(currentRecord()).toBeUndefined();
  expect(state.term).toBe('midterm');
});

test('reconnect opens the granted ones and keeps the denied one waiting', async () => {
  remembered(await a(), 'prompt', 'denied');
  remembered(await b(), 'prompt', 'granted');
  kept = { current: 'b.xlsx', term: 'prelim' };
  await restoreRecords();
  await reconnect();
  expect(state.workbooks.map((w) => !!w.restored)).toEqual([true, false]);
  expect(currentRecord()!.name).toBe('b.xlsx');
  expect(recordWarnings()).toContain('a.xlsx: permission was not given');
  expect(changed).toHaveBeenLastCalledWith(true);
});

test('a later Reconnect leaves the record in use current', async () => {
  const first = remembered(await a(), 'prompt', 'denied');
  remembered(await b(), 'prompt', 'granted');
  kept = { current: 'a.xlsx', term: 'prelim' };
  await restoreRecords();
  await reconnect();
  expect(currentRecord()!.name).toBe('b.xlsx');
  Object.assign(first, { requestPermission: async () => 'granted' });
  await reconnect();
  expect(currentRecord()!.name).toBe('b.xlsx');
  expect(changed).toHaveBeenLastCalledWith(false);
});

test('a restored record picked again is replaced, a different file with its name is refused', async () => {
  const file = remembered(await a(), 'prompt');
  await restoreRecords();
  await add(await recordFile('a.xlsx', 'Lim, Jo'));
  expect(state.workbooks[0].restored).toBe(true);
  expect(recordNotice()).toContain('already in Records');
  await add(file);
  expect(names()).toEqual(['a.xlsx']);
  expect(state.workbooks[0].restored).toBeUndefined();
});

test('a remembered file that cannot be read stays listed with its error', async () => {
  const file = remembered(await a(), 'granted');
  file.getFile = async () => { throw new DOMException('gone', 'NotFoundError'); };
  await restoreRecords();
  expect(names()).toEqual(['a.xlsx']);
  expect(state.workbooks[0].roster).toEqual([]);
  expect(recordWarnings()).toContain('a.xlsx: gone');
  await removeRecord('a.xlsx');
  expect(names()).toEqual([]);
  expect(saved.size).toBe(0);
});

test('actions still work when remembering fails', async () => {
  storageFails = true;
  await add(await a());
  expect(names()).toEqual(['a.xlsx']);
  expect(changed).toHaveBeenLastCalledWith(true);
});

/** Makes a file's reads wait until release() is called; reads before the `from`th go straight through. */
const slow = (file: File, from = 1) => {
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  const read = file.getFile;
  let calls = 0;
  file.getFile = async () => {
    if (++calls >= from) await gate;
    return read();
  };
  return { release, read, calls: () => calls };
};

test('restoreRecords tells listeners once the rosters are loaded', async () => {
  const { release } = slow(remembered(await a(), 'granted'));
  const done = restoreRecords();
  await vi.waitFor(() => expect(names()).toEqual(['a.xlsx']));
  expect(changed).not.toHaveBeenCalled();
  release();
  await done;
  expect(changed).toHaveBeenCalledExactlyOnceWith(true);
  expect(state.workbooks[0].roster.length).toBeGreaterThan(0);
});

test('a remove and an add while the restored rosters load both stick', async () => {
  const { release } = slow(remembered(await a(), 'granted'));
  remembered(await b(), 'granted');
  const done = restoreRecords();
  await vi.waitFor(() => expect(names()).toEqual(['a.xlsx', 'b.xlsx']));
  await removeRecord('b.xlsx');
  const added = add(await recordFile('c.xlsx', 'Lim, Jo'));
  await vi.waitFor(() => expect(names()).toEqual(['a.xlsx', 'c.xlsx']));
  release();
  await Promise.all([done, added]);
  expect(names()).toEqual(['a.xlsx', 'c.xlsx']);
  expect(state.workbooks.every((w) => w.roster.length)).toBe(true);
  expect(changed).toHaveBeenLastCalledWith(false); // the teacher is already working: no second remount
});

test('a file added while permissions are checked is not listed twice', async () => {
  const file = remembered(await a(), 'granted');
  let release = () => {};
  const asked = vi.fn(() => new Promise<string>((done) => (release = () => done('granted'))));
  file.queryPermission = asked;
  const done = restoreRecords();
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  await add(file);
  release();
  await done;
  expect(names()).toEqual(['a.xlsx']);
});

test('a slow read for the old term does not overwrite the new one', async () => {
  const file = remembered(await a(), 'granted');
  const { release, read, calls } = slow(file, 2); // the first read saves the names, the second is the prelim roster
  const done = restoreRecords();
  await vi.waitFor(() => expect(calls()).toBe(2));
  const gated = file.getFile;
  file.getFile = read; // later reads are quick
  await setTerm('midterm');
  file.getFile = gated;
  release();
  await done;
  expect(state.workbooks[0].term).toBe('midterm');
  expect(state.workbooks[0].roster).toEqual([]);
});

test('a record removed while a re-picked file is compared does not cost another one', async () => {
  const first = await a();
  await add(first, await b());
  first.isSameEntry = async () => {
    await removeRecord('a.xlsx');
    return true;
  };
  await add(first);
  expect(names()).toEqual(['b.xlsx', 'a.xlsx']);
});

test.each([
  ['a cancelled picker', async () => {
    window.showOpenFilePicker = async () => { throw new DOMException('cancelled', 'AbortError'); };
    await addRecords();
  }],
  ['removing another record', () => removeRecord('b.xlsx')],
])('the current roster arriving is reported even after %s during the restore', async (_, act) => {
  const { release } = slow(remembered(await a(), 'granted'));
  remembered(await b(), 'granted');
  const done = restoreRecords();
  await vi.waitFor(() => expect(names()).toEqual(['a.xlsx', 'b.xlsx']));
  await act();
  expect(changed).toHaveBeenLastCalledWith(false); // nothing has arrived yet
  release();
  await done;
  expect(changed).toHaveBeenLastCalledWith(true);
});
