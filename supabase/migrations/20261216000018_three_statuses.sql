-- Comments are open, in review or resolved, and nothing else. Archived ones come back with the
-- status they had. Deleted ones go for good with their replies (ON DELETE CASCADE); the daily
-- job removes their images, which no comment uses any more.
-- Runs after the API that no longer reads these columns is deployed.
DELETE FROM comments WHERE deleted_at IS NOT NULL;
ALTER TABLE comments DROP COLUMN deleted_at, DROP COLUMN archived_at;
