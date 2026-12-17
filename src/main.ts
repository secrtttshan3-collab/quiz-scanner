import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { keepStorage } from './store/records';
import { mountApp } from './ui/app';
import { restoreQuiz, restoreWorkbooks, state } from './ui/state';
import { applyTheme } from './ui/theme';

applyTheme(); // set the saved light/dark choice before the first paint

// New versions take over on the next launch, never mid-session (captured sheets live in memory).
registerSW({ immediate: true });
keepStorage().catch(() => {});
// Storage can be unavailable (private windows); the app must still open.
await restoreQuiz().catch(() => {});
await restoreWorkbooks().catch(() => {});
mountApp(document.getElementById('app')!);

window.addEventListener("beforeunload", (e) => {
  if (state.unsaved && state.sheets.length) e.preventDefault(); // scans are only in memory
});
