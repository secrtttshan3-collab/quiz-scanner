import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

/** Test stand-in for a file handle from the browser's file picker. */
export function fakeFile(name: string, bytes: Uint8Array) {
  const file = {
    name,
    content: bytes,
    queryPermission: async () => 'granted',
    getFile: async () => ({ name: file.name, size: file.content.length, arrayBuffer: async () => file.content.slice().buffer }),
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (data: ArrayBuffer | Uint8Array) => void (pending = new Uint8Array(data as ArrayBuffer).slice()),
        close: async () => void (file.content = pending),
      };
    },
    isSameEntry: async (other: unknown) => other === file,
  };
  return file;
}

/** A template copy with one student in the prelim sheet (sheet2 B8), so its roster is non-empty. */
export const recordFile = async (name: string, student: string) => {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('test/fixtures/Class Record Template.xlsx')));
  const xml = (await zip.file('xl/worksheets/sheet2.xml')!.async('string')).replace(
    /<c r="B8"([^>]*?)\/>/,
    `<c r="B8"$1 t="inlineStr"><is><t>${student}</t></is></c>`,
  );
  zip.file('xl/worksheets/sheet2.xml', xml);
  return fakeFile(name, await zip.generateAsync({ type: 'uint8array' }));
};
