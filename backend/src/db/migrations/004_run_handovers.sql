-- Helpers and batch order, part 2 (owner 2026-12-12): what one run hands to the next, its
-- remembered values and the tested site's cookies and stored values, kept ENCRYPTED for the
-- next run only, and removed when it is no longer needed (a day at most).
CREATE TABLE IF NOT EXISTS run_handovers (
  run_id UUID PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  data_encrypted TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 day'
);
CREATE INDEX IF NOT EXISTS idx_run_handovers_expires ON run_handovers (expires_at);
-- `hand_on`: the run keeps what the next one starts from when it passes; `handover_from`: the
-- run whose handover this run starts from.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS hand_on BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS handover_from UUID REFERENCES runs(id) ON DELETE SET NULL;
