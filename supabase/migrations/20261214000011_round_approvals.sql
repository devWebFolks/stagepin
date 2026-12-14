-- A client signs a review round off in the widget ("Approve round"). One row per person and
-- round. Taking the approval back keeps the row with withdrawn_at, approving again clears it.
CREATE TABLE version_approvals (
  id             TEXT PRIMARY KEY,
  version_id     TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  guest_id       TEXT REFERENCES guests(id) ON DELETE SET NULL,
  -- The name at that moment: the record must not change when the person renames themselves.
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- Open threads in the round when it was approved.
  open_comments  INTEGER NOT NULL DEFAULT 0 CHECK (open_comments >= 0),
  approved_at    TEXT NOT NULL DEFAULT iso_now(),
  withdrawn_at   TEXT,
  UNIQUE (version_id, guest_id)
);
ALTER TABLE version_approvals ENABLE ROW LEVEL SECURITY;
