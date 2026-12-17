// Links to the class record files opened on this device, by file name, so a file is picked once.
import { del, getAll, put } from './db';

export async function rememberFiles(handles: FileSystemFileHandle[]): Promise<void> {
  for (const handle of handles) await put('files', handle.name, handle);
}
export const forgetFile = async (name: string) => void (await del('files', name));
export const rememberedFiles = () => getAll<FileSystemFileHandle>('files');
