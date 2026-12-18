-- An invite can be sent to one person by email. Links made by hand keep NULL.
ALTER TABLE project_invites ADD COLUMN email TEXT;
CREATE INDEX project_invites_sender_idx ON project_invites (created_by, created_at);
