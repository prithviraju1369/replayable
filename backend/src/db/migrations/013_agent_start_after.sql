-- "Start after a test" for an Ask Replayable run in the cloud (services/agentStartAfterService.js): the
-- test whose steps run first in the assistant's browser. Such a run has no start address of its own.
ALTER TABLE agent_cloud_runs ADD COLUMN IF NOT EXISTS start_after UUID;
