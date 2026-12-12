-- Tests brought over from code keep their values where a person changes them:
--   the settings of the file (BASE_URL, USERNAME, …) in one environment of the import, the
--   tests' default environment;
--   the rows of a test the code runs once per row in a dataset, run once per row wherever the
--   test runs (services/codeImportService.js, services/datasetRunService.js).
ALTER TABLE code_imports ADD COLUMN IF NOT EXISTS environment_id UUID REFERENCES environments(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS default_dataset_id UUID REFERENCES datasets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_default_dataset ON sessions (default_dataset_id) WHERE default_dataset_id IS NOT NULL;
