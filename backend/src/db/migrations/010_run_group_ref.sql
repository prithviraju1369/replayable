-- Run plans, part 5: which group of its plan a run was in, so the batch's page shows the groups and
-- "Run this group again" finds the group in the plan as it is now: { name, copy, rowId }.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS group_ref JSONB;
