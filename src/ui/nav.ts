import { h } from './dom';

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
  return h('nav', { 'aria-label': 'Steps' }, ...ROUTES.map(([name, label]) => h('a', { href: `#/${name}` }, label)));
}
