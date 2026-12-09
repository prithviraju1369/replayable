// "Technical details": one switch for the test page and the run page. Off, a step reads
// as what it does and a run as what happened; on, the selectors, the raw values, the
// engine's own messages, the locator log and the network log show too. The people who want
// them want them every time, so it is remembered in the browser, and a page that is open
// follows a change made on another.
import { useCallback, useEffect, useState } from 'react';

const KEY = 'qa_test_technical_details';
const CHANGED = 'qa-technical-details';

export function readTechnicalDetails(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function useTechnicalDetails(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(readTechnicalDetails);
  useEffect(() => {
    const sync = () => setOn(readTechnicalDetails());
    window.addEventListener(CHANGED, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(CHANGED, sync); window.removeEventListener('storage', sync); };
  }, []);
  const choose = useCallback((next: boolean) => {
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* not remembered, still shown */ }
    setOn(next);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [on, choose];
}
