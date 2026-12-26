-- What an invited person may do on the site: 'member' works on comments, 'full' also changes
-- its setup and its people. Archiving and deleting the site stay with its owner.
ALTER TABLE project_members ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'full'));
