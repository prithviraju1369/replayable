-- Run plans are the one way to run several tests (owner 2026-12-14: "if we can create plans correctly
-- there is no batch separately required"). A plan now also says which tests it is for beyond a tag or
-- picked tests, and how it runs (what the "New batch" form asked each time):
--   scope       : null (a tag's plan, see `tag`, or picked tests), or
--                 { "kind": "all" }                          every test of the projects below
--                 { "kind": "story", "story": "SHOP-12" }    the tests linked to a story
--                 { "kind": "jira", "of": "sprint" | "version", "id", "name", "stories": [keys], "readAt" }
--                   the stories of a Jira sprint or version, as last read from Jira by a person
--   project_ids : only tests of these projects (null = every project)
--   device      : the device or screen size (null = each test at the size it was recorded at)
--   engines     : ["chromium", "firefox", "webkit"]: every test, and every group, once per browser
--                 (null = Chromium)
--   ai_analysis : an AI summary of the failures of each of its batches
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS scope JSONB;
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS project_ids UUID[];
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS device VARCHAR(100);
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS engines JSONB;
ALTER TABLE saved_batches ADD COLUMN IF NOT EXISTS ai_analysis BOOLEAN NOT NULL DEFAULT FALSE;
