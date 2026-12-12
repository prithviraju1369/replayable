-- Helpers and batch order, part 4 (owner 2026-12-12): a saved batch: a name, an environment and its
-- tests in lines. The tests of one line run one after another, each starting from the one before it
-- (services/runOrderService.js); the lines run side by side.
CREATE TABLE IF NOT EXISTS saved_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  -- null: each test on its own default environment, or as it was recorded
  environment_id UUID REFERENCES environments(id) ON DELETE SET NULL,
  -- [[testId, testId, …], …]: lines of tests
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_batches_org_name ON saved_batches (org_id, lower(name));
ALTER TABLE run_batches ADD COLUMN IF NOT EXISTS saved_batch_id UUID REFERENCES saved_batches(id) ON DELETE SET NULL;
ALTER TABLE run_batches ADD COLUMN IF NOT EXISTS saved_batch_name VARCHAR(120);
