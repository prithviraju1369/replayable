-- Run plans, a tab per environment (a copy of the plan for another environment,
-- edited on its own). A tab is a plan row of its own with `parent_id`: its groups, order,
-- left-out steps, helper choices, data and how it runs are its own; the name and what the plan is for
-- (tag, scope, projects) are read from the main plan. A batch in an environment that has a tab runs by it.
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES saved_batches(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS saved_batches_parent_env ON saved_batches (parent_id, environment_id) WHERE parent_id IS NOT NULL;
-- A tab has no name of its own: names are unique among the main plans only.
DROP INDEX IF EXISTS saved_batches_org_name;
CREATE UNIQUE INDEX IF NOT EXISTS saved_batches_org_name ON saved_batches (org_id, lower(name)) WHERE parent_id IS NULL;
