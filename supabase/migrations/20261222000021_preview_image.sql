-- The picture a site gives for sharing (og:image), read from its staging page when the
-- install is checked. The site card shows it until a comment brings a screenshot.
ALTER TABLE projects ADD COLUMN preview_image_url TEXT;
