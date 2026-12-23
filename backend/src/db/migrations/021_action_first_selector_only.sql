-- "Use only selector 1": a run finds the step's element with its first selector or fails. The others
-- stay with the step and are not sent with a run (lib/firstSelectorOnly.js).
ALTER TABLE actions ADD COLUMN IF NOT EXISTS first_selector_only BOOLEAN NOT NULL DEFAULT false;
