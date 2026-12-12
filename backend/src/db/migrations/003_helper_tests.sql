-- Helper tests (owner 2026-12-12): a test made to be reused at the start of other tests (signing in,
-- making a user). Listed apart and marked as a helper wherever tests are chosen.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS is_helper BOOLEAN NOT NULL DEFAULT FALSE;
