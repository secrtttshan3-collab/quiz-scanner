import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { mountApp } from './ui/app';
import { restoreQuiz } from './ui/state';

// New versions take over on the next launch, never mid-session (captured sheets live in memory).
registerSW({ immediate: true });
await restoreQuiz();
mountApp(document.getElementById('app')!);
