import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { keepStorage } from './store/records';
import { mountApp } from './ui/app';
import { restoreQuiz, state } from './ui/state';
import { applyTheme } from './ui/theme';
import { restoreRecords } from './ui/workbook';

applyTheme(); // set the saved light/dark choice before the first paint

// New versions take over on the next launch, never mid-session (captured sheets live in memory).
registerSW({ immediate: true });
keepStorage().catch(() => {});
// Storage can be unavailable (private windows); the app must still open.
await restoreQuiz().catch(() => {});
mountApp(document.getElementById('app')!);
// Not awaited: a remembered file can be slow to read, or never answer. Listeners hear when it is done.
restoreRecords().catch(() => {});

window.addEventListener("beforeunload", (e) => {
  if (state.unsaved && state.sheets.length) e.preventDefault(); // scans are only in memory
});
