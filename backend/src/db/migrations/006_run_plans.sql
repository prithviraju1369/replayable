-- Run plans (owner 2026-12-14): a saved batch becomes a run plan. A plan is either for a tag (its
-- tests are the tag's tests, at the moment it runs) or for tests picked by hand (as before).
--   tag          : the tag the plan is for; null for picked tests. One plan per tag.
--   group_names  : a name for each of `lines` (same position; '' = a test not in a group)
--   left_out     : { testId: [actionId, …] }: steps of a test that do not run in this plan
-- A run keeps which of its steps the plan left out, for its page ("left out in this batch").
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS tag VARCHAR(100);
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS group_names JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS left_out JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS saved_batches_org_tag ON saved_batches (org_id, tag) WHERE tag IS NOT NULL;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS left_out JSONB;
