-- A step on something whose words are data (a hotel an assistant found) says of what kind it is:
-- how to find another one when the page shows others (lib/byKind.js, the recorder's
-- selectors/sameKind.js, the engine's kindUse.js). Null for every other step.
ALTER TABLE actions ADD COLUMN IF NOT EXISTS by_kind JSONB;
