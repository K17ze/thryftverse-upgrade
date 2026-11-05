-- Metadata edits use one idempotent, revisioned operation so title, theme,
-- visibility and description cannot be partially applied across requests.
ALTER TABLE moodboard_operations
  DROP CONSTRAINT IF EXISTS moodboard_operations_operation_type_check;

ALTER TABLE moodboard_operations
  ADD CONSTRAINT moodboard_operations_operation_type_check
  CHECK (operation_type IN (
    'item.add', 'item.transform', 'item.remove', 'item.reorder',
    'board.theme', 'board.rename', 'board.visibility', 'board.update'
  ));
