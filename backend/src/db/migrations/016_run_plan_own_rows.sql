-- Run plans (owner 2026-12-16): inside a group each test can have a dataset row of its own, and the same
-- test can stand in a group more than once ("copy the same test part of that group and tag it a different
-- data set"). By place, as `lines`: [[null, { "datasetId", "rowId" }], …]; null = the group's data, if any.
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS group_rows JSONB NOT NULL DEFAULT '[]'::jsonb;
