import { addTeacher, currentTeacher, switchTeacher, teachers } from '../store/profile';
import { h } from './dom';
import { isDark, toggleTheme } from './theme';

export const ROUTES = [
  ['sheet', 'Answer sheet'],
  ['key', 'Answer key'],
  ['capture', 'Scan'],
  ['review', 'Review'],
  ['write', 'Class record'],
  ['analysis', 'Item analysis'],
  ['attendance', 'Attendance'],
  ['bonus', 'Bonus'],
  ['exam', 'Online exam'],
  ['classlist', 'Class list'],
  ['schedule', 'Schedule'],
] as const;
export type Route = (typeof ROUTES)[number][0];

// The links keep their document order (the app marks the current one by href), grouped for legibility.
const GROUPS: { label: string; routes: Route[] }[] = [
  { label: 'Grade a quiz', routes: ['sheet', 'key', 'capture', 'review', 'write', 'analysis'] },
  { label: 'Classroom', routes: ['attendance', 'bonus', 'exam', 'classlist', 'schedule'] },
];

export function renderNav(): HTMLElement {
  const label = new Map<Route, string>(ROUTES as readonly (readonly [Route, string])[]);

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

  const links = h(
    'div',
    { class: 'nav-links', id: 'nav-links' },
    ...GROUPS.flatMap((g) => [
      h('p', { class: 'nav-group' }, g.label),
      ...g.routes.map((r) => h('a', { href: `#/${r}` }, label.get(r)!)),
    ]),
  );

  const menu = h(
    'button',
    { type: 'button', class: 'nav-menu', 'aria-label': 'Show steps', 'aria-expanded': 'false', 'aria-controls': 'nav-links' },
    '☰ Menu',
  );

  const nav = h(
    'nav',
    { 'aria-label': 'Steps' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), 'Marks'),
    menu,
    links,
    h('div', { class: 'nav-foot' }, who, toggle),
  );

  const setOpen = (open: boolean) => {
    nav.classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
  };
  menu.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
  links.addEventListener('click', (e) => (e.target as HTMLElement).closest('a') && setOpen(false));

  return nav;
}
