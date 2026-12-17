// Its own file, so nothing has opened the database yet.
import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';

test('upgrading from version 4 keeps the remembered files and adds the opened store', async () => {
  await new Promise<void>((done) => {
    const req = indexedDB.open('omr-grader', 4);
    req.onupgradeneeded = () => {
      for (const name of ['keys', 'mappings', 'rosters', 'meetings', 'bonuses', 'analyses', 'plans', 'files'])
        req.result.createObjectStore(name);
    };
    req.onsuccess = () => {
      const tx = req.result.transaction('files', 'readwrite');
      tx.objectStore('files').put({ name: 'a.xlsx' }, 'a.xlsx');
      tx.oncomplete = () => (req.result.close(), done());
    };
  });
  const { rememberedFiles } = await import('./files');
  const { recall, remember } = await import('./openRecords');
  expect(await rememberedFiles()).toEqual([{ name: 'a.xlsx' }]);
  await remember({ current: 'a.xlsx', term: 'midterm' });
  expect(await recall()).toEqual({ current: 'a.xlsx', term: 'midterm' });
});
