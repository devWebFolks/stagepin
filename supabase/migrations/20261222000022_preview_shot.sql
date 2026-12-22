-- A screenshot of the site the widget takes the first time it starts there, for a site
-- that gives no og:image. The site card shows it until a comment brings a screenshot.
ALTER TABLE projects ADD COLUMN preview_shot_path TEXT;
