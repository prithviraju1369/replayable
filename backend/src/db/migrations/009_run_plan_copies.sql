-- Run plans, part 4: copies of a group or of a test in a plan, each with its own dataset, rows and
-- environments. A copy follows its original (tests, order, steps left out, helper choices); only
-- its name and its data are its own. A group's copies sit with the group (same place as its line),
-- a test's by its id: { testId: [copy] }. A copy: { name, datasetId, rowIds|null, environmentIds|null }.
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS group_copies JSONB NOT NULL DEFAULT '[]';
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS test_copies JSONB NOT NULL DEFAULT '{}';
