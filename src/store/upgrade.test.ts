// Its own file, so nothing has opened the database yet.
import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';

test('upgrading from the Phase 1 database keeps answer keys', async () => {
  await new Promise<void>((done) => {
    const req = indexedDB.open('omr-grader', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('keys');
      req.result.createObjectStore('mappings');
    };
    req.onsuccess = () => {
      const tx = req.result.transaction('keys', 'readwrite');
      tx.objectStore('keys').put(['A'], 'Old');
      tx.oncomplete = () => (req.result.close(), done());
    };
  });
  const { loadKey } = await import('./mapping');
  const { allMeetings } = await import('./records');
  expect(await loadKey('Old')).toEqual({ key: ['A'] });
  expect(await allMeetings()).toEqual([]);
  expect(await (await import('./files')).rememberedFiles()).toEqual([]);
});
