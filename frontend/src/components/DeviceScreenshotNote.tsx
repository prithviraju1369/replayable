import { useEffect, useState } from 'react';
import { deviceEvidenceHint, loopbackAccess, type LoopbackAccess } from '../lib/screenshots';
import { thisComputer } from '../lib/desktop';

// In place of a screenshot that is kept on the computer that ran the test and did not load
// here: why, and what to do (lib/screenshots.ts deviceEvidenceHint). `onRetry` asks for the
// picture again; where the browser asks the person first, that brings its question up.
// `computer`: the name of the computer that ran the test, when the page knows it.
export function DeviceScreenshotNote({ onRetry, computer = null, className }: { onRetry?: () => void; computer?: string | null; className?: string }) {
  const [access, setAccess] = useState<LoopbackAccess>('unknown');
  useEffect(() => {
    let alive = true;
    loopbackAccess().then(a => { if (alive) setAccess(a); });
    return () => { alive = false; };
  }, []);
  const hint = deviceEvidenceHint({ access, computer, thisComputer: thisComputer() });
  return (
    <span className={className} data-testid="device-screenshot-note" data-access={access}>
      {hint.text}
      {onRetry && hint.retry && <>{' '}<button type="button" className="font-medium underline underline-offset-2" onClick={onRetry}>{hint.retry}</button></>}
    </span>
  );
}
