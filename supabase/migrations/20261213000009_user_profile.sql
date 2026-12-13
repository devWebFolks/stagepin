-- Member profile: a display name and a small avatar picture.
-- The avatar is stored as a data URL (the dashboard shrinks it to 128 px before upload),
-- and served by GET /v1/avatars/:userId. `avatar_updated_at` busts browser caches.
ALTER TABLE users ADD COLUMN display_name TEXT
  CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 80);
ALTER TABLE users ADD COLUMN avatar TEXT
  CHECK (avatar IS NULL OR length(avatar) <= 200000);
ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;
