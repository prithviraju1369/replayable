-- "Stop" on a run, a comparison and a batch (services/stopService.js). A stopped
-- run has the status 'skipped' (neither passed nor failed) and says here when and by whom; what it
-- did before that stays. Every write to such a run is refused, so a computer that is still busy with
-- it cannot bring it back.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS stopped_at TIMESTAMPTZ;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS stopped_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE run_batches ADD COLUMN IF NOT EXISTS stopped_at TIMESTAMPTZ;
ALTER TABLE run_batches ADD COLUMN IF NOT EXISTS stopped_by UUID REFERENCES users(id) ON DELETE SET NULL;
