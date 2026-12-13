// Light/dark theme: follows the system by default, remembers a manual override.
const KEY = 'theme';
const root = () => document.documentElement;

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // private windows have no storage; the app still themes to the system.
  }
}

/** Applies a saved choice, or clears the override so the system preference shows. */
export function applyTheme(choice: string | null = stored()): void {
  if (choice === 'dark' || choice === 'light') root().dataset.theme = choice;
  else delete root().dataset.theme;
}

export function isDark(): boolean {
  const t = root().dataset.theme;
  if (t) return t === 'dark';
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Flips the theme, remembers it, and lets any toggle repaint via a `themechange` event. */
export function toggleTheme(): void {
  const next = isDark() ? 'light' : 'dark';
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* no storage: the choice lasts for this session only */
  }
  applyTheme(next);
  document.dispatchEvent(new Event('themechange'));
}
