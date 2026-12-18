-- Run plans (owner 2026-12-16): a group or test with data runs once per row and no longer once more
-- without the data, unless that is asked for (`alsoPlain` on its data). What exists keeps running as it
-- did: every copy made before today is marked.
CREATE OR REPLACE FUNCTION pg_temp.mark_plain(l jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(jsonb_agg(c || '{"alsoPlain": true}'::jsonb ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements(l) WITH ORDINALITY AS x(c, n) $$;
UPDATE saved_batches SET group_copies = (SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(g) = 'array' THEN pg_temp.mark_plain(g) ELSE g END ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements(group_copies) WITH ORDINALITY AS x(g, n))
 WHERE jsonb_typeof(group_copies) = 'array' AND group_copies::text LIKE '%datasetId%';
UPDATE saved_batches SET test_copies = (SELECT COALESCE(jsonb_object_agg(k, CASE WHEN jsonb_typeof(v) = 'array' THEN pg_temp.mark_plain(v) ELSE v END), '{}'::jsonb) FROM jsonb_each(test_copies) AS x(k, v))
 WHERE jsonb_typeof(test_copies) = 'object' AND test_copies::text LIKE '%datasetId%';
