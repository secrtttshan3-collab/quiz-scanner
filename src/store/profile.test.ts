// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { currentTeacher, dbName, scoped, teachers } from './profile';

describe('teacher profiles', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the original data for the default teacher', () => {
    expect(teachers()).toEqual([{ id: '', name: 'Me' }]);
    expect(dbName()).toBe('omr-grader');
    expect(scoped('omr-quiz')).toBe('omr-quiz');
  });

  it('gives another teacher their own database and keys', () => {
    localStorage.setItem('teacher', 'ab12');
    expect(currentTeacher()).toBe('ab12');
    expect(dbName()).toBe('omr-grader-ab12');
    expect(scoped('omr-quiz')).toBe('ab12:omr-quiz');
  });
});
