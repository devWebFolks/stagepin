-- "In review by Alex": a member did what an open comment asks for and it waits for the
-- client's check. A mark on an open thread rather than a third status, so everything that
-- works on unresolved threads (rounds, counts) keeps including it. Reopening clears it.
ALTER TABLE comments ADD COLUMN review_by TEXT;
ALTER TABLE comments ADD COLUMN review_at TEXT;
