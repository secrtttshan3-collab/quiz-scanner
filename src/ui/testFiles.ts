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
