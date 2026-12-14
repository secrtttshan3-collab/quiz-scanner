// Direct read/write of the teacher's own file (desktop Chrome and Edge).
import { localDate } from '../attendance';

const XLSX = [
  {
    description: 'Excel workbook',
    accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
  },
];

export const canWriteFiles = () => typeof window.showOpenFilePicker === 'function';

export async function openWorkbooks(): Promise<{ handle: FileSystemFileHandle; buf: ArrayBuffer }[]> {
  const handles = await window.showOpenFilePicker!({ types: XLSX, multiple: true });
  return Promise.all(handles.map(async (handle) => ({ handle, buf: await (await handle.getFile()).arrayBuffer() })));
}

export function backupName(name: string, at = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`;
  return `${name.replace(/\.xlsx$/i, '')} (backup ${localDate(at)} ${time}).xlsx`;
}

/** Why a save failed, as a fragment to drop into a message for the teacher. */
export function writeError(e: unknown): string {
  const { name, message } = e as Error;
  if (name === 'SecurityError') return 'click the button again';
  if (name === 'AbortError') return 'cancelled';
  return `${message}. If the file is open in Excel, close it and try again`;
}

async function write(handle: FileSystemFileHandle, data: ArrayBuffer | Uint8Array) {
  const stream = await handle.createWritable();
  await stream.write(data as BufferSource);
  await stream.close(); // the file changes only here, all at once
}

/**
 * Saves a verified backup, then the new contents in place. `makeBytes` gets the file as it is now,
 * so edits made since it was opened are kept. Call straight from a click: the browser requires it.
 */
export async function saveWorkbookWithBackup(
  handle: FileSystemFileHandle,
  makeBytes: (current: ArrayBuffer) => Promise<Uint8Array>,
): Promise<void> {
  const mode = { mode: 'readwrite' } as const;
  if ((await handle.queryPermission(mode)) !== 'granted' && (await handle.requestPermission(mode)) !== 'granted')
    throw new Error('Permission to change the class record was not given');

  // A file handle cannot create a sibling file, so the teacher confirms where the backup goes.
  const backup = await window.showSaveFilePicker!({ suggestedName: backupName(handle.name), startIn: handle, types: XLSX });
  if (await backup.isSameEntry(handle)) throw new Error('Choose a different name for the backup');

  const current = await (await handle.getFile()).arrayBuffer();
  await write(backup, current);
  if ((await backup.getFile()).size !== current.byteLength) throw new Error('The backup was not saved completely');

  await write(handle, await makeBytes(current));
}
