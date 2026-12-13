// Teacher profiles on one device: each gets its own IndexedDB and its own localStorage keys.
// Id '' is the original unnamed data, so nothing existing moves or is lost.
type Teacher = { id: string; name: string };

const ls = () => globalThis.localStorage;
const read = <T>(k: string, fallback: T): T => {
  try {
    return JSON.parse(ls()?.getItem(k) ?? '') as T;
  } catch {
    return fallback;
  }
};

export const teachers = (): Teacher[] => read('teachers', [{ id: '', name: 'Me' }]);
export const currentTeacher = (): string => ls()?.getItem('teacher') ?? '';
export const dbName = () => (currentTeacher() ? `omr-grader-${currentTeacher()}` : 'omr-grader');
/** Per-teacher localStorage key. */
export const scoped = (k: string) => (currentTeacher() ? `${currentTeacher()}:${k}` : k);

/** Switching reloads the page so no screen keeps the previous teacher's data in memory. */
export function switchTeacher(id: string): void {
  ls()?.setItem('teacher', id);
  location.reload();
}

export function addTeacher(name: string): void {
  const clean = name.trim();
  if (!clean) return;
  const id = crypto.randomUUID().slice(0, 8);
  ls()?.setItem('teachers', JSON.stringify([...teachers(), { id, name: clean }]));
  switchTeacher(id);
}
