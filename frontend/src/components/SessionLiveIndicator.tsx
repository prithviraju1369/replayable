export function SessionLiveIndicator({ status }: { status: string }) {
  if (status === 'recording') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-danger-fg">
        <span className="w-2 h-2 bg-danger-solid rounded-full animate-pulse" />
        Recording
      </span>
    );
  }
  if (status === 'paused') {
    return <span className="text-xs font-medium text-warning-fg">Paused</span>;
  }
  // The recording is finished: "Recorded", as the tests list says it. Not "Ready", which read as a verdict
  // beside "Last run failed" (review 2026-12-07); how the test did is said by the last-run line under it.
  return <span className="text-xs font-medium text-muted">Recorded</span>;
}
