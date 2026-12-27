// The three limits of Ask Replayable as typed in Settings → AI. Empty means no limit (or the
// usual one); a value that cannot be meant is refused, never changed without a word.
const LIMITS = {
  stepCap: { min: 1, max: 100, say: 'The step limit of one run must be between 1 and 100, or empty for the usual one.' },
  monthlyRunCap: { min: 0, max: 1_000_000, say: 'The monthly run limit must be a number from 0 (none allowed) to 1000000, or empty for no limit.' },
  monthlyTokenCap: { min: 0, max: 1_000_000_000_000, say: 'The monthly token limit must be a number from 0 (none allowed) to 1000000000000, or empty for no limit.' },
};

/** → { value: number | null } or { error: 'plain words' }. */
export function agentLimit(name, raw) {
  if (raw === null || raw === '') return { value: null };
  const { min, max, say } = LIMITS[name];
  const n = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Math.floor(Number(raw)) : NaN;
  return Number.isFinite(n) && Number(raw) >= min && n <= max ? { value: n } : { error: say };
}
