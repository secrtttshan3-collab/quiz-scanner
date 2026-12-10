import { afterEach, describe, expect, test, vi } from 'vitest';
import { backupName, saveWorkbookWithBackup } from './fileAccess';

const text = (s: string) => new TextEncoder().encode(s);

function fakeFile(name: string, content: string, log: string[], permission = 'granted') {
  const file = {
    name,
    content: text(content),
    queryPermission: async () => permission,
    requestPermission: async () => permission,
    getFile: async () => ({ size: file.content.length, arrayBuffer: async () => file.content.slice().buffer }),
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (data: ArrayBuffer | Uint8Array) => void (pending = new Uint8Array(data as ArrayBuffer)),
        close: async () => {
          file.content = pending;
          log.push(`wrote ${name}`);
        },
      };
    },
    isSameEntry: async (other: unknown) => other === file,
    read: () => new TextDecoder().decode(file.content),
  };
  return file;
}

const picker = (pick: () => Promise<unknown>) => vi.stubGlobal('window', { showSaveFilePicker: pick });
const save = (record: ReturnType<typeof fakeFile>, make = async (_: ArrayBuffer) => text('new')) =>
  saveWorkbookWithBackup(record as unknown as FileSystemFileHandle, make);

afterEach(() => vi.unstubAllGlobals());

describe('saveWorkbookWithBackup', () => {
  test('writes the backup first, then the record', async () => {
    const log: string[] = [];
    const record = fakeFile('record.xlsx', 'old', log), backup = fakeFile('backup.xlsx', '', log);
    picker(async () => backup);
    let seen = '';
    await save(record, async (current) => {
      seen = new TextDecoder().decode(current);
      return text('new');
    });
    expect(log).toEqual(['wrote backup.xlsx', 'wrote record.xlsx']);
    expect([backup.read(), record.read(), seen]).toEqual(['old', 'new', 'old']);
  });

  test('cancelling the backup leaves the record untouched', async () => {
    const log: string[] = [];
    picker(async () => Promise.reject(new DOMException('cancelled', 'AbortError')));
    await expect(save(fakeFile('record.xlsx', 'old', log))).rejects.toThrow('cancelled');
    expect(log).toEqual([]);
  });

  test('refuses the record itself as its own backup', async () => {
    const log: string[] = [];
    const record = fakeFile('record.xlsx', 'old', log);
    picker(async () => record);
    await expect(save(record)).rejects.toThrow(/different name/);
    expect(log).toEqual([]);
  });

  test('a failure while preparing the scores leaves the record untouched', async () => {
    const log: string[] = [];
    const record = fakeFile('record.xlsx', 'old', log);
    picker(async () => fakeFile('backup.xlsx', '', log));
    await expect(save(record, async () => Promise.reject(new Error('C8 holds a formula')))).rejects.toThrow('formula');
    expect(record.read()).toBe('old');
  });

  test('does nothing without permission to change the record', async () => {
    const log: string[] = [];
    const spy = vi.fn();
    picker(spy);
    await expect(save(fakeFile('record.xlsx', 'old', log, 'denied'))).rejects.toThrow(/permission/i);
    expect([spy.mock.calls.length, log.length]).toEqual([0, 0]);
  });

  test('names the backup after the file and the time', () => {
    expect(backupName('Class Record.xlsx', new Date(2026, 11, 10, 17, 5, 9))).toBe(
      'Class Record (backup 2026-12-10 17-05-09).xlsx',
    );
  });
});
