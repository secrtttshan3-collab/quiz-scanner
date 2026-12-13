import { addTeacher, currentTeacher, switchTeacher, teachers } from '../store/profile';
import { h } from './dom';
import { isDark, toggleTheme } from './theme';

export const ROUTES = [
  ['sheet', '1. Answer sheet'],
  ['key', '2. Answer key'],
  ['capture', '3. Scan'],
  ['review', '4. Review'],
  ['write', '5. Class record'],
  ['analysis', '6. Item analysis'],
  ['attendance', 'Attendance'],
  ['bonus', 'Bonus'],
  ['exam', 'Online exam'],
  ['classlist', 'Class list'],
  ['schedule', 'Schedule'],
] as const;
export type Route = (typeof ROUTES)[number][0];

export function renderNav(): HTMLElement {
  const toggle = h('button', { type: 'button', class: 'theme-toggle', 'aria-label': 'Switch between light and dark' });
  const paint = () => (toggle.textContent = isDark() ? '☀' : '☾'); // sun when dark, moon when light
  toggle.addEventListener('click', () => (toggleTheme(), paint()));
  document.addEventListener('themechange', paint);
  paint();
  const who = h('select', { 'aria-label': 'Teacher', class: 'teacher-select' }) as HTMLSelectElement;
  for (const t of teachers()) who.add(new Option(t.name, t.id, false, t.id === currentTeacher()));
  who.add(new Option('+ Add teacher…', '+'));
  who.addEventListener('change', () => {
    if (who.value !== '+') return switchTeacher(who.value);
    const name = prompt('Teacher name');
    if (name?.trim()) addTeacher(name);
    else who.value = currentTeacher();
  });
  return h('nav', { 'aria-label': 'Steps' }, ...ROUTES.map(([name, label]) => h('a', { href: `#/${name}` }, label)), who, toggle);
}
