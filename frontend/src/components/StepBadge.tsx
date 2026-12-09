// Step badges use the `step` family map from the design tokens so every surface
// colours a given action type the same way.
import { Badge, type Tone } from '../ui';
import { tokens } from '../design/tokens';
import { STEP_FAMILY_ALIAS, stepLabel } from '../lib/stepLabels';

export const VALIDATION_TYPES = new Set([
  'assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'assert-accessible',
  'assert-text-visible', 'assert-text-not-visible', 'assert-page', 'assert-list', 'assert-compare', 'assert-page-health', 'assert-looks-same', 'download',
  'assert-network-request', 'visual-check', 'spacing-check',
  'assert-cookie', 'assert-storage', 'assert-browser', 'assert-any',
]);

export function stepFamily(actionType: string): string {
  const step = tokens.step as Record<string, string>;
  if (step[actionType]) return step[actionType];
  // press, hover, check, upload, dialog, wait-for-url … share the colour of the family they belong to.
  if (STEP_FAMILY_ALIAS[actionType] && step[STEP_FAMILY_ALIAS[actionType]]) return step[STEP_FAMILY_ALIAS[actionType]];
  if (actionType.startsWith('assert-network')) return step.network;
  if (actionType.startsWith('assert-cookie') || actionType.startsWith('assert-storage') || actionType === 'storage-snapshot' || actionType === 'remember') return step.storage;
  if (actionType.startsWith('assert-')) return step.assert;
  if (actionType === 'visual-check') return step.visual;
  if (actionType === 'spacing-check') return step.spacing;
  if (actionType.endsWith('-tab')) return step.tab;
  return 'neutral';
}

export function stepTone(actionType: string): Tone {
  const fam = stepFamily(actionType);
  return (['neutral', 'brand', 'success', 'warning', 'danger', 'info'].includes(fam) ? fam : 'neutral') as Tone;
}

// `actionType` can be missing on a result whose step was deleted before results kept a
// snapshot of what ran.
export function StepBadge({ actionType, width = 'w-24' }: { actionType: string | null | undefined; width?: string }) {
  const type = actionType || '';
  return (
    <Badge tone={stepTone(type)} className={`${width} justify-center truncate`} title={type || 'This step is no longer in the test'}>
      {stepLabel(actionType)}
    </Badge>
  );
}
