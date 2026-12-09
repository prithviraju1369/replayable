// Light, dark or follow the system. The choice is a per-person convenience kept in this
// browser; the tokens switch on `data-theme` on <html> (shared/design/tokens.json).
import { useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'qa-theme';
const EVENT = 'qa:theme';

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch { return 'system'; }
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

export function setTheme(choice: ThemeChoice) {
  try { if (choice === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch { /* private window: still applies for this page */ }
  applyTheme(choice);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: choice }));
}

export function nextTheme(choice: ThemeChoice): ThemeChoice {
  return choice === 'system' ? 'light' : choice === 'light' ? 'dark' : 'system';
}

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  useEffect(() => {
    const on = (e: Event) => setChoice((e as CustomEvent).detail as ThemeChoice);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystem = () => { if (readTheme() === 'system') applyTheme('system'); };
    window.addEventListener(EVENT, on);
    mq?.addEventListener?.('change', onSystem);
    return () => { window.removeEventListener(EVENT, on); mq?.removeEventListener?.('change', onSystem); };
  }, []);
  return [choice, setTheme];
}
