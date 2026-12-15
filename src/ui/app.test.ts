// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { mountApp } from './app';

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
});
