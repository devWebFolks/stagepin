-- Recordings can be kept in the owner's Google Drive as well.
ALTER TABLE video_accounts DROP CONSTRAINT video_accounts_kind_check;
ALTER TABLE video_accounts ADD CONSTRAINT video_accounts_kind_check CHECK (kind IN ('drive', 'vimeo'));

-- When the voice of a recording came to be written down, which happens once. The sound itself is not kept.
ALTER TABLE recordings ADD COLUMN heard_at TEXT;
