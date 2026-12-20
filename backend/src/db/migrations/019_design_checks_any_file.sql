-- Design checks, 2026-12-21:
--
-- 1. What a test's design checks compare is the test's own choice: a list of the things
--    ticked on its page (runner comparisonService COMPARE_THINGS), NULL for the standard
--    set (colour, typography, border). One design may still have its own list, in its step.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS design_compare JSONB;

-- 2. A design check names its own Figma file (the link pasted in the recorder), so a
--    project no longer has "its" file. Checks made before that compared with the project's
--    one file: it is written into each of them, and they go on comparing with it.
--    `projects.figma_file_key` stays as it is and is no longer asked for.
UPDATE actions a
   SET visual_check_data = a.visual_check_data || jsonb_build_object('figmaFileKey', p.figma_file_key)
  FROM sessions s JOIN projects p ON p.id = s.project_id
 WHERE a.session_id = s.id
   AND a.action_type = 'visual-check'
   AND COALESCE(p.figma_file_key, '') <> ''
   AND jsonb_typeof(a.visual_check_data) = 'object'
   AND COALESCE(a.visual_check_data->>'figmaFileKey', '') = '';
