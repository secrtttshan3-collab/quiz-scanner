import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { forgetFile, rememberFiles, rememberedFiles } from './files';

const h = (name: string) => ({ name, kind: 'file' }) as unknown as FileSystemFileHandle;

test('remembers files by name, a reopened file replaces its entry, forget removes one', async () => {
  await rememberFiles([h('a.xlsx'), h('b.xlsx')]);
  await rememberFiles([h('a.xlsx')]);
  expect((await rememberedFiles()).map((f) => f.name).sort()).toEqual(['a.xlsx', 'b.xlsx']);
  await forgetFile('a.xlsx');
  expect((await rememberedFiles()).map((f) => f.name)).toEqual(['b.xlsx']);
});
