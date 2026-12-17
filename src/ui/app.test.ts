// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { mountApp } from './app';
import { ROUTES } from './nav';
import { state } from './state';
import { fakeFile } from './testFiles';
import { pickRecord, removeRecord } from './workbook';

describe('mountApp', () => {
  const root = document.createElement('div');
  document.body.append(root);

  test('renders the navigation', () => {
    mountApp(root);
    expect([...root.querySelectorAll('nav a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/sheet', '#/key', '#/capture', '#/review', '#/write', '#/analysis', '#/attendance', '#/bonus', '#/exam', '#/classlist', '#/schedule',
    ]);
  });

  test.each(['sheet', 'key', 'capture', 'review', 'write', 'analysis', 'attendance', 'bonus'])('route #/%s renders its screen', (name) => {
    location.hash = `#/${name}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(root.querySelectorAll('[data-screen]').length).toBe(1);
    expect(root.querySelector(`[data-screen="${name}"]`)).not.toBeNull();
    expect(root.querySelector(`nav a[href="#/${name}"]`)!.getAttribute('aria-current')).toBe('page');
  });

  // jsdom fires its own hashchange a moment after the hash is set; wait, or it remounts mid-test
  const go = async (name: string) => {
    location.hash = `#/${name}`;
    await new Promise((done) => setTimeout(done, 20));
  };
  const screen = () => root.querySelector('[data-screen]')!;
  const openTwo = (current: string) => {
    state.workbooks = ['a.xlsx', 'b.xlsx'].map((name) => ({
      handle: fakeFile(name, new Uint8Array()) as unknown as FileSystemFileHandle,
      name,
      term: 'prelim' as const,
      roster: [{ row: 8, name: 'Santos, Maria' }],
    }));
    state.current = current;
  };

  test('the record bar is shown above every screen', async () => {
    for (const [name] of ROUTES) {
      await go(name);
      expect(root.querySelectorAll('main > .record-bar')).toHaveLength(1);
      expect(root.querySelector('main > .record-bar + [data-screen]')).toBe(screen());
    }
  });

  test('picking another record remounts a screen that uses it', async () => {
    openTwo('a.xlsx');
    await go('bonus');
    const before = screen();
    await pickRecord('b.xlsx');
    expect(document.contains(before)).toBe(false);
    expect(screen().getAttribute('data-screen')).toBe('bonus');
  });

  test('removing another record does not remount Class list', async () => {
    openTwo('b.xlsx');
    await go('classlist');
    const before = screen();
    await removeRecord('a.xlsx');
    expect(screen()).toBe(before);
  });

  test('record changes never remount Scan', async () => {
    openTwo('a.xlsx');
    await go('capture');
    const before = screen();
    await pickRecord('b.xlsx');
    expect(screen()).toBe(before);
  });

  test('mounting again drops the old subscriptions', async () => {
    openTwo('a.xlsx');
    await go('bonus');
    const old = root.querySelector('main')!;
    mountApp(root);
    const before = old.innerHTML;
    await pickRecord('b.xlsx');
    expect(old.innerHTML).toBe(before);
  });
});
