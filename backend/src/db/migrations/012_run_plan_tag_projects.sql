-- A tag may have a run plan per set of projects (owner 2026-12-14: "tag by project": the smoke tests of
-- one project are a plan of their own). One plan per tag AND project set is kept by the service
-- (savedBatchService.selectionFree), so the index of one plan per tag goes.
DROP INDEX IF EXISTS saved_batches_org_tag;
CREATE INDEX IF NOT EXISTS saved_batches_org_tag_any ON saved_batches (org_id, tag) WHERE tag IS NOT NULL;
