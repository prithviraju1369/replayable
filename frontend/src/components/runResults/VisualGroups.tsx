// A run's design checks grouped by the Figma frame they belong to: the whole element and
// the parts inside it. Child nodes contain ";" in their id (I408:15505;11110:30577),
// parents have simple ids (408:15505).
import type { RunResult } from '../../types';
import { VisualComparisonCard, designCheckLabel } from '../VisualComparisonCard';
import { Badge } from '../../ui';

export function VisualGroups({ results: all }: { results: RunResult[] }) {
  // A design report stands alone (one design, its parts of the page); the older results are grouped as before.
  const designs = all.filter(r => r.visual_comparison?.kind === 'design');
  const results = all.filter(r => r.visual_comparison?.kind !== 'design');
  const groups: { parentId: string; fileKey: string | null; parent: RunResult | null; children: RunResult[] }[] = [];
  const byParent = new Map<string, typeof groups[0]>();
  for (const r of results) {
    const nodeId = r.visual_check_data?.figmaNodeId || '';
    const fileKey = r.visual_check_data?.figmaFileKey || null;
    const isChild = nodeId.includes(';');
    const parentId = isChild ? nodeId.split(';')[0].replace(/^I/, '') : nodeId;
    if (!byParent.has(parentId)) {
      const group = { parentId, fileKey, parent: null as RunResult | null, children: [] as RunResult[] };
      byParent.set(parentId, group);
      groups.push(group);
    }
    const group = byParent.get(parentId)!;
    if (isChild) group.children.push(r); else group.parent = r;
  }

  return (
    <div className="space-y-5">
      {designs.map(r => <VisualComparisonCard key={r.id} result={r} />)}
      {groups.map(group => {
        const all = [group.parent, ...group.children].filter(Boolean) as RunResult[];
        const passedCount = all.filter(r => r.status === 'passed').length;
        return (
          <section key={group.parentId} className="border border-line rounded-xl overflow-hidden bg-card">
            <header className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-raised">
              <div className="text-sm font-semibold text-ink" title={group.parentId ? `Figma node ${group.parentId}` : undefined}>
                {designCheckLabel((group.parent || group.children[0])?.visual_check_data) || 'Design check'}
                {group.children.length > 0 && (
                  <span className="ml-2 text-xs font-normal text-muted">{group.parent ? '+ ' : ''}{group.children.length} {group.children.length > 1 ? 'parts' : 'part'} inside it</span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <Badge pill tone={passedCount === all.length ? 'success' : passedCount === 0 ? 'danger' : 'warning'}>{passedCount}/{all.length} passed</Badge>
                {group.fileKey && (
                  <a href={`https://www.figma.com/design/${group.fileKey}?node-id=${group.parentId.replace(/:/g, '-')}`} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-700 hover:underline no-print">Open in Figma</a>
                )}
              </div>
            </header>
            {group.parent && (
              <div className="p-4 border-b border-line last:border-b-0">
                <div className="text-[11px] font-semibold text-subtle mb-2 uppercase tracking-wide">The whole element</div>
                <VisualComparisonCard result={group.parent} />
              </div>
            )}
            {group.children.length > 0 && (
              <div className="p-4 space-y-3">
                <div className="text-[11px] font-semibold text-subtle uppercase tracking-wide">Parts inside it ({group.children.length})</div>
                {group.children.map(r => <VisualComparisonCard key={r.id} result={r} />)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
