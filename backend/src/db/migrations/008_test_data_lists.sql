-- Data lists on tests (run plans, part 3): a test can run with several datasets, each for the
-- environments named (none = every environment) and with all its rows or the ones chosen.
-- A test without a list runs with its default dataset (sessions.default_dataset_id, from code), as before.
CREATE TABLE IF NOT EXISTS session_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  dataset_id UUID NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  row_ids JSONB,
  environment_ids JSONB,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_session_data_session ON session_data (session_id, position);
-- A test whose list was saved, even empty: the list is the truth from then on.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS data_list_set BOOLEAN NOT NULL DEFAULT false;
