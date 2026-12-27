-- A deleted test or project takes its runs' files with it: the rows of `runs` go by cascade, so what
-- their files were is written here in the same transaction, and removed right after
-- (services/removedRunsService.js). `again_after`: the run was still going, so its computer may write one
-- more picture; its folder is looked at once more then.
CREATE TABLE IF NOT EXISTS removed_runs (
  run_id      UUID PRIMARY KEY,
  log_keys    TEXT[] NOT NULL DEFAULT '{}',
  again_after TIMESTAMPTZ,
  cleaned_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The name of the environment a batch plan ran in, kept when that environment is deleted: the plan then
-- asks for another one instead of running its tests on the address they were recorded on.
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS environment_gone TEXT;
