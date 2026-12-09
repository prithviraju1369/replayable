import { Cloud, Globe, Laptop, Terminal } from 'lucide-react';
import { cx } from '../ui';

// Where a run executed. `runs.execution` is the kind of the worker that took the job
// (hosted | desktop | local | ci), `browser` for a run replayed by the extension, and
// stays `auto` / empty until a worker has taken it.
const RAN_ON: Record<string, { label: string; short: string; title: string; Icon: typeof Cloud }> = {
  hosted: { label: 'Ran in the cloud', short: 'Cloud', title: "On Replayable's servers", Icon: Cloud },
  push: { label: 'Ran in the cloud', short: 'Cloud', title: "On Replayable's servers", Icon: Cloud },
  desktop: { label: 'Ran in the desktop app', short: 'Desktop app', title: 'On a computer of your workspace, in the Replayable desktop app', Icon: Laptop },
  local: { label: 'Ran on your computer', short: 'Command line', title: 'On a computer of your workspace, with the command-line runner', Icon: Terminal },
  ci: { label: 'Ran in CI', short: 'CI', title: 'On a pipeline runner of your workspace', Icon: Terminal },
  browser: { label: 'Ran in your browser', short: 'Your browser', title: 'Replayed by the Replayable Recorder extension inside your own Chrome', Icon: Globe },
};

// `computer`: the name of the organization's computer that ran it, when the run says
// (`worker_name`; never the name of a cloud runner).
// `live`: the run is still going: "Running in the cloud…", never "Ran in the cloud" beside a run that has not ended.
export function RanOnBadge({ execution, short = false, computer = null, live = false, className }: { execution?: string | null; short?: boolean; computer?: string | null; live?: boolean; className?: string }) {
  const where = execution ? RAN_ON[execution] : null;
  if (!where) return null;
  const { Icon } = where;
  const named = computer && ['desktop', 'local', 'ci'].includes(execution || '');
  return (
    <span className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-raised text-muted border border-line whitespace-nowrap', className)} title={named ? `${where.title}: ${computer}` : where.title}>
      <Icon className="w-3 h-3" /> {short ? where.short : live ? `${(named ? `Ran on ${computer}` : where.label).replace(/^Ran /, 'Running ')}…` : named ? `Ran on ${computer}` : where.label}
    </span>
  );
}
