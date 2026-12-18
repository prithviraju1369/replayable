-- Page elements (owner 2026-12-16): one place for the selectors of a workspace. An element (its name and
-- up to seven ways to find it) is used by the steps of any project, on any website; changed here, it is
-- changed in every step that uses it. Each step keeps its own copy of the selectors (actions.locator_value_1…7):
-- a run, an export and an installed app read that copy as before (services/pageElementService.js).
CREATE TABLE IF NOT EXISTS page_elements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  -- the website it was first seen on: example.com for www.example.com and staging.example.com (lib/pageElements.js siteOf)
  site TEXT NOT NULL DEFAULT '',
  -- the page it was first seen on (/default.mi), to tell two "Continue" buttons apart
  page TEXT,
  name VARCHAR(120) NOT NULL,
  locators TEXT[] NOT NULL,
  frame_chain JSONB,
  -- selectors + frame in one short text: what a new step is matched by
  fingerprint TEXT NOT NULL,
  -- a person named or changed it: kept even when no test uses it any more
  kept BOOLEAN NOT NULL DEFAULT false,
  -- goes up with every change of the selectors: two people changing it at once are told
  version INTEGER NOT NULL DEFAULT 1,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS page_elements_match ON page_elements (org_id, fingerprint);

-- What an element was before each change, to go back to.
CREATE TABLE IF NOT EXISTS page_element_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  element_id UUID NOT NULL REFERENCES page_elements(id) ON DELETE CASCADE,
  locators TEXT[] NOT NULL,
  frame_chain JSONB,
  -- the steps as they were, for what is not in the selectors alone: [{ id, locators (1…7 as stored), type, code }]
  steps JSONB,
  replaced_by UUID REFERENCES users(id) ON DELETE SET NULL,
  replaced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS page_element_versions_of ON page_element_versions (element_id, replaced_at DESC);

-- "Not the same": two elements that look alike and are not, said by a person. a_id < b_id.
CREATE TABLE IF NOT EXISTS page_element_different (
  a_id UUID NOT NULL REFERENCES page_elements(id) ON DELETE CASCADE,
  b_id UUID NOT NULL REFERENCES page_elements(id) ON DELETE CASCADE,
  PRIMARY KEY (a_id, b_id)
);

ALTER TABLE actions ADD COLUMN IF NOT EXISTS element_id UUID REFERENCES page_elements(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_actions_element ON actions (element_id);
