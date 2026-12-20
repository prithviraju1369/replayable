import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Callout } from '../../ui';
import type { Action } from '../../types';
import { designsIntro, partsOfCheck } from '../../lib/designThings';
import { TestCompareCard } from './TestCompareCard';
import { DesignCard } from './DesignCard';

// The design checks of a test, in the test page's "Design checks" section: what the test compares, then one
// card per design with the parts of the page it is compared with. Shown only when the test has a design check.
export function DesignChecksPanel({ checks, testChoice, readOnly, lastAnswerOf, onSaveTest, onSaveCheck, onDelete, selectorEditor, projectId, tokenMissing = false }: {
  checks: Action[];
  testChoice: string[] | null | undefined;
  readOnly: boolean;
  lastAnswerOf: (actionId: string) => any;
  onSaveTest: (next: string[] | null) => void;
  onSaveCheck: (actionId: string, next: any) => void;
  onDelete: (actionId: string) => void;
  selectorEditor: (value: string, onSave: (v: string) => void) => ReactNode;
  projectId?: string;
  /** The project has no Figma token (any more): a run cannot read these designs. */
  tokenMissing?: boolean;
}) {
  if (!checks.length) return null;
  const parts = checks.reduce((n, a) => n + partsOfCheck(a.visual_check_data).length, 0);
  return (
    <div className="space-y-4" data-testid="design-checks-panel">
      {tokenMissing && (
        <div data-testid="design-no-token">
          <Callout tone="warning" title="This project has no Figma token">
            A run cannot read these designs from Figma until a token is saved, so it compares nothing and says so. Any member can save one: {projectId
              ? <Link to={`/projects?settings=${projectId}`} className="underline font-medium">open the project’s settings, “Design checks”</Link>
              : 'the project’s settings on the Projects page, “Design checks”'}.
          </Callout>
        </div>
      )}
      <TestCompareCard choice={testChoice} readOnly={readOnly} onSave={onSaveTest} />
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-ink">Designs and the parts of the page</h3>
        <p className="text-sm text-muted">{designsIntro(checks.length, parts)}</p>
      </div>
      <div className="grid gap-3.5 grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] items-start">
        {checks.map(a => (
          <DesignCard key={a.id} anchorId={`design-check-${a.id}`} step={a.sequence} vcd={a.visual_check_data} testChoice={testChoice} readOnly={readOnly} lastAnswer={lastAnswerOf(a.id)}
              onSave={next => onSaveCheck(a.id, next)} onDelete={() => onDelete(a.id)} selectorEditor={selectorEditor} />
        ))}
      </div>
    </div>
  );
}
