-- Clients can mark comments as resolved too. resolved_by holds a member's user id, so a
-- client who resolved a thread is kept next to it; at most one of the two is set.
ALTER TABLE comments ADD COLUMN resolved_by_guest TEXT REFERENCES guests(id) ON DELETE SET NULL;
