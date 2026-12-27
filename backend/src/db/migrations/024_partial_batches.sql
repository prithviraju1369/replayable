-- A batch that ran one group of its plan again ("Run this group again"): its result is not the plan's.
ALTER TABLE run_batches ADD COLUMN IF NOT EXISTS one_group BOOLEAN NOT NULL DEFAULT false;
