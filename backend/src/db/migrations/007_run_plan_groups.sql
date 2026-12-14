-- Run plans, part 2 (owner 2026-12-14): the tests of a group run one after another on ONE computer,
-- in one browser kept open between them (runner engine/groupSession.js).
--   runs.group_key / group_pos : the group a run belongs to in its batch, and its place in it
--   jobs.pinned_worker_id      : only this computer may take the job (the one that ran the group so far)
--   saved_batches.group_helpers: per group (same position as `lines`), each helper's choice:
--                                { helperTestId: 'once' | 'each' }; a helper with no choice runs as written
ALTER TABLE runs ADD COLUMN IF NOT EXISTS group_key VARCHAR(80);
ALTER TABLE runs ADD COLUMN IF NOT EXISTS group_pos INTEGER;
CREATE INDEX IF NOT EXISTS runs_group_key ON runs (group_key) WHERE group_key IS NOT NULL;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pinned_worker_id UUID REFERENCES workers(id) ON DELETE SET NULL;
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS group_helpers JSONB NOT NULL DEFAULT '[]'::jsonb;
