-- How a person found Replayable (owner 2026-12-16: "identify how a user has landed on our
-- application and created account"). `signup_source`: where the visit that made the account
-- came from, carried in the link from a site of your own (nothing is stored in the browser):
-- { ref: host of the site that linked to us, land: first page read, page: page of the
-- sign-up link, utm_source, utm_medium, utm_campaign }. `heard_from`: the person's own answer
-- on the waiting page, one of lib/signupSource.js HEARD, with a few words in `heard_detail`.
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source JSONB;
ALTER TABLE users ADD COLUMN IF NOT EXISTS heard_from VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS heard_detail VARCHAR(120);
