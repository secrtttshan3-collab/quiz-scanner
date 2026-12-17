import { h } from './dom';
import { ROUTES, renderNav, type Route } from './nav';
import { analysisScreen } from './screens/analysis';
import { attendanceScreen } from './screens/attendance';
import { bonusScreen } from './screens/bonus';
import { classListScreen } from './screens/classList';
import { captureScreen } from './screens/capture';
import { examScreen } from './screens/exam';
import { keyScreen } from './screens/key';
import { reviewScreen } from './screens/review';
import { scheduleScreen } from './screens/schedule';
import { sheetScreen } from './screens/sheet';
import { writeScreen } from './screens/write';
import { onRecordsChange, recordBar } from './workbook';

/** A screen fills its element and may return a cleanup to run when the teacher leaves it. */
export type Screen = (el: HTMLElement) => void | (() => void);

const SCREENS: Record<Route, Screen> = {
  sheet: sheetScreen,
  key: keyScreen,
  capture: captureScreen,
  review: reviewScreen,
  write: writeScreen,
  analysis: analysisScreen,
  attendance: attendanceScreen,
  bonus: bonusScreen,
  exam: examScreen,
  classlist: classListScreen,
  schedule: scheduleScreen,
};

const ALL_RECORDS: ReadonlySet<Route> = new Set(['write', 'review']); // they use every open record
const USES_RECORD: ReadonlySet<Route> = new Set(['analysis', 'attendance', 'bonus', 'exam', 'classlist']);

export function mountApp(root: HTMLElement): void {
  const nav = renderNav();
  const section = h('section');
  const main = h('main', {}, recordBar(), section);
  root.replaceChildren(nav, main);
  let cleanup: void | (() => void);
  let route: Route = 'sheet';
  let screen = section;

  const show = () => {
    const wanted = location.hash.replace('#/', '');
    route = ROUTES.some(([name]) => name === wanted) ? (wanted as Route) : 'sheet';
    cleanup?.();
    nav.querySelectorAll('a').forEach((a) => {
      if (a.getAttribute('href') === `#/${route}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const next = h('section', { 'data-screen': route });
    screen.replaceWith(next);
    screen = next;
    cleanup = SCREENS[route](screen);
  };

  window.addEventListener('hashchange', show);
  show();
  const off = onRecordsChange((currentChanged) => {
    if (!main.isConnected) return off(); // the app was mounted again
    if (ALL_RECORDS.has(route) || (currentChanged && USES_RECORD.has(route))) show();
  });
}
