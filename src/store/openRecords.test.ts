import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { recall, remember } from './openRecords';

test('recalls what was last remembered', async () => {
  expect(await recall()).toBeUndefined();
  await remember({ current: 'a.xlsx', term: 'midterm' });
  expect(await recall()).toEqual({ current: 'a.xlsx', term: 'midterm' });
  await remember({ current: 'b.xlsx', term: 'prelim' });
  expect(await recall()).toEqual({ current: 'b.xlsx', term: 'prelim' });
});
